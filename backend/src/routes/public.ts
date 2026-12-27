import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { q, exec } from '../db';
import { ah, HttpError, RateLimiter } from '../util';
import { config } from '../config';
import { DIST_SQL, REPORT_REASONS, TOTAL_SQL, enrich, publicProperty } from './common';
import { driveActivo, fotoDrive } from '../drive';
import { linesNear, lineShapes, plan, transitStats } from '../transit';
import { placesNear } from '../places';

export const publicRouter = Router();

// VERSION lo crea scripts/release.sh; en desarrollo no existe. El despliegue lo usa para confirmar qué versión está en línea
const versionFile = path.join(__dirname, '..', 'VERSION');
const version = fs.existsSync(versionFile) ? fs.readFileSync(versionFile, 'utf8').trim() : null;

publicRouter.get('/health', ah(async (_req, res) => {
  await q('SELECT 1');
  res.json({ ok: true, version });
}));

// Fotos guardadas en Google Drive: solo se sirven las que están registradas en la base
publicRouter.get('/media/:id', ah(async (req, res) => {
  const id = String(req.params.id);
  if (!/^[\w-]{10,100}$/.test(id)) throw new HttpError(404, 'Foto no encontrada.');
  if (!driveActivo()) {
    if (config.mediaFallback) return res.redirect(`${config.mediaFallback}/api/media/${id}`);
    throw new HttpError(404, 'Foto no encontrada.');
  }
  const [ph] = await q('SELECT id FROM property_photos WHERE url=? LIMIT 1', [`/api/media/${id}`]);
  if (!ph) throw new HttpError(404, 'Foto no encontrada.');
  const f = await fotoDrive(id);
  res.setHeader('Content-Type', f.type);
  res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
  res.end(f.data);
}));

publicRouter.get('/config', (_req, res) => {
  res.json({ teamWhatsapp: config.teamWhatsapp || null });
});

publicRouter.get('/universities', ah(async (_req, res) => {
  res.json(await q('SELECT id, name, city, lat, lng FROM universities ORDER BY city, name'));
}));

publicRouter.get('/amenities', ah(async (_req, res) => {
  res.json(await q('SELECT id, name, icon FROM amenities ORDER BY name'));
}));

const searchSchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radius: z.coerce.number().min(100).max(50000).default(1500),
  pets: z.enum(['1']).optional(),
  garage: z.enum(['1']).optional(),
  internet: z.enum(['own', 'shared', 'any']).optional(),
  water: z.enum(['own', 'shared', 'included']).optional(),
  transport: z.enum(['1']).optional(),
  furnished: z.enum(['1']).optional(),
  bathroom: z.enum(['1']).optional(),
  gender: z.enum(['women', 'men']).optional(),
  maxPrice: z.coerce.number().positive().optional(),
  // Costo mensual total (alquiler + gastos informados) y costo de entrada (primer mes + garantía)
  maxTotal: z.coerce.number().positive().optional(),
  maxEntry: z.coerce.number().positive().optional(),
  // Solo anuncios con todos los gastos informados (o incluidos)
  allCosts: z.enum(['1']).optional(),
  // Me mudo antes de esta fecha / contrato de hasta N meses
  moveBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'fecha inválida').optional(),
  maxMonths: z.coerce.number().int().min(1).max(60).optional(),
  type: z.enum(['room', 'shared_room', 'studio', 'apartment']).optional(),
  sort: z.enum(['dist', 'price', 'total']).default('dist'),
});

const SORT: Record<string, string> = { dist: 'x.distance_m', price: 'x.price_month, x.distance_m', total: 'x.total_month, x.distance_m' };

// Solo anuncios publicados de propietarios activos (un propietario suspendido deja de recibir contactos)
const VISIBLE = "p.status='published' AND EXISTS (SELECT 1 FROM users o WHERE o.id=p.owner_id AND o.status='active')";

