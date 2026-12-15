// Rutas de transporte público (trufis, minibuses, micros) de Cochabamba.
// Datos: Trufi Association · © OpenStreetMap contributors (licencia ODbL).
// Se cargan en memoria y se buscan con una grilla simple: sin servidores externos.
import data from './data/transporte-cochabamba.json';

type Pt = [number, number];
export interface Line { id: string; ref: string; name: string; kind: string; agency: string; color: string | null; fare: number | null }
interface Trip { id: string; route: string; to: string; pts: Pt[]; cum: number[] }

const K = Math.cos((-17.4 * Math.PI) / 180);
const M = 111320;
const CELL = 0.004; // ~440 m
const BUS_KMH = 18, WALK_M_MIN = 75;

const d = (a: Pt, b: Pt) => Math.hypot((a[0] - b[0]) * M, (a[1] - b[1]) * M * K);

export const lines = new Map<string, Line>((data as any).routes.map((r: Line) => [r.id, r]));
const trips: Trip[] = (data as any).trips.map((t: any) => {
  const cum = [0];
  for (let i = 1; i < t.pts.length; i++) cum.push(cum[i - 1] + d(t.pts[i - 1], t.pts[i]));
  return { ...t, cum };
});

// Grilla: celda -> lista de [índice de recorrido, índice de punto]
const grid = new Map<string, Array<[number, number]>>();
const key = (la: number, lo: number) => `${Math.floor(la / CELL)}:${Math.floor(lo / CELL)}`;
trips.forEach((t, ti) => {
  // Densifica los tramos largos para que la grilla no tenga huecos
  for (let i = 0; i < t.pts.length; i++) {
    const add = (la: number, lo: number) => {
      const k = key(la, lo); let c = grid.get(k); if (!c) grid.set(k, (c = []));
      const last = c[c.length - 1]; if (!last || last[0] !== ti || last[1] !== i) c.push([ti, i]);
    };
    add(t.pts[i][0], t.pts[i][1]);
    if (i + 1 < t.pts.length) {
      const seg = t.cum[i + 1] - t.cum[i], n = Math.floor(seg / 200);
      for (let s = 1; s <= n; s++) { const f = s / (n + 1); add(t.pts[i][0] + (t.pts[i + 1][0] - t.pts[i][0]) * f, t.pts[i][1] + (t.pts[i + 1][1] - t.pts[i][1]) * f); }
    }
  }
});

/** Para cada recorrido cercano a p: índices de puntos a menos de r metros (proyectando sobre el tramo). */
function near(p: Pt, r: number) {
  const out = new Map<number, Array<{ i: number; dist: number; at: Pt; along: number }>>();
  const span = Math.ceil(r / (CELL * M)) + 1;
  const ci = Math.floor(p[0] / CELL), cj = Math.floor(p[1] / CELL);
  const seen = new Set<string>();
  for (let a = -span; a <= span; a++) for (let b = -span; b <= span; b++) {
    for (const [ti, i] of grid.get(`${ci + a}:${cj + b}`) || []) {
      const t = trips[ti];
      for (const j of [i - 1, i]) { // tramos j -> j+1 que tocan el punto i
        if (j < 0 || j + 1 >= t.pts.length) continue;
        const sk = ti + ':' + j; if (seen.has(sk)) continue; seen.add(sk);
        const A = t.pts[j], B = t.pts[j + 1];
        const ax = A[1] * K, ay = A[0], bx = B[1] * K, by = B[0], px = p[1] * K, py = p[0];
        const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
        const f = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
        const at: Pt = [ay + dy * f, (ax + dx * f) / K];
        const dist = d(p, at);
        if (dist > r) continue;
        let arr = out.get(ti); if (!arr) out.set(ti, (arr = []));
        arr.push({ i: j, dist, at, along: t.cum[j] + (t.cum[j + 1] - t.cum[j]) * f });
      }
    }
  }
  return out;
}

function slice(t: Trip, from: { i: number; at: Pt }, to: { i: number; at: Pt }): Pt[] {
  return [from.at, ...t.pts.slice(from.i + 1, to.i + 1), to.at].map(([a, b]) => [+a.toFixed(6), +b.toFixed(6)] as Pt);
}

const lineInfo = (t: Trip) => {
  const l = lines.get(t.route)!;
  return { line_id: l.id, ref: l.ref, name: l.name, kind: l.kind, agency: l.agency, fare: l.fare, headsign: t.to };
};

/** Líneas que pasan a menos de r metros de un punto (únicas por línea). */
export function linesNear(lat: number, lng: number, r = 350) {
  const best = new Map<string, number>();
  for (const [ti, arr] of near([lat, lng], r)) {
    const m = Math.min(...arr.map(x => x.dist)), id = trips[ti].route;
    if (!best.has(id) || best.get(id)! > m) best.set(id, m);
  }
  return [...best].sort((a, b) => a[1] - b[1]).map(([id, dist]) => {
    const l = lines.get(id)!; return { id, ref: l.ref, name: l.name, kind: l.kind, distance_m: Math.round(dist) };
  });
}

