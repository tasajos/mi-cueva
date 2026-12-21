import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import { driveActivo, subirADrive } from '../drive';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { q, exec, pool } from '../db';
import { ah, HttpError, fuzz, digits } from '../util';
import { requireRole } from '../auth';
import { cleanRich, richToText } from '../richtext';
import { config } from '../config';
import { enrich, matchSql, transitLinesAt } from './common';
import { deleteProperty, removeFile } from '../photos';

export const ownerRouter = Router();
ownerRouter.use('/owner', requireRole('owner', 'specialist', 'admin'));

const cost = z.coerce.number().min(0).max(1e6).optional().nullable().transform(v => v ?? null);

const propSchema = z.object({
  title: z.string().trim().min(5).max(140),
  description: z.string().trim().max(3000).optional().nullable(),
  type: z.enum(['room', 'shared_room', 'studio', 'apartment']),
  price_month: z.coerce.number().positive().max(1e7),
  deposit: z.coerce.number().min(0).max(1e7).optional().nullable(),
  address: z.string().trim().min(3).max(200),
  public_zone: z.string().trim().max(120).optional().nullable().transform(v => v || null),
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
  // Vacío o null = disponible ya
  available_from: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'fecha inválida'), z.literal(''), z.null()]).optional().transform(v => v || null),
  // Gastos mensuales: null = no informado, 0 = incluido en el precio
  cost_electricity: cost, cost_water: cost, cost_internet: cost, cost_fees: cost,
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
    const [r]: any = await conn.query(`INSERT INTO properties (owner_id,title,description,type,price_month,deposit,address,public_zone,city,lat,lng,public_lat,public_lng,whatsapp,
      garage,pets_allowed,internet,water,furnished,private_bathroom,gender_policy,min_months,rules,available_from,cost_electricity,cost_water,cost_internet,cost_fees,
      transit_lines,last_confirmed_at,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NOW(),'pending')`,
      [req.user!.id, d.title, d.description ?? null, d.type, d.price_month, d.deposit ?? null, d.address, d.public_zone, d.city, d.lat, d.lng, pub.lat, pub.lng, digits(d.whatsapp),
       d.garage, d.pets_allowed, d.internet, d.water, d.furnished, d.private_bathroom, d.gender_policy, d.min_months, d.rules ?? null,
       d.available_from, d.cost_electricity, d.cost_water, d.cost_internet, d.cost_fees, transitLinesAt(pub.lat, pub.lng)]);
    await saveRelations(conn, r.insertId, d);
    await conn.commit();
    res.status(201).json({ id: r.insertId, status: 'pending' });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

const BLOCKED_MSG = 'El equipo de Micueva bloqueó este anuncio. Escríbenos si crees que es un error.';
const LIVE = ['published', 'paused', 'rented'];
const same = (a: any, b: any) => String(a ?? '').trim() === String(b ?? '').trim();

