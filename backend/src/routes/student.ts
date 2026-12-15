import { Router } from 'express';
import { z } from 'zod';
import { q, exec } from '../db';
import { ah, HttpError } from '../util';
import { requireRole } from '../auth';
import { enrich, publicProperty } from './common';

export const studentRouter = Router();
studentRouter.use('/student', requireRole('student'));

studentRouter.get('/student/favorites', ah(async (req, res) => {
  const rows = await q(`SELECT p.* FROM favorites f JOIN properties p ON p.id=f.property_id
    WHERE f.user_id=? AND p.status IN ('published','paused','rented') ORDER BY f.created_at DESC`, [req.user!.id]);
  res.json((await enrich(rows)).map(publicProperty));
}));

studentRouter.post('/student/favorites', ah(async (req, res) => {
  const { property_id } = z.object({ property_id: z.coerce.number().int().positive() }).parse(req.body);
  const [p] = await q("SELECT id FROM properties WHERE id=? AND status='published'", [property_id]);
  if (!p) throw new HttpError(404, 'No encontramos este inmueble.');
  await exec('INSERT IGNORE INTO favorites (user_id, property_id) VALUES (?,?)', [req.user!.id, property_id]);
  res.status(201).json({ ok: true });
}));

studentRouter.delete('/student/favorites/:propertyId', ah(async (req, res) => {
  await exec('DELETE FROM favorites WHERE user_id=? AND property_id=?', [req.user!.id, Number(req.params.propertyId)]);
  res.json({ ok: true });
}));

const reqSchema = z.object({
  max_price: z.coerce.number().positive().optional().nullable(),
  type: z.enum(['room', 'shared_room', 'studio', 'apartment']).optional().nullable(),
  needs_garage: z.coerce.boolean().default(false),
  has_pets: z.coerce.boolean().default(false),
  needs_internet: z.coerce.boolean().default(false),
  water_pref: z.enum(['any', 'own', 'shared', 'included']).default('any'),
  needs_transport: z.coerce.boolean().default(false),
  near_university_id: z.coerce.number().int().positive().optional().nullable(),
  radius_m: z.coerce.number().int().min(200).max(20000).default(2000),
  notes: z.string().trim().max(500).optional().nullable(),
  active: z.coerce.boolean().default(true),
});

studentRouter.get('/student/requests', ah(async (req, res) => {
  res.json(await q(`SELECT r.*, u.name AS university_name FROM rental_requests r LEFT JOIN universities u ON u.id=r.near_university_id
    WHERE r.student_id=? ORDER BY r.created_at DESC`, [req.user!.id]));
}));

studentRouter.post('/student/requests', ah(async (req, res) => {
  const d = reqSchema.parse(req.body);
  const [{ n }] = await q('SELECT COUNT(*) AS n FROM rental_requests WHERE student_id=?', [req.user!.id]);
  if (n >= 10) throw new HttpError(400, 'Puedes tener hasta 10 solicitudes. Borra alguna para crear otra.');
  const r = await exec(`INSERT INTO rental_requests (student_id,max_price,type,needs_garage,has_pets,needs_internet,water_pref,needs_transport,near_university_id,radius_m,notes,active)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [req.user!.id, d.max_price ?? null, d.type ?? null, d.needs_garage, d.has_pets, d.needs_internet, d.water_pref,
    d.needs_transport, d.near_university_id ?? null, d.radius_m, d.notes ?? null, d.active]);
  res.status(201).json({ id: r.insertId });
}));

studentRouter.put('/student/requests/:id', ah(async (req, res) => {
  const d = reqSchema.parse(req.body);
  const r = await exec(`UPDATE rental_requests SET max_price=?,type=?,needs_garage=?,has_pets=?,needs_internet=?,water_pref=?,needs_transport=?,near_university_id=?,radius_m=?,notes=?,active=?
    WHERE id=? AND student_id=?`, [d.max_price ?? null, d.type ?? null, d.needs_garage, d.has_pets, d.needs_internet, d.water_pref, d.needs_transport,
    d.near_university_id ?? null, d.radius_m, d.notes ?? null, d.active, Number(req.params.id), req.user!.id]);
  if (!r.affectedRows) throw new HttpError(404, 'Solicitud no encontrada.');
  res.json({ ok: true });
}));

studentRouter.delete('/student/requests/:id', ah(async (req, res) => {
  await exec('DELETE FROM rental_requests WHERE id=? AND student_id=?', [Number(req.params.id), req.user!.id]);
  res.json({ ok: true });
}));
