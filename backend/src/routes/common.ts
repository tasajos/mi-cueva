import { q, exec } from '../db';
import { roundDist } from '../util';
import { linesNear } from '../transit';

// Distancia a un punto (?, ?, ?) = (lat, lat, lng). En rutas públicas siempre con la ubicación pública:
// con la exacta se podría trilaterar el inmueble variando el punto de referencia.
export const DIST_SQL = `ROUND(6371000*2*ASIN(SQRT(POW(SIN(RADIANS(p.public_lat-?)/2),2)+COS(RADIANS(?))*COS(RADIANS(p.public_lat))*POW(SIN(RADIANS(p.public_lng-?)/2),2))))`;

/** Alquiler + gastos informados (los no informados cuentan 0). */
export const TOTAL_SQL = 'p.price_month+COALESCE(p.cost_electricity,0)+COALESCE(p.cost_water,0)+COALESCE(p.cost_internet,0)+COALESCE(p.cost_fees,0)';
const COSTS = ['cost_electricity', 'cost_water', 'cost_internet', 'cost_fees'] as const;

export function publicProperty(p: any) {
  // address, lat/lng y whatsapp son privados: la zona pública es public_zone y el contacto pasa por /contact
  const { lat, lng, whatsapp, owner_email, owner_status, address, ...rest } = p;
  return {
    ...rest,
    pets_allowed: !!p.pets_allowed, furnished: !!p.furnished, private_bathroom: !!p.private_bathroom,
    ...(p.distance_m != null ? { distance_m: roundDist(Number(p.distance_m)) } : {}),
    total_month: COSTS.reduce((a, k) => a + Number(p[k] || 0), Number(p.price_month)),
  };
}

/** Agrega fotos, amenidades y transporte a una lista de inmuebles. */
export async function enrich(rows: any[]) {
  if (!rows.length) return rows;
  const ids = rows.map(r => r.id);
  const photos = await q('SELECT id, property_id, url, sort_order FROM property_photos WHERE property_id IN (?) ORDER BY sort_order, id', [ids]);
  const ams = await q('SELECT pa.property_id, a.id, a.name, a.icon FROM property_amenities pa JOIN amenities a ON a.id=pa.amenity_id WHERE pa.property_id IN (?)', [ids]);
  const tr = await q('SELECT id, property_id, kind, name, distance_m FROM property_transport WHERE property_id IN (?)', [ids]);
  for (const r of rows) {
    r.photos = photos.filter((x: any) => x.property_id === r.id).map((x: any) => ({ id: x.id, url: x.url }));
    r.amenities = ams.filter((x: any) => x.property_id === r.id).map((x: any) => ({ id: x.id, name: x.name, icon: x.icon }));
    r.transport = tr.filter((x: any) => x.property_id === r.id).map((x: any) => ({ id: x.id, kind: x.kind, name: x.name, distance_m: x.distance_m }));
  }
  return rows;
}

// ----- Transporte cercano guardado en properties.transit_lines (permite filtrar en SQL antes del LIMIT) -----
export const TRANSIT_R = 350;
export const transitLinesAt = (lat: number, lng: number) => linesNear(lat, lng, TRANSIT_R).length;

/** Recalcula transit_lines desde la ubicación pública. onlyMissing: solo los que aún no lo tienen. */
export async function refreshTransitLines(onlyMissing = false) {
  const rows = await q(`SELECT id, public_lat, public_lng, transit_lines FROM properties${onlyMissing ? ' WHERE transit_lines IS NULL' : ''}`);
  let n = 0;
  for (const r of rows) {
    const t = transitLinesAt(Number(r.public_lat), Number(r.public_lng));
    if (t !== r.transit_lines) { await exec('UPDATE properties SET transit_lines=?, updated_at=updated_at WHERE id=?', [t, r.id]); n++; }
  }
  return n;
}

/**
 * Condiciones para cruzar una solicitud (alias r, con la universidad un) con un inmueble (alias p).
 * lat/lng: columnas de ubicación a usar. Lo que ve el estudiante debe usar la pública.
 */
export const matchSql = (lat: string, lng: string) => `(r.max_price IS NULL OR p.price_month<=r.max_price)
      AND (r.type IS NULL OR r.type=p.type)
      AND (r.needs_garage=0 OR p.garage<>'none')
      AND (r.has_pets=0 OR p.pets_allowed=1)
      AND (r.needs_internet=0 OR p.internet<>'none')
      AND (r.water_pref='any' OR r.water_pref=p.water)
      AND (r.needs_transport=0 OR p.transit_lines>0 OR EXISTS (SELECT 1 FROM property_transport t WHERE t.property_id=p.id))
      AND (r.move_by IS NULL OR p.available_from IS NULL OR p.available_from<=r.move_by)
      AND (r.max_months IS NULL OR p.min_months<=r.max_months)
      AND (un.id IS NULL OR 6371000*2*ASIN(SQRT(POW(SIN(RADIANS(${lat}-un.lat)/2),2)+COS(RADIANS(un.lat))*COS(RADIANS(${lat}))*POW(SIN(RADIANS(${lng}-un.lng)/2),2))) <= r.radius_m)`;

// ----- Denuncias -----
export const REPORT_REASONS = ['fake', 'price', 'rented', 'abuse', 'other'] as const;
export const REPORT_LABEL: Record<string, string> = {
  fake: 'Anuncio falso o engañoso', price: 'El precio es distinto', rented: 'Ya está alquilado', abuse: 'Trato indebido', other: 'Otro motivo',
};
