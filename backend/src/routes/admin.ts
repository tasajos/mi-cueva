import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { q, exec } from '../db';
import { ah, HttpError } from '../util';
import { requireRole } from '../auth';
import { enrich, REPORT_LABEL } from './common';
import { deleteProperty } from '../photos';

export const adminRouter = Router();
// El especialista solo puede crear y editar universidades; todo lo demás es del superadmin
const soloAdmin = requireRole('admin'), adminOEspecialista = requireRole('admin', 'specialist');
adminRouter.use('/admin', (req, res, next) =>
  (/^\/universities(\/\d+)?$/.test(req.path) && (req.method === 'POST' || req.method === 'PUT') ? adminOEspecialista : soloAdmin)(req, res, next));

adminRouter.get('/admin/properties', ah(async (req, res) => {
  const status = z.enum(['pending', 'published', 'paused', 'rented', 'rejected', 'blocked', 'draft', 'all']).default('pending').parse(req.query.status ?? 'pending');
  const rows = await q(`SELECT p.*, u.full_name AS owner_name, u.email AS owner_email,
      (SELECT COUNT(*) FROM contact_clicks c WHERE c.property_id=p.id) AS clicks
    FROM properties p JOIN users u ON u.id=p.owner_id ${status === 'all' ? '' : 'WHERE p.status=?'} ORDER BY p.updated_at DESC LIMIT 300`, status === 'all' ? [] : [status]);
  res.json(await enrich(rows));
}));

adminRouter.patch('/admin/properties/:id', ah(async (req, res) => {
  // 'block' (antes 'pause') deja el anuncio en 'blocked': el propietario no puede volver a publicarlo por su cuenta
  const d = z.object({ action: z.enum(['approve', 'reject', 'block', 'pause']), reason: z.string().trim().max(255).optional() }).parse(req.body);
  const action = d.action === 'pause' ? 'block' : d.action;
  if (action === 'reject' && !d.reason) throw new HttpError(400, 'Escribe el motivo del rechazo.');
  if (action === 'block' && !d.reason) throw new HttpError(400, 'Escribe el motivo del bloqueo. Lo verá el propietario.');
  const r = await setPropertyStatus(Number(req.params.id), action, d.reason);
  if (!r) throw new HttpError(404, 'Inmueble no encontrado.');
  res.json({ ok: true, status: r });
}));

/** Cambia el estado por moderación. Devuelve el estado nuevo o null si el inmueble no existe. */
async function setPropertyStatus(id: number, action: 'approve' | 'reject' | 'block', reason?: string) {
  const status = { approve: 'published', reject: 'rejected', block: 'blocked' }[action];
  // published_at = primera aprobación (lo usan las novedades del estudiante); una re-aprobación tras editar no cuenta como nuevo
  const r = await exec(`UPDATE properties SET
      published_at=IF(?='published' AND published_at IS NULL, NOW(), published_at),
      last_confirmed_at=IF(?='published', NOW(), last_confirmed_at),
      status=?, reject_reason=? WHERE id=?`, [status, status, status, action === 'approve' ? null : reason ?? null, id]);
  return r.affectedRows ? status : null;
}

adminRouter.delete('/admin/properties/:id', ah(async (req, res) => {
  if (!(await deleteProperty(Number(req.params.id)))) throw new HttpError(404, 'Inmueble no encontrado.');
  res.json({ ok: true });
}));

// ----- Denuncias -----
adminRouter.get('/admin/reports', ah(async (req, res) => {
  const status = z.enum(['open', 'all']).catch('open').parse(req.query.status ?? 'open');
  const rows = await q(`SELECT r.id, r.property_id, r.reason, r.comment, r.status, r.resolution, r.created_at, r.resolved_at,
      p.title, p.city, p.status AS property_status, p.reject_reason, p.owner_id,
      o.full_name AS owner_name, o.email AS owner_email, o.role AS owner_role, o.status AS owner_status,
      ru.full_name AS reporter_name, ru.email AS reporter_email,
      (SELECT COUNT(*) FROM reports x WHERE x.property_id=r.property_id AND x.status='open') AS open_for_property
    FROM reports r JOIN properties p ON p.id=r.property_id JOIN users o ON o.id=p.owner_id LEFT JOIN users ru ON ru.id=r.user_id
    ${status === 'open' ? "WHERE r.status='open'" : ''} ORDER BY r.status='open' DESC, r.created_at DESC LIMIT 300`);
  res.json(rows);
}));