publicRouter.get('/properties', ah(async (req, res) => {
  const f = searchSchema.parse(req.query);
  const dLat = f.radius / 111320;
  const dLng = f.radius / (111320 * Math.cos((f.lat * Math.PI) / 180));
  // Todo con la ubicación pública (centro, radio y distancia): la exacta no debe poder deducirse
  const where: string[] = [VISIBLE, 'p.public_lat BETWEEN ? AND ?', 'p.public_lng BETWEEN ? AND ?'];
  const params: any[] = [f.lat, f.lat, f.lng, f.lat - dLat, f.lat + dLat, f.lng - dLng, f.lng + dLng];
  if (f.pets) where.push('p.pets_allowed=1');
  if (f.garage) where.push("p.garage<>'none'");
  if (f.internet === 'any') where.push("p.internet<>'none'");
  else if (f.internet) { where.push('p.internet=?'); params.push(f.internet); }
  if (f.water) { where.push('p.water=?'); params.push(f.water); }
  if (f.furnished) where.push('p.furnished=1');
  if (f.bathroom) where.push('p.private_bathroom=1');
  if (f.gender) { where.push("p.gender_policy IN ('any',?)"); params.push(f.gender); }
  if (f.maxPrice) { where.push('p.price_month<=?'); params.push(f.maxPrice); }
  if (f.maxTotal) { where.push(`${TOTAL_SQL}<=?`); params.push(f.maxTotal); }
  if (f.maxEntry) { where.push('p.price_month+COALESCE(p.deposit,0)<=?'); params.push(f.maxEntry); }
  // Igual que costSummary().missing en el frontend: el agua incluida y la falta de internet no cuentan como faltantes
  if (f.allCosts) where.push("p.cost_electricity IS NOT NULL AND (p.cost_water IS NOT NULL OR p.water='included') AND (p.cost_internet IS NOT NULL OR p.internet='none') AND p.cost_fees IS NOT NULL");
  if (f.moveBy) { where.push('(p.available_from IS NULL OR p.available_from<=?)'); params.push(f.moveBy); }
  if (f.maxMonths) { where.push('p.min_months<=?'); params.push(f.maxMonths); }
  if (f.type) { where.push('p.type=?'); params.push(f.type); }
  // Transporte: líneas reales de trufi/micro a menos de 350 m (guardado en transit_lines) o lo que declaró el propietario.
  // Se filtra en SQL para que el LIMIT no deje fuera inmuebles con transporte que están más lejos.
  if (f.transport) where.push('(p.transit_lines>0 OR EXISTS (SELECT 1 FROM property_transport t WHERE t.property_id=p.id))');
  const rows = await q(
    `SELECT * FROM (SELECT p.*, ${DIST_SQL} AS distance_m, ${TOTAL_SQL} AS total_month FROM properties p WHERE ${where.join(' AND ')}) x
     WHERE x.distance_m <= ? ORDER BY ${SORT[f.sort]} LIMIT 100`, [...params, f.radius]);
  res.json((await enrich(rows)).map((r: any) => ({ ...publicProperty(r), transit_lines: Number(r.transit_lines || 0) })));
}));

// ---- Trayecto al campus en trufi/micro (comparador) ----
// kind: 'walk' = tan cerca que conviene caminar · 'transit' = mejor opción del planificador · 'none' = sin ruta conocida
export interface Commute { kind: 'walk' | 'transit' | 'none'; minutes: number | null; legs: { kind: string; ref: string; name: string }[]; walk_m: number; fare: number | null }
const commuteCache = new Map<string, Commute>();
const COMMUTE_CACHE_MAX = 3000;
/** Desde la ubicación pública (nunca la exacta). La clave incluye las coordenadas: si el inmueble o la universidad se mueven, se recalcula. */
function commute(lat: number, lng: number, dlat: number, dlng: number): Commute {
  const k = `${lat},${lng}>${dlat},${dlng}`;
  const hit = commuteCache.get(k);
  if (hit) return hit;
  const straight = Math.hypot((lat - dlat) * 111320, (lng - dlng) * 111320 * Math.cos((lat * Math.PI) / 180));
  const walkMin = (m: number) => Math.max(1, Math.round((m * 1.3) / 75)); // las calles no son en línea recta
  let c: Commute;
  const best = straight < 300 ? undefined : plan([lat, lng], [dlat, dlng])[0];
  if (straight < 300 || (best && walkMin(straight) <= best.minutes)) c = { kind: 'walk', minutes: walkMin(straight), legs: [], walk_m: Math.round(straight * 1.3), fare: 0 };
  else if (best) c = { kind: 'transit', minutes: best.minutes, legs: best.legs.map(l => ({ kind: l.kind, ref: l.ref, name: l.name })), walk_m: best.walk_start_m + best.walk_end_m + best.walk_transfer_m, fare: best.fare };
  else c = { kind: 'none', minutes: null, legs: [], walk_m: Math.round(straight), fare: null };
  if (commuteCache.size >= COMMUTE_CACHE_MAX) commuteCache.delete(commuteCache.keys().next().value!);
  commuteCache.set(k, c);
  return c;
}

