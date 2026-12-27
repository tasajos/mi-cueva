import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import { driveActivo, subirADrive } from '../drive';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { q, exec, pool } from '../db';
import { ah, HttpError, fuzz, waSchema, RateLimiter } from '../util';
import { requireRole } from '../auth';
import { cleanRich, richToText } from '../richtext';
import { config } from '../config';
import { enrich, matchSql, transitLinesAt } from './common';
import { deleteProperty, removeFile } from '../photos';
import { NOW_BO, cancelUpcoming } from '../visits';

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
  whatsapp: waSchema,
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
  const rows = await q(`SELECT p.*, (SELECT COUNT(*) FROM contact_clicks c WHERE c.property_id=p.id) AS clicks,
    (SELECT COUNT(*) FROM visits v WHERE v.property_id=p.id AND v.status='booked' AND v.starts_at > ${NOW_BO}) AS upcoming_visits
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
      [req.user!.id, d.title, d.description ?? null, d.type, d.price_month, d.deposit ?? null, d.address, d.public_zone, d.city, d.lat, d.lng, pub.lat, pub.lng, d.whatsapp,
       d.garage, d.pets_allowed, d.internet, d.water, d.furnished, d.private_bathroom, d.gender_policy, d.min_months, d.rules ?? null,
       d.available_from, d.cost_electricity, d.cost_water, d.cost_internet, d.cost_fees, transitLinesAt(pub.lat, pub.lng)]);
    await saveRelations(conn, r.insertId, d);
    await conn.commit();
    res.status(201).json({ id: r.insertId, status: 'pending' });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

const BLOCKED_MSG = 'El equipo de Micueva bloqueó este anuncio. Escríbenos si crees que es un error.';
const LIVE = ['published', 'paused', 'rented'];
const CHANGED_MSG = 'El estado del anuncio cambió mientras tanto (por ejemplo, lo revisó el equipo de Micueva). Recarga la página y vuelve a intentarlo.';
const same = (a: any, b: any) => String(a ?? '').trim() === String(b ?? '').trim();
const num = (v: any) => v == null ? null : Number(v);
const COST_KEYS = ['cost_electricity', 'cost_water', 'cost_internet', 'cost_fees'] as const;
/** Transporte declarado, normalizado para comparar lo guardado con lo enviado sin importar el orden (0 m = sin dato). */
const transportKey = (ts: { kind: string; name: string; distance_m?: number | null }[]) =>
  ts.map(t => JSON.stringify([t.kind, String(t.name).trim(), Number(t.distance_m) || null])).sort().join('|');

ownerRouter.put('/owner/properties/:id', ah(async (req, res) => {
  const d = propSchema.parse(req.body);
  const user = req.user!;
  const isAdmin = user.role === 'admin';
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // FOR UPDATE: una moderación o un cambio de estado simultáneo espera a que termine esta edición, y la edición
    // decide sobre el estado actual (no sobre uno leído antes, que un bloqueo del equipo podría haber cambiado)
    const [[p]]: any = await conn.query('SELECT * FROM properties WHERE id=? FOR UPDATE', [Number(req.params.id)]);
    if (!p || (p.owner_id !== user.id && !isAdmin)) throw new HttpError(404, 'No encontramos este inmueble.');
    const [oldTransport]: any = await conn.query('SELECT kind, name, distance_m FROM property_transport WHERE property_id=?', [p.id]);
    const moved = Number(p.lat).toFixed(6) !== d.lat.toFixed(6) || Number(p.lng).toFixed(6) !== d.lng.toFixed(6);
    const pub = moved ? fuzz(d.lat, d.lng) : { lat: Number(p.public_lat), lng: Number(p.public_lng) };
    // Los cambios que un estafador usaría (contacto, textos públicos, ubicación, precio, garantía y gastos) vuelven a revisión,
    // salvo que edite el admin. Un anuncio bloqueado por el equipo sigue bloqueado aunque se edite.
    // Mantener igual que sensitiveChanged en frontend/src/pages/Owner.tsx.
    const sensitive = moved || Number(p.price_month) !== d.price_month || Number(p.deposit || 0) !== Number(d.deposit || 0)
      || COST_KEYS.some(k => num(p[k]) !== d[k])
      || !same(p.title, d.title) || !same(p.description, d.description) || !same(p.address, d.address) || !same(p.public_zone, d.public_zone)
      || !same(p.city, d.city) || !same(p.whatsapp, d.whatsapp) || !same(p.rules, d.rules)
      || transportKey(oldTransport) !== transportKey(d.transport);
    const needsReview = !isAdmin && p.status !== 'blocked' && (p.status === 'rejected' || (sensitive && LIVE.includes(p.status)));
    const status = needsReview ? 'pending' : p.status;
    // updated_at=NOW() aunque solo cambien comodidades o transporte: así una aprobación de la versión anterior no se aplica
    const [r]: any = await conn.query(`UPDATE properties SET title=?,description=?,type=?,price_month=?,deposit=?,address=?,public_zone=?,city=?,lat=?,lng=?,public_lat=?,public_lng=?,whatsapp=?,
      garage=?,pets_allowed=?,internet=?,water=?,furnished=?,private_bathroom=?,gender_policy=?,min_months=?,rules=?,available_from=?,
      cost_electricity=?,cost_water=?,cost_internet=?,cost_fees=?,transit_lines=?,last_confirmed_at=IF(?,NOW(),last_confirmed_at),
      status=?,reject_reason=IF(?='pending',NULL,reject_reason),updated_at=NOW() WHERE id=? AND status=?`,
      [d.title, d.description ?? null, d.type, d.price_month, d.deposit ?? null, d.address, d.public_zone, d.city, d.lat, d.lng, pub.lat, pub.lng, d.whatsapp,
       d.garage, d.pets_allowed, d.internet, d.water, d.furnished, d.private_bathroom, d.gender_policy, d.min_months, d.rules ?? null, d.available_from,
       d.cost_electricity, d.cost_water, d.cost_internet, d.cost_fees, transitLinesAt(pub.lat, pub.lng), !isAdmin, status, status, p.id, p.status]);
    if (!r.affectedRows) throw new HttpError(409, CHANGED_MSG);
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
  // Volver a publicar cuenta como confirmar que sigue disponible.
  // AND status=?: si el equipo lo bloqueó (o pasó a revisión) después de leerlo, no se revierte
  const r = await exec('UPDATE properties SET status=?, last_confirmed_at=IF(?,NOW(),last_confirmed_at) WHERE id=? AND status=?', [status, status === 'published', p.id, p.status]);
  if (!r.affectedRows) throw new HttpError(409, CHANGED_MSG);
  // Pausar conserva las visitas agendadas (suele ser momentáneo); alquilarlo las cancela y avisa a los estudiantes
  if (status === 'rented') await cancelUpcoming('property_id', p.id, 'owner', 'El lugar ya se alquiló.');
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
  await deleteProperty(p.id, p.owner_id === req.user!.id ? 'owner' : 'team');
  res.json({ ok: true });
}));

// ----- Fotos -----
// Se guardan en Google Drive (si está configurado) o en la carpeta uploads del servidor.
fs.mkdirSync(config.uploadsDir, { recursive: true });
const EXT: Record<string, string> = { 'image/png': '.png', 'image/webp': '.webp', 'image/jpeg': '.jpg' };
const MAX_PHOTOS = 10;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: MAX_PHOTOS },
  fileFilter: (_req, f, cb) => cb(null, f.mimetype in EXT),
});

/** Tipo real según los primeros bytes: no se confía en el mimetype que declara el navegador. */
function sniff(b: Buffer): string | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

async function guardarFoto(buffer: Buffer, type: string, propId: number): Promise<string> {
  const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${EXT[type]}`;
  if (driveActivo()) return `/api/media/${await subirADrive(buffer, `inmueble-${propId}-${name}`, type)}`;
  await fs.promises.writeFile(path.join(config.uploadsDir, name), buffer);
  return `${config.uploadsUrl}/${name}`;
}

