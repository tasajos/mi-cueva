import { useEffect, useMemo } from 'react';
import L from 'leaflet';
import { useState } from 'react';
import { LayersControl, MapContainer, Marker, TileLayer, useMap, useMapEvents, Circle } from 'react-leaflet';
import type { Property, University } from './api';
import { money } from './ui';

// Calles: CARTO Voyager (datos de OpenStreetMap servidos por CDN, mucho más rápido que los servidores de OSM)
export const STREETS = { url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', subdomains: 'abcd', attribution: '&copy; OpenStreetMap &copy; CARTO' };
export const SATELLITE = { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', attribution: 'Imágenes &copy; Esri' };

const TILE_OPTS = { maxZoom: 19, keepBuffer: 4, updateWhenZooming: false, crossOrigin: true } as const;

/** Leaflet calcula su tamaño al crearse; si el contenedor cambia (layout, fuentes, sticky) quedan mosaicos sin cargar. */
function AutoResize() {
  const map = useMap();
  useEffect(() => {
    const el = map.getContainer();
    const fix = () => map.invalidateSize({ pan: false });
    const ro = new ResizeObserver(fix); ro.observe(el);
    const t = [setTimeout(fix, 0), setTimeout(fix, 300), setTimeout(fix, 1000)];
    return () => { ro.disconnect(); t.forEach(clearTimeout); };
  }, [map]);
  return null;
}

export function BaseLayers() {
  return (<>
    <LayersControl position="topright">
      <LayersControl.BaseLayer checked name="Calles"><TileLayer {...STREETS} {...TILE_OPTS} /></LayersControl.BaseLayer>
      <LayersControl.BaseLayer name="Satélite"><TileLayer {...SATELLITE} {...TILE_OPTS} /></LayersControl.BaseLayer>
    </LayersControl>
    <AutoResize />
  </>);
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
export const pinIcon = (html: string, cls = '') => L.divIcon({ className: 'mc-icon', html: `<span class="pin ${cls}">${html}</span>`, iconSize: [0, 0] });

function Recenter({ center, zoom }: { center: [number, number]; zoom: number }) {
  const map = useMap();
  useEffect(() => { const c = map.getCenter(); if (Math.abs(c.lat - center[0]) > 1e-6 || Math.abs(c.lng - center[1]) > 1e-6) map.setView(center, zoom, { animate: false }); }, [center[0], center[1]]); // eslint-disable-line
  return null;
}

export function SearchMap({ center, radius, items, uni, hot, onHover, onPick }: {
  center: [number, number]; radius: number; items: Property[]; uni?: University | null; hot: number | null;
  onHover: (id: number | null) => void; onPick: (id: number) => void;
}) {
  const icons = useMemo(() => new Map(items.map(p => [p.id, { n: pinIcon(esc(money(p.price_month))), h: pinIcon(esc(money(p.price_month)), 'hot') }])), [items]);
  return (
    <MapContainer center={center} zoom={14} scrollWheelZoom preferCanvas style={{ height: '100%' }}>
      <BaseLayers />
      <Recenter center={center} zoom={14} />
      <Circle center={center} radius={radius} pathOptions={{ color: '#E4572E', weight: 2, fillOpacity: .05, dashArray: '6 6' }} />
      {uni && <Marker position={[uni.lat, uni.lng]} icon={pinIcon('🎓 ' + esc(uni.name.split('·')[0].split('(')[0].trim().slice(0, 28)), 'uni')} zIndexOffset={-100} />}
      {items.map(p => (
        <Marker key={p.id} position={[p.public_lat, p.public_lng]} icon={hot === p.id ? icons.get(p.id)!.h : icons.get(p.id)!.n}
          eventHandlers={{ click: () => onPick(p.id), mouseover: () => onHover(p.id), mouseout: () => onHover(null) }} />
      ))}
    </MapContainer>
  );
}

/* ---------- Elegir un punto en el mapa (clic o arrastrar el pin) ---------- */
function ClickPin({ pos, setPos, label }: { pos: [number, number] | null; setPos: (p: [number, number]) => void; label: string }) {
  useMapEvents({ click: e => setPos([e.latlng.lat, e.latlng.lng]) });
  return pos ? <Marker position={pos} draggable icon={pinIcon(esc(label), 'hot')}
    eventHandlers={{ dragend: e => { const ll = (e.target as L.Marker).getLatLng(); setPos([ll.lat, ll.lng]); } }} /> : null;
}

function FlyTo({ to }: { to: { p: [number, number]; n: number } | null }) {
  const map = useMap();
  useEffect(() => { if (to) map.flyTo(to.p, 17, { duration: .6 }); }, [to?.n]); // eslint-disable-line
  return null;
}

export function LocationPicker({ pos, setPos, center, label = 'Aquí', hint, height = 360 }: {
  pos: [number, number] | null; setPos: (p: [number, number]) => void; center: [number, number];
  label?: string; hint?: string; height?: number;
}) {
  const [qry, setQry] = useState('');
  const [busy, setBusy] = useState(false);
  const [to, setTo] = useState<{ p: [number, number]; n: number } | null>(null);
  const buscar = async () => {
    if (qry.trim().length < 3) return;
    setBusy(true);
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=bo&accept-language=es&q=${encodeURIComponent(qry)}`).then(r => r.json());
      if (r[0]) { const p: [number, number] = [Number(r[0].lat), Number(r[0].lon)]; setPos(p); setTo({ p, n: Date.now() }); }
      else alertMsg('No encontramos ese lugar. Márcalo tocando el mapa.');
    } catch { alertMsg('No se pudo buscar. Márcalo tocando el mapa.'); } finally { setBusy(false); }
  };
  const [msg, alertMsg] = useState('');
  return <div className="locpick">
    <div className="locbar">
      <input className="in" placeholder="Buscar lugar (ej. UMSS Cochabamba)" value={qry} onChange={e => { setQry(e.target.value); alertMsg(''); }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } }} />
      <button className="btn ghost" type="button" disabled={busy} onClick={buscar}>{busy ? 'Buscando…' : 'Buscar'}</button>
    </div>
    <p className="note" style={{ margin: 0 }}>{msg || hint || 'Toca el mapa para marcar el lugar y arrastra el pin para ajustarlo. La capa “Satélite” ayuda a ubicar el edificio.'}</p>
    <div className="pinmap" style={{ height }}>
      <MapContainer center={pos || center} zoom={pos ? 16 : 13} style={{ height: '100%' }}>
        <BaseLayers /><ClickPin pos={pos} setPos={setPos} label={label} /><FlyTo to={to} />
      </MapContainer>
    </div>
    <div className="coords">{pos ? <>Ubicación elegida: <b>{pos[0].toFixed(6)}, {pos[1].toFixed(6)}</b></> : 'Todavía no marcaste un punto.'}</div>
  </div>;
}
