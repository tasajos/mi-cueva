import { q } from '../db';

export const DIST_SQL = `ROUND(6371000*2*ASIN(SQRT(POW(SIN(RADIANS(p.lat-?)/2),2)+COS(RADIANS(?))*COS(RADIANS(p.lat))*POW(SIN(RADIANS(p.lng-?)/2),2))))`;

export function publicProperty(p: any) {
  const { lat, lng, whatsapp, owner_email, ...rest } = p;
  return {
    ...rest,
    pets_allowed: !!p.pets_allowed, furnished: !!p.furnished, private_bathroom: !!p.private_bathroom,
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