export interface Leg { line_id: string; ref: string; name: string; kind: string; agency: string; fare: number | null; headsign: string; board: Pt; alight: Pt; path: Pt[]; ride_m: number }
export interface Plan { legs: Leg[]; walk_start_m: number; walk_end_m: number; walk_transfer_m: number; minutes: number; fare: number | null; score: number }

const minutes = (walk: number, ride: number, legs: number) => Math.round(walk / WALK_M_MIN + ride / (BUS_KMH * 1000 / 60) + (legs > 1 ? 6 : 0) + 3);

/** Busca cómo ir de o a dest en trufi/micro: rutas directas y, si hacen falta, con un transbordo. */
export function plan(o: Pt, dest: Pt, walk = 600): Plan[] {
  const directDist = d(o, dest);
  if (directDist < 300) return [];
  const A = near(o, walk), B = near(dest, walk);
  const plans: Plan[] = [];

  // 1) Directas: el mismo recorrido pasa cerca del origen y, más adelante, cerca del destino
  for (const [ti, starts] of A) {
    const ends = B.get(ti); if (!ends) continue;
    const t = trips[ti];
    let best: Plan | null = null;
    for (const s of starts) for (const e of ends) {
      const ride = e.along - s.along;
      if (ride < 150 || ride > directDist * 3.2 + 1500) continue;
      const w = s.dist + e.dist, score = w * 3 + ride;
      if (!best || score < best.score) {
        best = { legs: [{ ...lineInfo(t), board: s.at, alight: e.at, path: slice(t, s, e), ride_m: Math.round(ride) }], walk_start_m: Math.round(s.dist), walk_end_m: Math.round(e.dist), walk_transfer_m: 0, minutes: minutes(w, ride, 1), fare: lines.get(t.route)!.fare, score };
      }
    }
    if (best) plans.push(best);
  }

  // 2) Con un transbordo (solo si hay pocas directas)
  const uniqDirect = new Set(plans.map(p => p.legs[0].line_id));
  if (uniqDirect.size < 3) {
    const TR = 250;
    for (const [ta, starts] of A) {
      const s = starts.reduce((x, y) => (y.dist < x.dist ? y : x));
      const t1 = trips[ta];
      // Puntos del primer recorrido después de subir, cada ~150 m
      let lastAlong = -1e9;
      for (let i = s.i + 1; i < t1.pts.length; i++) {
        if (t1.cum[i] - lastAlong < 150) continue; lastAlong = t1.cum[i];
        const ride1 = t1.cum[i] - s.along; if (ride1 > directDist * 2.5 + 2000) break;
        const here = near(t1.pts[i], TR);
        for (const [tb, mids] of here) {
          if (trips[tb].route === t1.route) continue;
          const ends = B.get(tb); if (!ends) continue;
          const t2 = trips[tb];
          const m = mids.reduce((x, y) => (y.dist < x.dist ? y : x));
          const e = ends.filter(x => x.along > m.along + 150).reduce<typeof ends[0] | null>((x, y) => (!x || y.dist < x.dist ? y : x), null);
          if (!e) continue;
          const ride2 = e.along - m.along;
          if (ride1 + ride2 > directDist * 3 + 2000) continue;
          const w = s.dist + e.dist + m.dist, score = w * 3 + ride1 + ride2 + 1500;
          plans.push({
            legs: [
              { ...lineInfo(t1), board: s.at, alight: t1.pts[i], path: slice(t1, s, { i, at: t1.pts[i] }), ride_m: Math.round(ride1) },
              { ...lineInfo(t2), board: m.at, alight: e.at, path: slice(t2, m, e), ride_m: Math.round(ride2) },
            ],
            walk_start_m: Math.round(s.dist), walk_end_m: Math.round(e.dist), walk_transfer_m: Math.round(m.dist),
            minutes: minutes(w, ride1 + ride2, 2),
            fare: lines.get(t1.route)!.fare != null && lines.get(t2.route)!.fare != null ? lines.get(t1.route)!.fare! + lines.get(t2.route)!.fare! : null, score,
          });
        }
      }
    }
  }

  // Una opción por combinación de líneas, las mejores primero
  plans.sort((a, b) => a.score - b.score);
  const seen = new Set<string>(), out: Plan[] = [];
  for (const p of plans) {
    const k = p.legs.map(l => l.line_id).join('>');
    if (seen.has(k)) continue; seen.add(k); out.push(p);
    if (out.length >= 8) break;
  }
  return out;
}

/** Recorrido completo de una línea (todas sus variantes) para dibujarlo. */
export function lineShapes(id: string) {
  return trips.filter(t => t.route === id).map(t => ({ to: t.to, pts: t.pts }));
}

export const transitStats = () => ({ lines: lines.size, trips: trips.length, source: (data as any).source });
