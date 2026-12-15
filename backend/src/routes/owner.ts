import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import { driveActivo, subirADrive, borrarDeDrive } from '../drive';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { q, exec, pool } from '../db';
import { ah, HttpError, fuzz, digits } from '../util';
import { requireRole } from '../auth';
import { config } from '../config';
import { enrich } from './common';

export const ownerRouter = Router();
ownerRouter.use('/owner', requireRole('owner', 'specialist', 'admin'));

const propSchema = z.object({
  title: z.string().trim().min(5).max(140),
  description: z.string().trim().max(3000).optional().nullable(),
  type: z.enum(['room', 'shared_room', 'studio', 'apartment']),
  price_month: z.coerce.number().positive().max(1e7),
  deposit: z.coerce.number().min(0).max(1e7).optional().nullable(),
  address: z.string().trim().min(3).max(200),
  city: z.string().trim().min(2).max(80),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  whatsapp: z.string().max(25),
  garage: z.enum(['none', 'car', 'motorcycle', 'both']).default('none'),
  pets_allowed: z.coerce.boolean().default(false),
  internet: z.enum(['none', 'own', 'shared']).default('none'),
  water: z.enum(['own', 'shared', 'included']).default('shared'),
  furnished: z.coerce.boolean().default(false),
  private_bathroom: z.coerce.boolean().default(false),
  gender_policy: z.enum(['any', 'women', 'men']).default('any'),
  min_months: z.coerce.number().int().min(1).max(60).default(6),
  rules: z.string().trim().max(2000).optional().nullable(),
  amenities: z.array(z.coerce.number().int().positive()).max(40).default([]),
  transport: z.array(z.object({
    kind: z.enum(['bus', 'minibus', 'train', 'bike', 'other']),
    name: z.string().trim().min(1).max(100),
    distance_m: z.coerce.number().int().min(0).max(30000).optional().nullable(),
  })).max(10).default([]),
});

async function ownProperty(id: number, user: { id: number; role: string }) {
  const [p] = await q('SELECT * FROM properties WHERE id=?', [id]);
  if (!p || (p.owner_id !== user.id && user.role !== 'admin')) throw new HttpError(404, 'No encontramos este inmueble.');
  return p;
}

async function saveRelations(conn: any, id: number, d: z.infer<typeof propSchema>) {
  await conn.query('DELETE FROM property_amenities WHERE property_id=?', [id]);
  if (d.amenities.length) await conn.query('INSERT IGNORE INTO property_amenities (property_id, amenity_id) VALUES ?', [d.amenities.map(a => [id, a])]);
  await conn.query('DELETE FROM property_transport WHERE property_id=?', [id]);
  if (d.transport.length) await conn.query('INSERT INTO property_transport (property_id, kind, name, distance_m) VALUES ?', [d.transport.map(t => [id, t.kind, t.name, t.distance_m ?? null])]);
}

ownerRouter.get('/owner/properties', ah(async (req, res) => {
  const rows = await q(`SELECT p.*, (SELECT COUNT(*) FROM contact_clicks c WHERE c.property_id=p.id) AS clicks
    FROM properties p WHERE p.owner_id=? ORDER BY p.created_at DESC`, [req.user!.id]);
  res.json(await enrich(rows));
}));

ownerRouter.get('/owner/properties/:id', ah(async (req, res) => {
  const p = await ownProperty(Number(req.params.id), req.user!);
  const [full] = await enrich([p]);
  res.json(full);
}));

