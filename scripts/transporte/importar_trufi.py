#!/usr/bin/env python3
"""Convierte el GTFS de Cochabamba de Trufi Association en un JSON compacto para Micueva.

Datos: https://github.com/trufi-association/trufi-app/tree/main/tools/gtfs-bolivia-cochabamba/out/gtfs
Licencia de los datos: ODbL (© OpenStreetMap contributors · Trufi Association).

Uso:  python3 scripts/transporte/importar_trufi.py <carpeta_gtfs>
Salida: backend/src/data/transporte-cochabamba.json
"""
import csv, json, math, os, sys
from collections import defaultdict

src = sys.argv[1]
out = os.path.join(os.path.dirname(__file__), '..', '..', 'backend', 'src', 'data', 'transporte-cochabamba.json')
rd = lambda n: list(csv.DictReader(open(os.path.join(src, n), encoding='utf-8')))

def dp(pts, tol):
    """Douglas-Peucker en grados (aprox. suficiente a esta escala)."""
    if len(pts) < 3: return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    st = [(0, len(pts) - 1)]
    k = math.cos(math.radians(-17.4))
    while st:
        a, b = st.pop()
        (y1, x1), (y2, x2) = pts[a], pts[b]
        x1 *= k; x2 *= k
        dx, dy = x2 - x1, y2 - y1; L = dx * dx + dy * dy
        best, bi = -1, -1
        for i in range(a + 1, b):
            y, x = pts[i]; x *= k
            if L == 0: d = (x - x1) ** 2 + (y - y1) ** 2
            else:
                t = max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / L))
                d = (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2
            if d > best: best, bi = d, i
        if best > tol * tol:
            keep[bi] = True; st += [(a, bi), (bi, b)]
    return [p for p, kk in zip(pts, keep) if kk]

agencies = {a['agency_id']: a['agency_name'] for a in rd('agency.txt')}
fares = {}
for fr in rd('fare_rules.txt'):
    fares[fr['route_id']] = fr['fare_id']
fprice = {f['fare_id']: float(f['price']) for f in rd('fare_attributes.txt')}
TYPE = {'0': 'tren', '3': 'bus', '6': 'teleferico'}

routes = []
for r in rd('routes.txt'):
    name = r['route_long_name']
    kind = 'trufi' if name.lower().startswith('trufi') else 'minibus' if name.lower().startswith('minibus') else 'micro' if name.lower().startswith('microbus') else TYPE.get(r['route_type'], 'bus')
    price = fprice.get(fares.get(r['route_id'], ''), None)
    routes.append({'id': r['route_id'], 'ref': r['route_short_name'], 'name': name, 'kind': kind,
                   'agency': agencies.get(r['agency_id'], ''), 'color': r['route_color'] or None, 'fare': price})

shapes = defaultdict(list)
for row in csv.reader(open(os.path.join(src, 'shapes.txt'), encoding='utf-8')):
    if row[0] == 'shape_id': continue
    shapes[row[0]].append((int(row[3]), float(row[1]), float(row[2])))

trips, seen = [], set()
npts = 0
for t in rd('trips.txt'):
    pts = [(round(la, 6), round(lo, 6)) for _, la, lo in sorted(shapes.get(t['shape_id'], []))]
    if len(pts) < 2: continue
    key = (t['route_id'], pts[0], pts[-1], len(pts))
    if key in seen: continue
    seen.add(key)
    s = dp(pts, 0.00008)  # ~9 m
    npts += len(s)
    trips.append({'id': t['trip_id'], 'route': t['route_id'], 'to': t['trip_headsign'], 'pts': [[a, b] for a, b in s]})

json.dump({'source': 'Trufi Association · © OpenStreetMap contributors (ODbL)', 'city': 'Cochabamba',
           'routes': routes, 'trips': trips}, open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(f'{len(routes)} líneas, {len(trips)} recorridos, {npts} puntos -> {os.path.getsize(out)//1024} KB')
