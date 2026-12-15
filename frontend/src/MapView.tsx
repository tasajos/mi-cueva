import { useEffect, useMemo } from 'react';
import L from 'leaflet';
import { LayersControl, MapContainer, Marker, TileLayer, useMap, Circle } from 'react-leaflet';
import type { Property, University } from './api';
import { money } from './ui';

export const STREETS = { url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '&copy; OpenStreetMap' };
export const SATELLITE = { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', attribution: 'Imágenes &copy; Esri' };

export function BaseLayers() {
  return (
    <LayersControl position="topright">
      <LayersControl.BaseLayer checked name="Calles"><TileLayer {...STREETS} maxZoom={19} /></LayersControl.BaseLayer>
      <LayersControl.BaseLayer name="Satélite"><TileLayer {...SATELLITE} maxZoom={19} /></LayersControl.BaseLayer>
    </LayersControl>
  );
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
export const pinIcon = (html: string, cls = '') => L.divIcon({ className: 'mc-icon', html: `<span class="pin ${cls}">${html}</span>`, iconSize: [0, 0] });

function Recenter({ center, zoom }: { center: [number, number]; zoom: number }) {
  const map = useMap();
  useEffect(() => { map.setView(center, zoom, { animate: true }); }, [center[0], center[1]]); // eslint-disable-line
  return null;
}

export function SearchMap({ center, radius, items, uni, hot, onHover, onPick }: {
  center: [number, number]; radius: number; items: Property[]; uni?: University | null; hot: number | null;
  onHover: (id: number | null) => void; onPick: (id: number) => void;
}) {
  const icons = useMemo(() => new Map(items.map(p => [p.id, { n: pinIcon(esc(money(p.price_month))), h: pinIcon(esc(money(p.price_month)), 'hot') }])), [items]);
  return (
    <MapContainer center={center} zoom={14} scrollWheelZoom style={{ height: '100%' }}>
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