// Multer guarda los archivos en memoria (hasta 10 × 5 MB por carga). Por cuenta: una carga a la vez y 30 por hora.
const uploadsByUser = new RateLimiter(30, 60 * 60 * 1000);
const uploading = new Set<number>();

/** Antes de leer los archivos: frecuencia, dueño y cupo. Multer solo acepta los que aún caben en el inmueble. */
const photoGate = ah(async (req, res, next) => {
  const uid = req.user!.id;
  if (uploading.has(uid)) throw new HttpError(429, 'Ya estás subiendo fotos. Espera a que termine esa carga.');
  if (!uploadsByUser.hit(String(uid))) throw new HttpError(429, 'Subiste muchas fotos seguidas. Intenta de nuevo en una hora.');
  uploading.add(uid);
  res.once('close', () => uploading.delete(uid));
  const p = await ownProperty(Number(req.params.id), req.user!);
  const [{ n }] = await q('SELECT COUNT(*) AS n FROM property_photos WHERE property_id=?', [p.id]);
  const room = MAX_PHOTOS - Number(n);
  if (room <= 0) throw new HttpError(400, 'Este inmueble ya tiene 10 fotos. Quita alguna para subir otra.');
  upload.array('photos', room)(req, res, next);
});

ownerRouter.post('/owner/properties/:id/photos', photoGate, ah(async (req, res) => {
  const files = (req.files as Express.Multer.File[]) || [];
  if (!files.length) throw new HttpError(400, 'Sube fotos en formato JPG, PNG o WEBP.');
  const types = files.map(f => sniff(f.buffer));
  if (types.some(t => !t)) throw new HttpError(400, 'Alguno de los archivos no es una foto JPG, PNG o WEBP válida.');
  const id = Number(req.params.id);
  const urls: string[] = [];
  try { for (let i = 0; i < files.length; i++) urls.push(await guardarFoto(files[i].buffer, types[i]!, id)); }
  catch (e: any) { urls.forEach(removeFile); console.error('Error al guardar fotos:', e?.message); throw new HttpError(502, 'No se pudieron guardar las fotos. Intenta de nuevo.'); }
  // Registro y cambio de estado juntos. Si algo falla antes del commit, se borran los archivos ya subidos.
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Se vuelve a validar con el inmueble bloqueado: dos cargas simultáneas no superan el cupo y se usa el estado actual
    const [[p]]: any = await conn.query('SELECT id, owner_id, status FROM properties WHERE id=? FOR UPDATE', [id]);
    if (!p || (p.owner_id !== req.user!.id && req.user!.role !== 'admin')) throw new HttpError(404, 'No encontramos este inmueble.');
    const [[{ n }]]: any = await conn.query('SELECT COUNT(*) AS n FROM property_photos WHERE property_id=?', [id]);
    if (Number(n) + urls.length > MAX_PHOTOS) throw new HttpError(400, 'Máximo 10 fotos por inmueble.');
    await conn.query('INSERT INTO property_photos (property_id, url, sort_order) VALUES ?', [urls.map((u, i) => [id, u, Number(n) + i])]);
    // Fotos nuevas en un anuncio ya aprobado: el equipo las revisa antes de volver a mostrarlo (pueden llevar otros datos de contacto).
    // updated_at cambia siempre: si el equipo estaba revisando la versión sin estas fotos, su aprobación no se aplica.
    const review = req.user!.role !== 'admin' && LIVE.includes(p.status);
    await conn.query(`UPDATE properties SET updated_at=NOW()${review ? ", status='pending', reject_reason=NULL" : ''} WHERE id=?`, [id]);
    await conn.commit();
  } catch (e) { await conn.rollback(); urls.forEach(removeFile); throw e; } finally { conn.release(); }
  res.status(201).json(await q('SELECT id, url FROM property_photos WHERE property_id=? ORDER BY sort_order, id', [id]));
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