adminRouter.patch('/admin/reports/:id', ah(async (req, res) => {
  const d = z.object({ action: z.enum(['dismiss', 'block', 'suspend']), reason: z.string().trim().max(255).optional() }).parse(req.body);
  const [r] = await q('SELECT r.id, r.property_id, r.reason, p.owner_id, o.role AS owner_role FROM reports r JOIN properties p ON p.id=r.property_id JOIN users o ON o.id=p.owner_id WHERE r.id=?', [Number(req.params.id)]);
  if (!r) throw new HttpError(404, 'Denuncia no encontrada.');
  const close = (status: string, where: string, args: any[]) =>
    exec(`UPDATE reports SET status=?, resolution=?, resolved_by=?, resolved_at=NOW() WHERE ${where}`, [status, d.action, req.user!.id, ...args]);
  if (d.action === 'dismiss') {
    await close('dismissed', 'id=?', [r.id]);
  } else if (d.action === 'block') {
    await setPropertyStatus(r.property_id, 'block', d.reason || `Denuncia: ${REPORT_LABEL[r.reason]}`);
    await close('actioned', "property_id=? AND status='open'", [r.property_id]);
  } else {
    if (r.owner_id === req.user!.id || r.owner_role === 'admin') throw new HttpError(400, 'No se puede suspender a un administrador desde aquí.');
    // Suspendido: no puede ingresar y sus anuncios dejan de mostrarse y de recibir contactos
    await exec("UPDATE users SET status='suspended' WHERE id=?", [r.owner_id]);
    await close('actioned', "status='open' AND property_id IN (SELECT id FROM properties WHERE owner_id=?)", [r.owner_id]);
  }
  res.json({ ok: true });
}));

const ROLES = ['student', 'owner', 'specialist', 'admin'] as const;
adminRouter.get('/admin/users', ah(async (req, res) => {
  const s = String(req.query.q || '').trim();
  const role = z.enum([...ROLES, 'all']).catch('all').parse(req.query.role ?? 'all');
  const where: string[] = [], args: any[] = [];
  if (s) { where.push('(u.full_name LIKE ? OR u.email LIKE ? OR u.whatsapp LIKE ?)'); args.push(`%${s}%`, `%${s}%`, `%${s}%`); }
  if (role !== 'all') { where.push('u.role=?'); args.push(role); }
  const rows = await q(`SELECT u.id, u.role, u.full_name, u.email, u.whatsapp, u.status, u.created_at, un.name AS university_name,
      (SELECT COUNT(*) FROM properties p WHERE p.owner_id=u.id) AS properties,
      (SELECT COUNT(*) FROM inquiries i WHERE i.student_id=u.id) AS inquiries
    FROM users u LEFT JOIN universities un ON un.id=u.university_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY u.created_at DESC LIMIT 1000`, args);
  res.json(rows);
}));

// El superadmin crea cuentas; si no pone contraseña se genera una y se muestra una sola vez
adminRouter.post('/admin/users', ah(async (req, res) => {
  const d = z.object({
    full_name: z.string().trim().min(2).max(120),
    email: z.string().trim().toLowerCase().email().max(160),
    whatsapp: z.string().trim().max(25).optional().nullable(),
    role: z.enum(ROLES),
    password: z.string().min(8).max(100).optional().or(z.literal('')),
  }).parse(req.body);
  const [dup] = await q('SELECT id FROM users WHERE email=?', [d.email]);
  if (dup) throw new HttpError(409, 'Ya existe una cuenta con ese correo.');
  const password = d.password || crypto.randomBytes(9).toString('base64url');
  const r = await exec('INSERT INTO users (role, full_name, email, password_hash, whatsapp) VALUES (?,?,?,?,?)',
    [d.role, d.full_name, d.email, await bcrypt.hash(password, 12), (d.whatsapp || '').replace(/\D/g, '') || null]);
  res.status(201).json({ id: r.insertId, password: d.password ? null : password });
}));

