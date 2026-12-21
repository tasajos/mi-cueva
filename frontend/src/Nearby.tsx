import { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import { Circle, MapContainer, Marker, Tooltip, useMap } from 'react-leaflet';
import { api } from './api';
import { BaseLayers, pinIcon } from './MapView';
import { dist, walk } from './ui';

export type PlaceKind = 'health' | 'market' | 'uni';
export interface NearPlace { kind: PlaceKind; name: string; lat: number; lng: number; distance_m: number }

const KINDS: { k: PlaceKind; label: string; emoji: string; color: string }[] = [
  { k: 'health', label: 'Hospitales', emoji: '🏥', color: '#D64550' },
  { k: 'market', label: 'Supermercados', emoji: '🛒', color: '#2A9D8F' },
  { k: 'uni', label: 'Universidades', emoji: '🎓', color: '#7B61C9' },
];
const META = Object.fromEntries(KINDS.map(x => [x.k, x])) as Record<PlaceKind, typeof KINDS[number]>;
const poiIcon = (kind: PlaceKind, hot: boolean) => L.divIcon({ className: 'mc-icon', html: `<span class="poi${hot ? ' hot' : ''}" style="--c:${META[kind].color}">${META[kind].emoji}</span>`, iconSize: [0, 0] });

/** Encuadra el inmueble junto con los lugares visibles. */
function Fit({ center, pts }: { center: [number, number]; pts: NearPlace[] }) {
  const map = useMap();
  const key = pts.map(p => p.lat + ',' + p.lng).join('|');
  useEffect(() => {
    if (!pts.length) { map.setView(center, 15, { animate: false }); return; }
    map.fitBounds(L.latLngBounds([center, ...pts.map(p => [p.lat, p.lng] as [number, number])]), { padding: [34, 34], maxZoom: 16, animate: false });
  }, [key]); // eslint-disable-line
  return null;
}

/** Mapa de la ficha: zona aproximada del inmueble y, resaltados, hospitales, supermercados y universidades cercanos. */
export function NearbyMap({ lat, lng, label }: { lat: number; lng: number; label: string }) {
  const [places, setPlaces] = useState<NearPlace[] | null>(null);
  const [on, setOn] = useState<Record<PlaceKind, boolean>>({ health: true, market: true, uni: true });
  const [hot, setHot] = useState<string | null>(null);
  useEffect(() => {
    let live = true; setPlaces(null);
    api<NearPlace[]>(`/places/near?lat=${lat}&lng=${lng}`).then(r => { if (live) setPlaces(r); }).catch(() => { if (live) setPlaces([]); });
    return () => { live = false; };
  }, [lat, lng]);
  const shown = useMemo(() => (places || []).filter(x => on[x.kind]), [places, on]);
  const id = (x: NearPlace) => x.kind + x.name;
  const center: [number, number] = [lat, lng];
  return <div className="nearby">
    <div className="nchips">
      {KINDS.map(c => {
        const n = (places || []).filter(x => x.kind === c.k).length;
        return <button key={c.k} type="button" className="nchip" style={{ ['--c' as any]: c.color }} aria-pressed={on[c.k]} disabled={!n}
          onClick={() => setOn(o => ({ ...o, [c.k]: !o[c.k] }))}><span aria-hidden="true">{c.emoji}</span>{c.label}{places && <b>{n}</b>}</button>;
      })}
    </div>
    <div className="pinmap">
      <MapContainer center={center} zoom={15} scrollWheelZoom={false} style={{ height: '100%' }}>
        <BaseLayers />
        <Fit center={center} pts={shown} />
        <Circle center={center} radius={250} pathOptions={{ color: '#E4572E', fillOpacity: .12 }} />
        {shown.map(x => <Marker key={id(x)} position={[x.lat, x.lng]} icon={poiIcon(x.kind, hot === id(x))} zIndexOffset={hot === id(x) ? 500 : -100}
          eventHandlers={{ mouseover: () => setHot(id(x)), mouseout: () => setHot(null) }}>
          <Tooltip direction="top" offset={[0, -18]}><b>{x.name}</b><br />{dist(x.distance_m)} · {walk(x.distance_m)}</Tooltip>
        </Marker>)}
        <Marker position={center} icon={pinIcon(label, 'hot')} zIndexOffset={1000} />
      </MapContainer>
    </div>
    {places === null && <p className="note" style={{ margin: 0 }}>Buscando hospitales, supermercados y universidades cercanos…</p>}
    {places?.length === 0 && <p className="note" style={{ margin: 0 }}>No encontramos hospitales, supermercados ni universidades registrados cerca de esta zona.</p>}
    {shown.length > 0 && <div className="ncols">
      {KINDS.filter(c => on[c.k]).map(c => {
        const list = shown.filter(x => x.kind === c.k).slice(0, 4);
        return list.length > 0 && <div key={c.k} style={{ ['--c' as any]: c.color }}>
          <h3><span aria-hidden="true">{c.emoji}</span>{c.label}</h3>
          <ul>{list.map(x => <li key={id(x)} className={hot === id(x) ? 'hot' : ''} onMouseEnter={() => setHot(id(x))} onMouseLeave={() => setHot(null)}>
            <span>{x.name}</span><em>{dist(x.distance_m)} · {walk(x.distance_m)}</em></li>)}</ul>
        </div>;
      })}
    </div>}
    {shown.length > 0 && <p className="note" style={{ margin: 0 }}>Distancias en línea recta desde la zona aproximada. Datos © OpenStreetMap.</p>}
  </div>;
}
