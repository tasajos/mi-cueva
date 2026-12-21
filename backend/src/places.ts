/**
 * Lugares cercanos a un inmueble (hospitales, supermercados y universidades) desde OpenStreetMap (Overpass y, si está saturado, Nominatim).
 * Se consulta desde el servidor para cachear (Overpass limita las consultas) y no depender del navegador del visitante.
 */
export type PlaceKind = 'health' | 'market' | 'uni';
export interface NearPlace { kind: PlaceKind; name: string; lat: number; lng: number; distance_m: number }

const ENDPOINTS = ['https://overpass-api.de/api/interpreter'];
const UA = { 'User-Agent': 'Micueva/1.0 (micueva.chakuy.online)' };
const TTL = 7 * 24 * 60 * 60 * 1000; // estos lugares cambian poco
const FAIL_TTL = 5 * 60 * 1000;
const MAX_KEYS = 5000;
const PER_KIND = 8;
const cache = new Map<string, { at: number; ttl: number; data: NearPlace[] }>();
const inflight = new Map<string, Promise<NearPlace[]>>();

const toRad = (d: number) => d * Math.PI / 180;
function meters(a: number, b: number, c: number, d: number) {
  const x = toRad(d - b) * Math.cos(toRad((a + c) / 2)), y = toRad(c - a);
  return Math.round(Math.sqrt(x * x + y * y) * 6371000);
}

function kindOf(t: Record<string, string>): PlaceKind | null {
  if (t.amenity === 'hospital') return 'health';
  if (t.shop === 'supermarket') return 'market';
  if (t.amenity === 'university') return 'uni';
  return null;
}

async function overpass(query: string) {
  let last: unknown;
  for (const url of ENDPOINTS) {
    try {
      const r = await fetch(url, {
        method: 'POST', body: 'data=' + encodeURIComponent(query),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...UA },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) throw new Error('Overpass ' + r.status);
      return (await r.json()) as { elements: { lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }[] };
    } catch (e) { last = e; }
  }
  throw last;
}

type Raw = { kind: PlaceKind | null; name: string; lat?: number; lng?: number };

async function viaOverpass(lat: number, lng: number, r: number): Promise<Raw[]> {
  const a = `(around:${r},${lat},${lng})`;
  const query = `[out:json][timeout:15];(nwr["amenity"="hospital"]${a};nwr["shop"="supermarket"]${a};nwr["amenity"="university"]${a};);out center tags;`;
  const res = await overpass(query);
  return (res.elements || []).map(el => {
    const t = el.tags || {};
    return { kind: kindOf(t), name: (t['name:es'] || t.name || t.brand || '').trim(), lat: el.lat ?? el.center?.lat, lng: el.lon ?? el.center?.lon };
  });
}

// Respaldo cuando Overpass está saturado: Nominatim con filtro de categoría dentro de un recuadro.
// Su política pide como máximo 1 consulta por segundo: se ponen en fila.
let nomQueue: Promise<unknown> = Promise.resolve();
const nomSlot = <T>(fn: () => Promise<T>): Promise<T> => {
  const p = nomQueue.then(fn, fn);
  nomQueue = p.then(() => new Promise(r => setTimeout(r, 1100)), () => new Promise(r => setTimeout(r, 1100)));
  return p;
};
const NOM: [PlaceKind, string][] = [['health', '[amenity=hospital]'], ['market', '[shop=supermarket]'], ['uni', '[amenity=university]']];

async function viaNominatim(lat: number, lng: number, r: number): Promise<Raw[]> {
  const dLat = r / 111320, dLng = r / (111320 * Math.cos(toRad(lat)));
  const vb = `${lng - dLng},${lat + dLat},${lng + dLng},${lat - dLat}`;
  const out: Raw[] = [];
  for (const [kind, q] of NOM) {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=40&bounded=1&accept-language=es&viewbox=${vb}&q=${encodeURIComponent(q)}`;
    const rows = await nomSlot(async () => {
      const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error('Nominatim ' + res.status);
      return (await res.json()) as { name?: string; lat: string; lon: string }[];
    });
    for (const x of rows) out.push({ kind, name: (x.name || '').trim(), lat: Number(x.lat), lng: Number(x.lon) });
  }
  return out;
}

async function fetchNear(lat: number, lng: number, r: number): Promise<NearPlace[]> {
  const raw = await viaOverpass(lat, lng, r).catch(() => viaNominatim(lat, lng, r));
  const all: NearPlace[] = [];
  for (const { kind, name, lat: plat, lng: plng } of raw) {
    if (!kind || plat == null || plng == null || !name) continue;
    const distance_m = meters(lat, lng, plat, plng);
    if (distance_m <= r) all.push({ kind, name, lat: plat, lng: plng, distance_m });
  }
  all.sort((x, y) => x.distance_m - y.distance_m);
  const seen = new Set<string>(); // la misma universidad suele venir como varios edificios: queda el más cercano
  const count: Record<string, number> = {};
  return all.filter(p => { const k = p.kind + '|' + p.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .filter(p => (count[p.kind] = (count[p.kind] || 0) + 1) <= PER_KIND);
}

export async function placesNear(lat: number, lng: number, r: number): Promise<NearPlace[]> {
  // Redondeo a ~100 m: la ubicación pública ya es aproximada y así se comparte el caché
  const rl = Math.round(lat * 1000) / 1000, rg = Math.round(lng * 1000) / 1000;
  const key = `${rl},${rg},${r}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.data;
  let p = inflight.get(key);
  if (!p) {
    p = fetchNear(rl, rg, r)
      .then(data => { store(key, data, TTL); return data; })
      .catch(() => { store(key, [], FAIL_TTL); return hit?.data || []; })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

function store(key: string, data: NearPlace[], ttl: number) {
  if (cache.size >= MAX_KEYS) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), ttl, data });
}
