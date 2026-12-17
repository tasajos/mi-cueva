import { useEffect, useMemo } from 'react';
import L from 'leaflet';
import { useRef, useState } from 'react';
import { LayersControl, MapContainer, Marker, TileLayer, useMap, useMapEvents, Circle } from 'react-leaflet';
import type { Property, University } from './api';
import { money } from './ui';

// Calles: servidor único de OpenStreetMap (CDN con HTTP/2; ya no se recomiendan los subdominios a/b/c)
export const STREETS = { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '&copy; OpenStreetMap' };
export const SATELLITE = { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', attribution: 'Imágenes &copy; Esri' };

const TILE_OPTS = { maxZoom: 19, keepBuffer: 4, updateWhenZooming: false, } as const;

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

function Recenter({ center, radius }: { center: [number, number]; radius: number }) {
  const map = useMap();
  // Encuadra el círculo de búsqueda completo cuando cambia el centro o el radio
  useEffect(() => { map.fitBounds(L.latLng(center[0], center[1]).toBounds(radius * 2), { padding: [24, 24], maxZoom: 17, animate: false }); }, [center[0], center[1], radius]); // eslint-disable-line
  return null;
}

export function SearchMap({ center, radius, items, uni, hot, onHover, onPick }: {
  center: [number, number]; radius: number; items: Property[]; uni?: University | null; hot: number | null;
  onHover: (id: number | null) => void; onPick: (id: number) => void;
}) {
  const icons = useMemo(() => new Map(items.map(p => [p.id, { n: pinIcon(esc(money(p.price_month))), h: pinIcon(esc(money(p.price_month)), 'hot') }])), [items]);
  return (
    <MapContainer center={center} zoom={15} scrollWheelZoom preferCanvas style={{ height: '100%' }}>
      <BaseLayers />
      <Recenter center={center} radius={radius} />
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

export function FlyTo({ to }: { to: { p: [number, number]; n: number } | null }) {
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

/* ---------- Buscador de zonas / direcciones con sugerencias (OpenStreetMap Nominatim) ---------- */
export type Place = { name: string; detail: string; p: [number, number]; kind: string };
const short = (r: any): Place => {
  const a = r.address || {};
  const name = r.name || a.road || a.neighbourhood || a.suburb || r.display_name.split(',')[0];
  const parts = [a.road !== name ? a.road : '', a.neighbourhood, a.suburb, a.city || a.town || a.village].filter((x, i, arr) => x && x !== name && arr.indexOf(x) === i);
  return { name, detail: parts.join(', ') || r.display_name.split(',').slice(1, 3).join(','), p: [Number(r.lat), Number(r.lon)], kind: r.addresstype || r.type || '' };
};
const KIND_ES: Record<string, string> = { road: 'Calle', suburb: 'Zona', neighbourhood: 'Barrio', quarter: 'Barrio', university: 'Universidad', school: 'Colegio', city: 'Ciudad', town: 'Pueblo', village: 'Localidad', amenity: 'Lugar', building: 'Edificio', square: 'Plaza', park: 'Parque', hospital: 'Hospital', mall: 'Centro comercial', marketplace: 'Mercado' };

export function PlaceSearch({ near, city, onPick, placeholder = 'Busca una zona, barrio, calle o lugar conocido' }: {
  near: [number, number]; city?: string; onPick: (pl: Place) => void; placeholder?: string;
}) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<Place[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const seq = useRef(0);
  const picked = useRef('');
  const box = useRef<HTMLDivElement>(null);
  const run = async (text: string) => {
    const t = text.trim(); if (t.length < 3) { setRes(null); return; }
    const n = ++seq.current; setBusy(true);
    const d = 0.25, vb = `${near[1] - d},${near[0] + d},${near[1] + d},${near[0] - d}`;
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&countrycodes=bo&accept-language=es&viewbox=${vb}&q=${encodeURIComponent(t + (city && !t.toLowerCase().includes(city.toLowerCase()) ? ', ' + city : ''))}`;
      let r = await fetch(url).then(r => r.json());
      if (!r.length) r = await fetch(url.replace(encodeURIComponent(', ' + city), '')).then(r => r.json());
      if (n === seq.current) { setRes(r.map(short)); setHi(0); setOpen(true); }
    } catch { if (n === seq.current) setRes([]); } finally { if (n === seq.current) setBusy(false); }
  };
  useEffect(() => { if (q === picked.current) return; const t = setTimeout(() => run(q), 650); return () => clearTimeout(t); }, [q]); // eslint-disable-line
  useEffect(() => {
    const f = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', f); return () => document.removeEventListener('mousedown', f);
  }, []);
  const pick = (pl: Place) => { onPick(pl); picked.current = pl.name; seq.current++; setBusy(false); setQ(pl.name); setOpen(false); };
  return <div className="psearch" ref={box}>
    <div className="psin">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z M20 20l-4-4" /></svg>
      <input className="in" role="combobox" aria-expanded={open} aria-autocomplete="list" placeholder={placeholder} value={q}
        onChange={e => { setQ(e.target.value); setOpen(true); }} onFocus={e => { if (res) setOpen(true); if (window.innerWidth < 900) { const el = e.currentTarget; setTimeout(() => el.scrollIntoView({ block: 'start', behavior: 'smooth' }), 250); } }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(h + 1, (res?.length || 1) - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
          else if (e.key === 'Enter') { e.preventDefault(); if (res?.[hi]) pick(res[hi]); else run(q); }
          else if (e.key === 'Escape') setOpen(false);
        }} />
      {busy ? <span className="psspin" aria-label="Buscando" /> : q && <button type="button" className="psx" aria-label="Borrar" onClick={() => { setQ(''); setRes(null); }}>×</button>}
    </div>
    {open && q.trim().length >= 3 && res && <ul className="psres" role="listbox">
      {res.length === 0 && !busy && <li className="psnone">No encontramos “{q}”. Prueba con otro nombre o marca el lugar tocando el mapa.</li>}
      {res.map((pl, i) => <li key={i} role="option" aria-selected={i === hi} onMouseEnter={() => setHi(i)} onMouseDown={e => { e.preventDefault(); pick(pl); }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12Z M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" /></svg>
        <span><b>{pl.name}</b><small>{pl.detail}</small></span>{KIND_ES[pl.kind] && <em>{KIND_ES[pl.kind]}</em>}
      </li>)}
      <li className="psattr">Datos © OpenStreetMap</li>
    </ul>}
  </div>;
}
