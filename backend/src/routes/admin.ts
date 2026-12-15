import { Router } from 'express';
import { z } from 'zod';
import { q, exec } from '../db';
import { ah, HttpError } from '../util';
import { requireRole } from '../auth';
import { enrich } from './common';

export const adminRouter = Router();
adminRouter.use('/admin', requireRole('admin'));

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

adminRouter.get('/admin/users', ah(async (req, res) => {
  const s = String(req.query.q || '').trim();
  const rows = await q(`SELECT u.id, u.role, u.full_name, u.email, u.whatsapp, u.status, u.created_at,
      (SELECT COUNT(*) FROM properties p WHERE p.owner_id=u.id) AS properties
    FROM users u ${s ? 'WHERE u.full_name LIKE ? OR u.email LIKE ?' : ''} ORDER BY u.created_at DESC LIMIT 500`, s ? [`%${s}%`, `%${s}%`] : []);
  res.json(rows);
}));

adminRouter.patch('/admin/users/:id', ah(async (req, res) => {
  const d = z.object({ status: z.enum(['active', 'suspended']).optional(), role: z.enum(['student', 'owner', 'admin']).optional() }).parse(req.body);
  const id = Number(req.params.id);
  if (id === req.user!.id) throw new HttpError(400, 'No puedes cambiar tu propia cuenta desde aquí.');
  if (d.status) await exec('UPDATE users SET status=? WHERE id=?', [d.status, id]);
  if (d.role) await exec('UPDATE users SET role=? WHERE id=?', [d.role, id]);
  res.json({ ok: true });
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
  res.json({
    properties: { published: Number(props.published || 0), pending: Number(props.pending || 0), total: Number(props.total || 0) },
    users: Object.fromEntries(users.map((u: any) => [u.role, Number(u.n)])),
    clicks: { total: Number(clicks.total || 0), last30: Number(clicks.last30 || 0) },
    activeRequests: Number(reqs.n || 0),
  });
}));