ownerRouter.post('/owner/properties', ah(async (req, res) => {
  const d = propSchema.parse(req.body);
  const pub = fuzz(d.lat, d.lng);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [r]: any = await conn.query(`INSERT INTO properties (owner_id,title,description,type,price_month,deposit,address,city,lat,lng,public_lat,public_lng,whatsapp,
      garage,pets_allowed,internet,water,furnished,private_bathroom,gender_policy,min_months,rules,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending')`,
      [req.user!.id, d.title, d.description ?? null, d.type, d.price_month, d.deposit ?? null, d.address, d.city, d.lat, d.lng, pub.lat, pub.lng, digits(d.whatsapp),
       d.garage, d.pets_allowed, d.internet, d.water, d.furnished, d.private_bathroom, d.gender_policy, d.min_months, d.rules ?? null]);
    await saveRelations(conn, r.insertId, d);
    await conn.commit();
    res.status(201).json({ id: r.insertId, status: 'pending' });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

ownerRouter.put('/owner/properties/:id', ah(async (req, res) => {
  const p = await ownProperty(Number(req.params.id), req.user!);
  const d = propSchema.parse(req.body);
  const moved = Number(p.lat) !== d.lat || Number(p.lng) !== d.lng;
  const pub = moved ? fuzz(d.lat, d.lng) : { lat: p.public_lat, lng: p.public_lng };
  // Si cambia el precio vuelve a revisión (salvo que lo edite el admin)
  const needsReview = req.user!.role !== 'admin' && (Number(p.price_month) !== d.price_month || p.status === 'rejected');
  const status = needsReview ? 'pending' : p.status;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(`UPDATE properties SET title=?,description=?,type=?,price_month=?,deposit=?,address=?,city=?,lat=?,lng=?,public_lat=?,public_lng=?,whatsapp=?,
      garage=?,pets_allowed=?,internet=?,water=?,furnished=?,private_bathroom=?,gender_policy=?,min_months=?,rules=?,status=?,reject_reason=IF(?='pending',NULL,reject_reason) WHERE id=?`,
      [d.title, d.description ?? null, d.type, d.price_month, d.deposit ?? null, d.address, d.city, d.lat, d.lng, pub.lat, pub.lng, digits(d.whatsapp),
       d.garage, d.pets_allowed, d.internet, d.water, d.furnished, d.private_bathroom, d.gender_policy, d.min_months, d.rules ?? null, status, status, p.id]);
    await saveRelations(conn, p.id, d);
    await conn.commit();
    res.json({ id: p.id, status });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

ownerRouter.patch('/owner/properties/:id/status', ah(async (req, res) => {
  const p = await ownProperty(Number(req.params.id), req.user!);
  const { status } = z.object({ status: z.enum(['paused', 'rented', 'published']) }).parse(req.body);
  if (status === 'published' && !['paused', 'rented'].includes(p.status)) throw new HttpError(400, 'Solo puedes reactivar un inmueble pausado o alquilado ya aprobado.');
  if (status !== 'published' && p.status !== 'published' && p.status !== 'paused' && p.status !== 'rented') throw new HttpError(400, 'Este inmueble aún no está publicado.');
  await exec('UPDATE properties SET status=? WHERE id=?', [status, p.id]);
  res.json({ ok: true, status });
}));

ownerRouter.delete('/owner/properties/:id', ah(async (req, res) => {
  const p = await ownProperty(Number(req.params.id), req.user!);
  const photos = await q('SELECT url FROM property_photos WHERE property_id=?', [p.id]);
  await exec('DELETE FROM properties WHERE id=?', [p.id]);
  photos.forEach((ph: any) => removeFile(ph.url));
  res.json({ ok: true });
}));

// ----- Fotos -----
// Se guardan en Google Drive (si está configurado) o en la carpeta uploads del servidor.
fs.mkdirSync(config.uploadsDir, { recursive: true });
const EXT: Record<string, string> = { 'image/png': '.png', 'image/webp': '.webp', 'image/jpeg': '.jpg' };
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 10 },
  fileFilter: (_req, f, cb) => cb(null, f.mimetype in EXT),
});

async function guardarFoto(f: Express.Multer.File, propId: number): Promise<string> {
  const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${EXT[f.mimetype]}`;
  if (driveActivo()) return `/api/media/${await subirADrive(f.buffer, `inmueble-${propId}-${name}`, f.mimetype)}`;
  await fs.promises.writeFile(path.join(config.uploadsDir, name), f.buffer);
  return `${config.uploadsUrl}/${name}`;
}

function removeFile(url: string) {
  const m = /^\/api\/media\/([\w-]+)$/.exec(url);
  if (m) { if (driveActivo()) borrarDeDrive(m[1]).catch(e => console.error('Drive: no se pudo borrar', m[1], e?.message)); return; }
  fs.promises.unlink(path.join(config.uploadsDir, path.basename(url))).catch(() => {});
}

ownerRouter.post('/owner/properties/:id/photos', upload.array('photos', 10), ah(async (req, res) => {
  const files = (req.files as Express.Multer.File[]) || [];
  const p = await ownProperty(Number(req.params.id), req.user!);
  const [{ n }] = await q('SELECT COUNT(*) AS n FROM property_photos WHERE property_id=?', [p.id]);
  if (n + files.length > 10) throw new HttpError(400, 'Máximo 10 fotos por inmueble.');
  if (!files.length) throw new HttpError(400, 'Sube fotos en formato JPG, PNG o WEBP.');
  const urls: string[] = [];
  try { for (const f of files) urls.push(await guardarFoto(f, p.id)); }
  catch (e: any) { urls.forEach(removeFile); console.error('Error al guardar fotos:', e?.message); throw new HttpError(502, 'No se pudieron guardar las fotos. Intenta de nuevo.'); }
  await exec('INSERT INTO property_photos (property_id, url, sort_order) VALUES ?', [urls.map((u, i) => [p.id, u, n + i])]);
  res.status(201).json(await q('SELECT id, url FROM property_photos WHERE property_id=? ORDER BY sort_order, id', [p.id]));
}));

ownerRouter.delete('/owner/photos/:photoId', ah(async (req, res) => {
  const [ph] = await q('SELECT ph.*, p.owner_id FROM property_photos ph JOIN properties p ON p.id=ph.property_id WHERE ph.id=?', [Number(req.params.photoId)]);
  if (!ph || (ph.owner_id !== req.user!.id && req.user!.role !== 'admin')) throw new HttpError(404, 'Foto no encontrada.');
  await exec('DELETE FROM property_photos WHERE id=?', [ph.id]);
  removeFile(ph.url);
  res.json({ ok: true });
}));

ownerRouter.patch('/owner/properties/:id/cover', ah(async (req, res) => {
  const p = await ownProperty(Number(req.params.id), req.user!);
  const { photoId } = z.object({ photoId: z.coerce.number().int() }).parse(req.body);
  const photos = await q('SELECT id FROM property_photos WHERE property_id=? ORDER BY sort_order, id', [p.id]);
  const order = [photoId, ...photos.map((x: any) => x.id).filter((x: number) => x !== photoId)];
  for (let i = 0; i < order.length; i++) await exec('UPDATE property_photos SET sort_order=? WHERE id=? AND property_id=?', [i, order[i], p.id]);
  res.json({ ok: true });
}));

// ----- Solicitudes de estudiantes que coinciden -----
ownerRouter.get('/owner/matching-requests', ah(async (req, res) => {
  const rows = await q(`
    SELECT r.*, u.full_name AS student_name, u.whatsapp AS student_whatsapp, un.name AS university_name,
      p.id AS property_id, p.title AS property_title
    FROM rental_requests r
    JOIN users u ON u.id=r.student_id AND u.status='active'
    LEFT JOIN universities un ON un.id=r.near_university_id
    JOIN properties p ON p.owner_id=? AND p.status='published'
    WHERE r.active=1
      AND (r.max_price IS NULL OR p.price_month<=r.max_price)
      AND (r.type IS NULL OR r.type=p.type)
      AND (r.needs_garage=0 OR p.garage<>'none')
      AND (r.has_pets=0 OR p.pets_allowed=1)
      AND (r.needs_internet=0 OR p.internet<>'none')
      AND (r.water_pref='any' OR r.water_pref=p.water)
      AND (r.needs_transport=0 OR EXISTS (SELECT 1 FROM property_transport t WHERE t.property_id=p.id))
      AND (un.id IS NULL OR 6371000*2*ASIN(SQRT(POW(SIN(RADIANS(p.lat-un.lat)/2),2)+COS(RADIANS(un.lat))*COS(RADIANS(p.lat))*POW(SIN(RADIANS(p.lng-un.lng)/2),2))) <= r.radius_m)
    ORDER BY r.created_at DESC LIMIT 200`, [req.user!.id]);
  res.json(rows);
}));

// ----- Consultas de estudiantes sobre mis inmuebles -----
ownerRouter.get('/owner/inquiries', ah(async (req, res) => {
  const rows = await q(`SELECT ii.id, ii.property_id, ii.reply, ii.replied_at, i.message, i.created_at,
      s.full_name AS student_name, un.name AS university_name, p.title AS property_title,
      (SELECT COUNT(*) FROM inquiry_items x WHERE x.inquiry_id=i.id) AS compared_with
    FROM inquiry_items ii JOIN inquiries i ON i.id=ii.inquiry_id JOIN properties p ON p.id=ii.property_id
    JOIN users s ON s.id=i.student_id LEFT JOIN universities un ON un.id=s.university_id
    WHERE p.owner_id=? ORDER BY (ii.reply IS NULL) DESC, i.created_at DESC LIMIT 300`, [req.user!.id]);
  res.json(rows);
}));

ownerRouter.get('/owner/inquiries/open', ah(async (req, res) => {
  const [r] = await q('SELECT COUNT(*) AS n FROM inquiry_items ii JOIN properties p ON p.id=ii.property_id WHERE p.owner_id=? AND ii.reply IS NULL', [req.user!.id]);
  res.json({ n: Number(r.n) });
}));

ownerRouter.post('/owner/inquiries/:id/reply', ah(async (req, res) => {
  const { reply } = z.object({ reply: z.string().trim().min(2, 'Escribe tu respuesta.').max(1500) }).parse(req.body);
  const r = await exec(`UPDATE inquiry_items ii JOIN properties p ON p.id=ii.property_id
    SET ii.reply=?, ii.replied_at=NOW(), ii.seen_by_student=0 WHERE ii.id=? AND p.owner_id=?`, [reply, Number(req.params.id), req.user!.id]);
  if (!r.affectedRows) throw new HttpError(404, 'Consulta no encontrada.');
  res.json({ ok: true });
}));