// Comparador: hasta 4 inmuebles publicados, con la distancia al punto elegido. No suma vistas.
// Con uni (id de universidad) agrega el trayecto en trufi/micro desde la ubicación pública hasta ella.
publicRouter.get('/properties/compare', ah(async (req, res) => {
  const f = z.object({
    ids: z.string().regex(/^\d+(,\d+){0,3}$/, 'hasta 4 inmuebles'),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    uni: z.coerce.number().int().positive().optional(),
  }).parse(req.query);
  const ids = [...new Set(f.ids.split(',').map(Number))];
  const hasPt = f.lat != null && f.lng != null;
  const rows = await q(`SELECT p.*, u.full_name AS owner_name${hasPt ? `, ${DIST_SQL} AS distance_m` : ''}
    FROM properties p JOIN users u ON u.id=p.owner_id WHERE p.id IN (?) AND ${VISIBLE}`, hasPt ? [f.lat, f.lat, f.lng, ids] : [ids]);
  const [uni] = f.uni ? await q('SELECT lat, lng FROM universities WHERE id=?', [f.uni]) : [];
  const full = (await enrich(rows)).map((r: any) => ({
    ...publicProperty(r), transit_lines: Number(r.transit_lines || 0),
    ...(uni ? { commute: commute(Number(r.public_lat), Number(r.public_lng), Number(uni.lat), Number(uni.lng)) } : {}),
  }));
  res.json(ids.map(id => full.find((p: any) => p.id === id)).filter(Boolean));
}));

publicRouter.get('/properties/:id', ah(async (req, res) => {
  const id = Number(req.params.id);
  const [p] = await q('SELECT p.*, u.full_name AS owner_name, u.status AS owner_status FROM properties p JOIN users u ON u.id=p.owner_id WHERE p.id=?', [id]);
  const u = req.user;
  const visible = p && p.status === 'published' && p.owner_status === 'active';
  const canSee = p && (visible || (u && (u.role === 'admin' || u.id === p.owner_id)));
  if (!canSee) throw new HttpError(404, 'No encontramos este inmueble.');
  // updated_at=updated_at: una vista no es una edición (la moderación usa updated_at para detectar cambios del propietario)
  if (visible && (!u || u.id !== p.owner_id)) await exec('UPDATE properties SET views=views+1, updated_at=updated_at WHERE id=?', [id]);
  const lat = Number(req.query.lat), lng = Number(req.query.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    const [d] = await q(`SELECT ${DIST_SQL} AS d FROM properties p WHERE p.id=?`, [lat, lat, lng, id]);
    p.distance_m = d?.d ?? null;
  }
  let isFavorite = false;
  if (u?.role === 'student') isFavorite = (await q('SELECT 1 FROM favorites WHERE user_id=? AND property_id=?', [u.id, id])).length > 0;
  const [full] = await enrich([p]);
  res.json({ ...publicProperty(full), isFavorite, transit_near: linesNear(Number(p.public_lat), Number(p.public_lng), 400).slice(0, 30) });
}));

