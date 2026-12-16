import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { q, exec } from '../db';
import { ah, HttpError } from '../util';
import { config } from '../config';
import { DIST_SQL, enrich, publicProperty } from './common';
import { driveActivo, fotoDrive } from '../drive';
import { linesNear, lineShapes, plan, transitStats } from '../transit';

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
  type: z.enum(['room', 'shared_room', 'studio', 'apartment']).optional(),
});

publicRouter.get('/properties', ah(async (req, res) => {
  const f = searchSchema.parse(req.query);
  const dLat = f.radius / 111320;
  const dLng = f.radius / (111320 * Math.cos((f.lat * Math.PI) / 180));
  const where: string[] = ["p.status='published'", 'p.lat BETWEEN ? AND ?', 'p.lng BETWEEN ? AND ?'];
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
  if (f.type) { where.push('p.type=?'); params.push(f.type); }
  const rows = await q(
    `SELECT * FROM (SELECT p.*, ${DIST_SQL} AS distance_m FROM properties p WHERE ${where.join(' AND ')}) x
     WHERE x.distance_m <= ? ORDER BY x.distance_m LIMIT 100`, [...params, f.radius]);
  // Transporte: líneas reales de trufi/micro a menos de 350 m (o lo que declaró el propietario)
  let out = (await enrich(rows)).map((r: any) => ({ ...publicProperty(r), transit_lines: linesNear(Number(r.lat), Number(r.lng), 350).length }));
  if (f.transport) out = out.filter((p: any) => p.transit_lines > 0 || (p.transport?.length ?? 0) > 0);
  res.json(out);
}));

publicRouter.get('/properties/:id', ah(async (req, res) => {
  const id = Number(req.params.id);
  const [p] = await q('SELECT p.*, u.full_name AS owner_name FROM properties p JOIN users u ON u.id=p.owner_id WHERE p.id=?', [id]);
  const u = req.user;
  const canSee = p && (p.status === 'published' || (u && (u.role === 'admin' || u.id === p.owner_id)));
  if (!canSee) throw new HttpError(404, 'No encontramos este inmueble.');
  if (p.status === 'published' && (!u || u.id !== p.owner_id)) await exec('UPDATE properties SET views=views+1 WHERE id=?', [id]);
  const lat = Number(req.query.lat), lng = Number(req.query.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    const [d] = await q(`SELECT ${DIST_SQL} AS d FROM properties p WHERE p.id=?`, [lat, lat, lng, id]);
    p.distance_m = d?.d ?? null;
  }
  let isFavorite = false;
  if (u?.role === 'student') isFavorite = (await q('SELECT 1 FROM favorites WHERE user_id=? AND property_id=?', [u.id, id])).length > 0;
  const [full] = await enrich([p]);
  res.json({ ...publicProperty(full), isFavorite, transit_near: linesNear(Number(p.lat), Number(p.lng), 400).slice(0, 30) });
}));

publicRouter.post('/properties/:id/contact', ah(async (req, res) => {
  const id = Number(req.params.id);
  const [p] = await q("SELECT id, title, address, price_month, whatsapp FROM properties WHERE id=? AND status='published'", [id]);
  if (!p) throw new HttpError(404, 'No encontramos este inmueble.');
  await exec('INSERT INTO contact_clicks (property_id, user_id) VALUES (?,?)', [id, req.user?.id ?? null]);
  const msg = `Hola, vi tu inmueble "${p.title}" en Micueva (${p.address}, Bs ${Number(p.price_month)} al mes). ¿Sigue disponible?`;
  res.json({ url: `https://wa.me/${p.whatsapp}?text=${encodeURIComponent(msg)}` });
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
