import { Router } from 'express';
import { z } from 'zod';
import { q, exec, pool } from '../db';
import { ah, HttpError } from '../util';
import { requireRole } from '../auth';
import { cleanRich, richToText } from '../richtext';
import { enrich, matchSql, publicProperty } from './common';

export const studentRouter = Router();
studentRouter.use('/student', requireRole('student'));

// Propietario activo: un suspendido no recibe consultas ni favoritos nuevos
const OWNER_ACTIVE = "EXISTS (SELECT 1 FROM users o WHERE o.id=p.owner_id AND o.status='active')";

studentRouter.get('/student/favorites', ah(async (req, res) => {
  const rows = await q(`SELECT p.* FROM favorites f JOIN properties p ON p.id=f.property_id
    WHERE f.user_id=? AND p.status IN ('published','paused','rented') AND ${OWNER_ACTIVE} ORDER BY f.created_at DESC`, [req.user!.id]);
  res.json((await enrich(rows)).map(publicProperty));
}));

studentRouter.post('/student/favorites', ah(async (req, res) => {
  const { property_id } = z.object({ property_id: z.coerce.number().int().positive() }).parse(req.body);
  const [p] = await q(`SELECT p.id, p.price_month FROM properties p WHERE p.id=? AND p.status='published' AND ${OWNER_ACTIVE}`, [property_id]);
  if (!p) throw new HttpError(404, 'No encontramos este inmueble.');
  // price_at_save: precio de referencia para avisar si baja
  await exec('INSERT IGNORE INTO favorites (user_id, property_id, price_at_save) VALUES (?,?,?)', [req.user!.id, property_id, p.price_month]);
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
  // Vacío o null = sin límite
  move_by: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'fecha inválida'), z.literal(''), z.null()]).optional().transform(v => v || null),
  max_months: z.union([z.coerce.number().int().min(1).max(60), z.literal(''), z.null()]).optional().transform(v => v || null),
});

studentRouter.get('/student/requests', ah(async (req, res) => {
  res.json(await q(`SELECT r.*, u.name AS university_name FROM rental_requests r LEFT JOIN universities u ON u.id=r.near_university_id
    WHERE r.student_id=? ORDER BY r.created_at DESC`, [req.user!.id]));
}));