publicRouter.post('/properties/:id/contact', ah(async (req, res) => {
  const id = Number(req.params.id);
  const [p] = await q(`SELECT p.id, p.title, p.public_zone, p.city, p.price_month, p.whatsapp FROM properties p WHERE p.id=? AND ${VISIBLE}`, [id]);
  if (!p) throw new HttpError(404, 'No encontramos este inmueble.');
  await exec('INSERT INTO contact_clicks (property_id, user_id) VALUES (?,?)', [id, req.user?.id ?? null]);
  // El estudiante ve este texto antes de enviarlo: lleva la zona pública, no la dirección exacta
  const zona = [p.public_zone, p.city].filter(Boolean).join(', ');
  const msg = `Hola, vi tu inmueble "${p.title}" en Micueva (${zona}, Bs ${Number(p.price_month)} al mes). ¿Sigue disponible?`;
  res.json({ url: `https://wa.me/${p.whatsapp}?text=${encodeURIComponent(msg)}` });
}));

// ---- Denuncias de anuncios (con o sin cuenta) ----
const reportsByIp = new RateLimiter(5, 60 * 60 * 1000);

publicRouter.post('/properties/:id/report', ah(async (req, res) => {
  const d = z.object({ reason: z.enum(REPORT_REASONS), comment: z.string().trim().max(500).optional().nullable() }).parse(req.body);
  if (!reportsByIp.hit(req.ip || '')) throw new HttpError(429, 'Enviaste varias denuncias seguidas. Intenta más tarde.');
  const id = Number(req.params.id);
  const [p] = await q(`SELECT p.id, p.owner_id FROM properties p WHERE p.id=? AND ${VISIBLE}`, [id]);
  if (!p) throw new HttpError(404, 'No encontramos este inmueble.');
  if (req.user?.id === p.owner_id) throw new HttpError(400, 'No puedes denunciar tu propio anuncio.');
  // Una denuncia abierta por persona (cuenta o conexión) e inmueble; no se guarda la IP
  const who = req.user ? `u:${req.user.id}` : `ip:${req.ip || ''}`;
  const key = crypto.createHmac('sha256', config.jwtSecret).update(who).digest('hex');
  const [dup] = await q("SELECT id FROM reports WHERE property_id=? AND reporter_key=? AND status='open'", [id, key]);
  if (!dup) await exec('INSERT INTO reports (property_id, user_id, reporter_key, reason, comment) VALUES (?,?,?,?,?)',
    [id, req.user?.id ?? null, key, d.reason, d.comment || null]);
  res.status(201).json({ ok: true });
}));

// ---- Transporte público (trufis y micros) ----
const pt = z.coerce.number().min(-90).max(90);
const pg = z.coerce.number().min(-180).max(180);

publicRouter.get('/transit/info', (_req, res) => { res.json(transitStats()); });

publicRouter.get('/transit/near', (req, res) => {
  const { lat, lng, r } = z.object({ lat: pt, lng: pg, r: z.coerce.number().min(50).max(1000).default(400) }).parse(req.query);
  res.json(linesNear(lat, lng, r));
});

publicRouter.get('/transit/plan', (req, res) => {
  const f = z.object({ olat: pt, olng: pg, dlat: pt, dlng: pg, walk: z.coerce.number().min(200).max(1000).default(600) }).parse(req.query);
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.json(plan([f.olat, f.olng], [f.dlat, f.dlng], f.walk));
});

publicRouter.get('/transit/lines/:id', (req, res) => {
  const shapes = lineShapes(String(req.params.id));
  if (!shapes.length) throw new HttpError(404, 'Línea no encontrada.');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.json(shapes);
});

// ---- Lugares cercanos (hospitales, supermercados, universidades) desde OpenStreetMap ----
publicRouter.get('/places/near', ah(async (req, res) => {
  const { lat, lng, r } = z.object({ lat: pt, lng: pg, r: z.coerce.number().min(300).max(3000).default(1500) }).parse(req.query);
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.json(await placesNear(lat, lng, r));
}));
