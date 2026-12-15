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

// ----- Consultas: pedir más información a varios inmuebles a la vez (1 a 5) -----
studentRouter.post('/student/inquiries', ah(async (req, res) => {
  const d = z.object({
    property_ids: z.array(z.coerce.number().int().positive()).min(1).max(5),
    message: z.string().trim().min(5, 'Escribe tu consulta.').max(1000),
  }).parse(req.body);
  const ids = [...new Set(d.property_ids)];
  const ok = await q("SELECT id FROM properties WHERE id IN (?) AND status='published'", [ids]);
  if (ok.length !== ids.length) throw new HttpError(400, 'Alguno de los inmuebles ya no está disponible.');
  const r = await exec('INSERT INTO inquiries (student_id, message) VALUES (?,?)', [req.user!.id, d.message]);
  await exec('INSERT INTO inquiry_items (inquiry_id, property_id) VALUES ?', [ids.map(id => [r.insertId, id])]);
  res.status(201).json({ id: r.insertId });
}));

studentRouter.get('/student/inquiries', ah(async (req, res) => {
  const inqs = await q('SELECT id, message, created_at FROM inquiries WHERE student_id=? ORDER BY created_at DESC LIMIT 100', [req.user!.id]);
  if (!inqs.length) return res.json([]);
  const items = await q(`SELECT ii.id, ii.inquiry_id, ii.property_id, ii.reply, ii.replied_at, ii.seen_by_student,
      p.title, p.type, p.price_month, p.city, p.status, u.full_name AS owner_name,
      (SELECT url FROM property_photos ph WHERE ph.property_id=p.id ORDER BY sort_order, id LIMIT 1) AS cover
    FROM inquiry_items ii JOIN properties p ON p.id=ii.property_id JOIN users u ON u.id=p.owner_id
    WHERE ii.inquiry_id IN (?) ORDER BY ii.id`, [inqs.map((i: any) => i.id)]);
  res.json(inqs.map((i: any) => ({ ...i, items: items.filter((x: any) => x.inquiry_id === i.id) })));
}));

// Marca como vistas las respuestas (para el contador del menú)
studentRouter.post('/student/inquiries/seen', ah(async (req, res) => {
  await exec('UPDATE inquiry_items ii JOIN inquiries i ON i.id=ii.inquiry_id SET ii.seen_by_student=1 WHERE i.student_id=? AND ii.reply IS NOT NULL', [req.user!.id]);
  res.json({ ok: true });
}));

studentRouter.get('/student/inquiries/unread', ah(async (req, res) => {
  const [r] = await q('SELECT COUNT(*) AS n FROM inquiry_items ii JOIN inquiries i ON i.id=ii.inquiry_id WHERE i.student_id=? AND ii.reply IS NOT NULL AND ii.seen_by_student=0', [req.user!.id]);
  res.json({ n: Number(r.n) });
}));