ownerRouter.put('/owner/properties/:id', ah(async (req, res) => {
  const p = await ownProperty(Number(req.params.id), req.user!);
  const d = propSchema.parse(req.body);
  const isAdmin = req.user!.role === 'admin';
  const moved = Number(p.lat).toFixed(6) !== d.lat.toFixed(6) || Number(p.lng).toFixed(6) !== d.lng.toFixed(6);
  const pub = moved ? fuzz(d.lat, d.lng) : { lat: Number(p.public_lat), lng: Number(p.public_lng) };
  // Los cambios que un estafador usaría (contacto, textos, ubicación, precio) vuelven a revisión, salvo que edite el admin.
  // Un anuncio bloqueado por el equipo sigue bloqueado aunque se edite.
  const sensitive = moved || Number(p.price_month) !== d.price_month || !same(p.title, d.title) || !same(p.description, d.description)
    || !same(p.address, d.address) || !same(p.public_zone, d.public_zone) || !same(p.whatsapp, digits(d.whatsapp)) || !same(p.rules, d.rules);
  const needsReview = !isAdmin && p.status !== 'blocked' && (p.status === 'rejected' || (sensitive && LIVE.includes(p.status)));
  const status = needsReview ? 'pending' : p.status;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(`UPDATE properties SET title=?,description=?,type=?,price_month=?,deposit=?,address=?,public_zone=?,city=?,lat=?,lng=?,public_lat=?,public_lng=?,whatsapp=?,
      garage=?,pets_allowed=?,internet=?,water=?,furnished=?,private_bathroom=?,gender_policy=?,min_months=?,rules=?,available_from=?,
      cost_electricity=?,cost_water=?,cost_internet=?,cost_fees=?,transit_lines=?,last_confirmed_at=IF(?,NOW(),last_confirmed_at),
      status=?,reject_reason=IF(?='pending',NULL,reject_reason) WHERE id=?`,
      [d.title, d.description ?? null, d.type, d.price_month, d.deposit ?? null, d.address, d.public_zone, d.city, d.lat, d.lng, pub.lat, pub.lng, digits(d.whatsapp),
       d.garage, d.pets_allowed, d.internet, d.water, d.furnished, d.private_bathroom, d.gender_policy, d.min_months, d.rules ?? null, d.available_from,
       d.cost_electricity, d.cost_water, d.cost_internet, d.cost_fees, transitLinesAt(pub.lat, pub.lng), !isAdmin, status, status, p.id]);
    await saveRelations(conn, p.id, d);
    await conn.commit();
    res.json({ id: p.id, status });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

ownerRouter.patch('/owner/properties/:id/status', ah(async (req, res) => {
  const p = await ownProperty(Number(req.params.id), req.user!);
  const { status } = z.object({ status: z.enum(['paused', 'rented', 'published']) }).parse(req.body);
  if (p.status === 'blocked') throw new HttpError(403, BLOCKED_MSG);
  if (status === 'published' && !['paused', 'rented'].includes(p.status)) throw new HttpError(400, 'Solo puedes reactivar un inmueble pausado o alquilado ya aprobado.');
  if (status !== 'published' && !LIVE.includes(p.status)) throw new HttpError(400, 'Este inmueble aún no está publicado.');
  // Volver a publicar cuenta como confirmar que sigue disponible
  await exec('UPDATE properties SET status=?, last_confirmed_at=IF(?,NOW(),last_confirmed_at) WHERE id=?', [status, status === 'published', p.id]);
  res.json({ ok: true, status });
}));

// "Sigue disponible": evita que el anuncio quede por confirmar (30 días) o se pause solo (45 días)
ownerRouter.post('/owner/properties/:id/confirm', ah(async (req, res) => {
  const p = await ownProperty(Number(req.params.id), req.user!);
  if (p.status === 'blocked') throw new HttpError(403, BLOCKED_MSG);
  await exec('UPDATE properties SET last_confirmed_at=NOW(), updated_at=updated_at WHERE id=?', [p.id]);
  res.json({ ok: true });
}));

ownerRouter.delete('/owner/properties/:id', ah(async (req, res) => {
  const p = await ownProperty(Number(req.params.id), req.user!);
  await deleteProperty(p.id);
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
  // Fotos nuevas en un anuncio ya aprobado: el equipo las revisa antes de volver a mostrarlo (pueden llevar otros datos de contacto)
  if (req.user!.role !== 'admin' && LIVE.includes(p.status)) await exec("UPDATE properties SET status='pending', reject_reason=NULL WHERE id=?", [p.id]);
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
      AND ${matchSql('p.lat', 'p.lng')}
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
  res.json(rows.map((r: any) => ({ ...r, message: cleanRich(r.message), reply: r.reply ? cleanRich(r.reply) : null })));
}));

ownerRouter.get('/owner/inquiries/open', ah(async (req, res) => {
  const [r] = await q('SELECT COUNT(*) AS n FROM inquiry_items ii JOIN properties p ON p.id=ii.property_id WHERE p.owner_id=? AND ii.reply IS NULL', [req.user!.id]);
  res.json({ n: Number(r.n) });
}));

ownerRouter.post('/owner/inquiries/:id/reply', ah(async (req, res) => {
  const reply = cleanRich(z.object({ reply: z.string().max(10000) }).parse(req.body).reply);
  const len = richToText(reply).length;
  if (len < 2) throw new HttpError(400, 'Escribe tu respuesta.');
  if (len > 1500) throw new HttpError(400, 'Tu respuesta es muy larga (máximo 1500 caracteres).');
  const r = await exec(`UPDATE inquiry_items ii JOIN properties p ON p.id=ii.property_id
    SET ii.reply=?, ii.replied_at=NOW(), ii.seen_by_student=0 WHERE ii.id=? AND p.owner_id=?`, [reply, Number(req.params.id), req.user!.id]);
  if (!r.affectedRows) throw new HttpError(404, 'Consulta no encontrada.');
  res.json({ ok: true });
}));