studentRouter.post('/student/requests', ah(async (req, res) => {
  const d = reqSchema.parse(req.body);
  const [{ n }] = await q('SELECT COUNT(*) AS n FROM rental_requests WHERE student_id=?', [req.user!.id]);
  if (n >= 10) throw new HttpError(400, 'Puedes tener hasta 10 solicitudes. Borra alguna para crear otra.');
  const r = await exec(`INSERT INTO rental_requests (student_id,max_price,type,needs_garage,has_pets,needs_internet,water_pref,needs_transport,near_university_id,radius_m,notes,active,move_by,max_months)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [req.user!.id, d.max_price ?? null, d.type ?? null, d.needs_garage, d.has_pets, d.needs_internet, d.water_pref,
    d.needs_transport, d.near_university_id ?? null, d.radius_m, d.notes ?? null, d.active, d.move_by, d.max_months]);
  res.status(201).json({ id: r.insertId });
}));

studentRouter.put('/student/requests/:id', ah(async (req, res) => {
  const d = reqSchema.parse(req.body);
  const r = await exec(`UPDATE rental_requests SET max_price=?,type=?,needs_garage=?,has_pets=?,needs_internet=?,water_pref=?,needs_transport=?,near_university_id=?,radius_m=?,notes=?,active=?,move_by=?,max_months=?
    WHERE id=? AND student_id=?`, [d.max_price ?? null, d.type ?? null, d.needs_garage, d.has_pets, d.needs_internet, d.water_pref, d.needs_transport,
    d.near_university_id ?? null, d.radius_m, d.notes ?? null, d.active, d.move_by, d.max_months, Number(req.params.id), req.user!.id]);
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
    message: z.string().max(8000),
  }).parse(req.body);
  const message = cleanRich(d.message);
  const len = richToText(message).length;
  if (len < 5) throw new HttpError(400, 'Escribe tu consulta.');
  if (len > 1000) throw new HttpError(400, 'Tu consulta es muy larga (máximo 1000 caracteres).');
  const ids = [...new Set(d.property_ids)];
  const ok = await q(`SELECT p.id FROM properties p WHERE p.id IN (?) AND p.status='published' AND ${OWNER_ACTIVE}`, [ids]);
  if (ok.length !== ids.length) throw new HttpError(400, 'Alguno de los inmuebles ya no está disponible.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [r]: any = await conn.query('INSERT INTO inquiries (student_id, message) VALUES (?,?)', [req.user!.id, message]);
    await conn.query('INSERT INTO inquiry_items (inquiry_id, property_id) VALUES ?', [ids.map(id => [r.insertId, id])]);
    await conn.commit();
    res.status(201).json({ id: r.insertId });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

studentRouter.get('/student/inquiries', ah(async (req, res) => {
  const inqs = await q('SELECT id, message, created_at FROM inquiries WHERE student_id=? ORDER BY created_at DESC LIMIT 100', [req.user!.id]);
  if (!inqs.length) return res.json([]);
  const items = await q(`SELECT ii.id, ii.inquiry_id, ii.property_id, ii.reply, ii.replied_at, ii.seen_by_student,
      p.title, p.type, p.price_month, p.city, p.status, u.full_name AS owner_name,
      (SELECT url FROM property_photos ph WHERE ph.property_id=p.id ORDER BY sort_order, id LIMIT 1) AS cover
    FROM inquiry_items ii JOIN properties p ON p.id=ii.property_id JOIN users u ON u.id=p.owner_id
    WHERE ii.inquiry_id IN (?) ORDER BY ii.id`, [inqs.map((i: any) => i.id)]);
  res.json(inqs.map((i: any) => ({ ...i, message: cleanRich(i.message), items: items.filter((x: any) => x.inquiry_id === i.id).map((x: any) => ({ ...x, reply: x.reply ? cleanRich(x.reply) : null })) })));
}));

// Marca como vistas las respuestas que la bandeja mostró (para el contador del menú). Solo esos IDs: las que llegaron
// después del GET o quedaron fuera de las 100 consultas cargadas siguen sin leer.
studentRouter.post('/student/inquiries/seen', ah(async (req, res) => {
  const { item_ids } = z.object({ item_ids: z.array(z.coerce.number().int().positive()).max(500).default([]) }).parse(req.body ?? {});
  if (item_ids.length) await exec(`UPDATE inquiry_items ii JOIN inquiries i ON i.id=ii.inquiry_id SET ii.seen_by_student=1
    WHERE i.student_id=? AND ii.reply IS NOT NULL AND ii.id IN (?)`, [req.user!.id, item_ids]);
  res.json({ ok: true });
}));

studentRouter.get('/student/inquiries/unread', ah(async (req, res) => {
  const [r] = await q('SELECT COUNT(*) AS n FROM inquiry_items ii JOIN inquiries i ON i.id=ii.inquiry_id WHERE i.student_id=? AND ii.reply IS NOT NULL AND ii.seen_by_student=0', [req.user!.id]);
  res.json({ n: Number(r.n) });
}));

// ----- Novedades: inmuebles nuevos que coinciden con lo que busco y bajas de precio en favoritos -----
// Usa la ubicación pública: con la exacta, variando el radio de la solicitud se podría deducir dónde está el inmueble
const MAX_FRESH = 30;
async function alerts(uid: number) {
  // Los MAX_FRESH más antiguos desde la última visita (y se muestran del más nuevo al más viejo): al marcarlos como vistos
  // hasta el published_at mayor mostrado, los que no entraron (más nuevos) siguen pendientes para la próxima vez
  const fresh = await q(`SELECT * FROM (SELECT DISTINCT p.* FROM rental_requests r
      JOIN users me ON me.id=r.student_id
      LEFT JOIN universities un ON un.id=r.near_university_id
      JOIN properties p ON p.status='published' AND p.published_at > COALESCE(me.alerts_seen_at, NOW() - INTERVAL 14 DAY)
    WHERE r.student_id=? AND r.active=1 AND ${OWNER_ACTIVE}
      AND ${matchSql('p.public_lat', 'p.public_lng')}
    ORDER BY p.published_at, p.id LIMIT ${MAX_FRESH}) x ORDER BY x.published_at DESC, x.id DESC`, [uid]);
  const drops = await q(`SELECT p.*, f.price_at_save AS old_price FROM favorites f JOIN properties p ON p.id=f.property_id
    WHERE f.user_id=? AND p.status='published' AND ${OWNER_ACTIVE} AND f.price_at_save IS NOT NULL AND p.price_month < f.price_at_save
    ORDER BY f.created_at DESC`, [uid]);
  return { fresh, drops };
}

studentRouter.get('/student/alerts', ah(async (req, res) => {
  const { fresh, drops } = await alerts(req.user!.id);
  res.json({
    fresh: (await enrich(fresh)).map(publicProperty),
    drops: (await enrich(drops)).map((p: any) => ({ ...publicProperty(p), old_price: Number(p.old_price) })),
  });
}));

studentRouter.get('/student/alerts/count', ah(async (req, res) => {
  const { fresh, drops } = await alerts(req.user!.id);
  res.json({ n: fresh.length + drops.length });
}));

// Marca como visto solo lo que se mostró: lo publicado hasta el published_at mayor de la lista deja de ser "nuevo"
// y, en los favoritos con baja que se mostraron, el precio actual pasa a ser la referencia
studentRouter.post('/student/alerts/seen', ah(async (req, res) => {
  const d = z.object({
    fresh_until: z.coerce.date().optional().nullable(),
    drop_ids: z.array(z.coerce.number().int().positive()).max(500).default([]),
  }).parse(req.body ?? {});
  const uid = req.user!.id;
  // Nunca retrocede ni pasa de ahora (el valor lo manda el navegador)
  if (d.fresh_until) await exec('UPDATE users SET alerts_seen_at=LEAST(GREATEST(COALESCE(alerts_seen_at, ?), ?), NOW()) WHERE id=?', [d.fresh_until, d.fresh_until, uid]);
  if (d.drop_ids.length) await exec('UPDATE favorites f JOIN properties p ON p.id=f.property_id SET f.price_at_save=p.price_month WHERE f.user_id=? AND f.property_id IN (?)', [uid, d.drop_ids]);
  res.json({ ok: true });
}));
