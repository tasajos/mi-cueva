import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { q, exec } from '../db';
import { ah, HttpError } from '../util';
import { requireRole } from '../auth';
import { enrich } from './common';

export const adminRouter = Router();
// El especialista solo puede crear y editar universidades; todo lo demás es del superadmin
const soloAdmin = requireRole('admin'), adminOEspecialista = requireRole('admin', 'specialist');
adminRouter.use('/admin', (req, res, next) =>
  (/^\/universities(\/\d+)?$/.test(req.path) && (req.method === 'POST' || req.method === 'PUT') ? adminOEspecialista : soloAdmin)(req, res, next));

adminRouter.get('/admin/properties', ah(async (req, res) => {
  const status = z.enum(['pending', 'published', 'paused', 'rented', 'rejected', 'draft', 'all']).default('pending').parse(req.query.status ?? 'pending');
  const rows = await q(`SELECT p.*, u.full_name AS owner_name, u.email AS owner_email,
      (SELECT COUNT(*) FROM contact_clicks c WHERE c.property_id=p.id) AS clicks
    FROM properties p JOIN users u ON u.id=p.owner_id ${status === 'all' ? '' : 'WHERE p.status=?'} ORDER BY p.updated_at DESC LIMIT 300`, status === 'all' ? [] : [status]);
  res.json(await enrich(rows));
}));

adminRouter.patch('/admin/properties/:id', ah(async (req, res) => {
  const d = z.object({ action: z.enum(['approve', 'reject', 'pause']), reason: z.string().trim().max(255).optional() }).parse(req.body);
  if (d.action === 'reject' && !d.reason) throw new HttpError(400, 'Escribe el motivo del rechazo.');
  const status = { approve: 'published', reject: 'rejected', pause: 'paused' }[d.action];
  const r = await exec('UPDATE properties SET status=?, reject_reason=? WHERE id=?', [status, d.action === 'reject' ? d.reason : null, Number(req.params.id)]);
  if (!r.affectedRows) throw new HttpError(404, 'Inmueble no encontrado.');
  res.json({ ok: true, status });
}));

adminRouter.delete('/admin/properties/:id', ah(async (req, res) => {
  await exec('DELETE FROM properties WHERE id=?', [Number(req.params.id)]);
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
  const r = await exec('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(password, 12), id]);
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
  const [props] = await q(`SELECT SUM(status='published') AS published, SUM(status='pending') AS pending, COUNT(*) AS total FROM properties`);
  const users = await q('SELECT role, COUNT(*) AS n FROM users GROUP BY role');
  const [clicks] = await q('SELECT COUNT(*) AS total, SUM(created_at >= NOW() - INTERVAL 30 DAY) AS last30 FROM contact_clicks');
  const [reqs] = await q('SELECT COUNT(*) AS n FROM rental_requests WHERE active=1');
  const [inq] = await q('SELECT COUNT(*) AS total, SUM(reply IS NULL) AS open FROM inquiry_items');
  res.json({
    properties: { published: Number(props.published || 0), pending: Number(props.pending || 0), total: Number(props.total || 0) },
    users: Object.fromEntries(users.map((u: any) => [u.role, Number(u.n)])),
    clicks: { total: Number(clicks.total || 0), last30: Number(clicks.last30 || 0) },
    activeRequests: Number(reqs.n || 0),
    inquiries: { total: Number(inq.total || 0), open: Number(inq.open || 0) },
  });
}));