adminRouter.patch('/admin/users/:id', ah(async (req, res) => {
  const d = z.object({ status: z.enum(['active', 'suspended']).optional(), role: z.enum(ROLES).optional() }).parse(req.body);
  const id = Number(req.params.id);
  if (id === req.user!.id) throw new HttpError(400, 'No puedes cambiar tu propia cuenta desde aquí.');
  if (d.status) await exec('UPDATE users SET status=? WHERE id=?', [d.status, id]);
  if (d.role) await exec('UPDATE users SET role=? WHERE id=?', [d.role, id]);
  res.json({ ok: true });
}));

// Restablecer la contraseña de otra cuenta: se genera una nueva y se muestra una sola vez
adminRouter.post('/admin/users/:id/reset-password', ah(async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user!.id) throw new HttpError(400, 'Para tu propia cuenta usa "Mi perfil y contraseña".');
  const password = crypto.randomBytes(9).toString('base64url');
  // session_version+1: las sesiones abiertas con la contraseña anterior se cierran
  const r = await exec('UPDATE users SET password_hash=?, session_version=session_version+1 WHERE id=?', [await bcrypt.hash(password, 12), id]);
  if (!r.affectedRows) throw new HttpError(404, 'Usuario no encontrado.');
  res.json({ password });
}));

// Catálogos
const amenity = z.object({ name: z.string().trim().min(2).max(80), icon: z.string().trim().max(40).optional().nullable() });
adminRouter.post('/admin/amenities', ah(async (req, res) => {
  const d = amenity.parse(req.body);
  const r = await exec('INSERT INTO amenities (name, icon) VALUES (?,?)', [d.name, d.icon ?? null]);
  res.status(201).json({ id: r.insertId });
}));
adminRouter.put('/admin/amenities/:id', ah(async (req, res) => {
  const d = amenity.parse(req.body);
  await exec('UPDATE amenities SET name=?, icon=? WHERE id=?', [d.name, d.icon ?? null, Number(req.params.id)]);
  res.json({ ok: true });
}));
adminRouter.delete('/admin/amenities/:id', ah(async (req, res) => {
  await exec('DELETE FROM amenities WHERE id=?', [Number(req.params.id)]);
  res.json({ ok: true });
}));

const uni = z.object({ name: z.string().trim().min(2).max(160), city: z.string().trim().min(2).max(80), lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) });
adminRouter.post('/admin/universities', ah(async (req, res) => {
  const d = uni.parse(req.body);
  const r = await exec('INSERT INTO universities (name, city, lat, lng) VALUES (?,?,?,?)', [d.name, d.city, d.lat, d.lng]);
  res.status(201).json({ id: r.insertId });
}));
adminRouter.put('/admin/universities/:id', ah(async (req, res) => {
  const d = uni.parse(req.body);
  await exec('UPDATE universities SET name=?, city=?, lat=?, lng=? WHERE id=?', [d.name, d.city, d.lat, d.lng, Number(req.params.id)]);
  res.json({ ok: true });
}));
adminRouter.delete('/admin/universities/:id', ah(async (req, res) => {
  await exec('DELETE FROM universities WHERE id=?', [Number(req.params.id)]);
  res.json({ ok: true });
}));

adminRouter.get('/admin/stats', ah(async (_req, res) => {
  const [props] = await q(`SELECT SUM(status='published') AS published, SUM(status='pending') AS pending, SUM(status='blocked') AS blocked, COUNT(*) AS total FROM properties`);
  const users = await q('SELECT role, COUNT(*) AS n FROM users GROUP BY role');
  const [clicks] = await q('SELECT COUNT(*) AS total, SUM(created_at >= NOW() - INTERVAL 30 DAY) AS last30 FROM contact_clicks');
  const [reqs] = await q('SELECT COUNT(*) AS n FROM rental_requests WHERE active=1');
  const [inq] = await q('SELECT COUNT(*) AS total, SUM(reply IS NULL) AS open FROM inquiry_items');
  const [rep] = await q("SELECT COUNT(*) AS n FROM reports WHERE status='open'");
  res.json({
    properties: { published: Number(props.published || 0), pending: Number(props.pending || 0), blocked: Number(props.blocked || 0), total: Number(props.total || 0) },
    reports: { open: Number(rep.n || 0) },
    users: Object.fromEntries(users.map((u: any) => [u.role, Number(u.n)])),
    clicks: { total: Number(clicks.total || 0), last30: Number(clicks.last30 || 0) },
    activeRequests: Number(reqs.n || 0),
    inquiries: { total: Number(inq.total || 0), open: Number(inq.open || 0) },
  });
}));
