import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import L from 'leaflet';
import { CircleMarker, MapContainer, Marker, Polyline, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { api, type University } from '../api';
import { useAuth } from '../auth';
import { BaseLayers } from '../MapView';
import { Icon, dist, toastError } from '../ui';

type Pt = [number, number];
interface Leg { line_id: string; ref: string; name: string; kind: string; agency: string; fare: number | null; headsign: string; board: Pt; alight: Pt; path: Pt[]; ride_m: number }
interface Plan { legs: Leg[]; walk_start_m: number; walk_end_m: number; walk_transfer_m: number; minutes: number; fare: number | null }
interface Place { p: Pt; name: string }

export const KIND: Record<string, { label: string; color: string }> = {
  trufi: { label: 'Trufi', color: '#E4572E' },
  minibus: { label: 'Minibús', color: '#3D5A80' },
  micro: { label: 'Micro', color: '#7B61C9' },
  tren: { label: 'Tren', color: '#2A9D8F' },
  teleferico: { label: 'Teleférico', color: '#B7791F' },
  bus: { label: 'Bus', color: '#3D5A80' },
};
const kind = (k: string) => KIND[k] || KIND.bus;
const LEG2 = '#2A9D8F';
const legColor = (p: Plan, i: number) => (i > 0 && p.legs[0].kind === p.legs[i].kind ? LEG2 : kind(p.legs[i].kind).color);
const walkMin = (m: number) => Math.max(1, Math.round(m / 75));
const CBBA: Pt = [-17.3895, -66.1568];

const endIcon = (cls: string, txt: string) => L.divIcon({ className: 'mc-icon', html: `<span class="trend ${cls}">${txt}</span>`, iconSize: [0, 0] });
const ICON_A = endIcon('a', 'A'), ICON_B = endIcon('b', 'B');

const parsePt = (a: string | null, b: string | null): Pt | null => {
  const x = Number(a), y = Number(b);
  return a && b && Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
};

async function nombreDe(p: Pt): Promise<string> {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=17&accept-language=es&lat=${p[0]}&lon=${p[1]}`).then(r => r.json());
    const a = r.address || {};
    const s = [a.road || a.pedestrian || a.neighbourhood, a.suburb || a.city_district].filter(Boolean).join(', ');
    return s || 'Punto en el mapa';
  } catch { return 'Punto en el mapa'; }
}

function Clicks({ onPick }: { onPick: (p: Pt) => void }) {
  useMapEvents({ click: e => onPick([e.latlng.lat, e.latlng.lng]) });
  return null;
}

function Fit({ pts, n }: { pts: Pt[]; n: number }) {
  const map = useMap();
  useEffect(() => {
    if (!pts.length) return;
    const go = () => {
      map.invalidateSize({ pan: false });
      if (pts.length === 1) map.setView(pts[0], 15, { animate: false });
      else map.fitBounds(L.latLngBounds(pts), { padding: [50, 50], maxZoom: 16, animate: false });
    };
    go(); const t = setTimeout(go, 400);
    return () => clearTimeout(t);
  }, [n]); // eslint-disable-line
  return null;
}

export default function Transporte() {
  const [sp, setSp] = useSearchParams();
  const { user } = useAuth();
  const [unis, setUnis] = useState<University[]>([]);
  const [from, setFrom] = useState<Place | null>(() => { const p = parsePt(sp.get('olat'), sp.get('olng')); return p ? { p, name: sp.get('on') || 'Punto de recogida' } : null; });
  const [to, setTo] = useState<Place | null>(() => { const p = parsePt(sp.get('dlat'), sp.get('dlng')); return p ? { p, name: sp.get('dn') || 'Destino' } : null; });
  const [active, setActive] = useState<'from' | 'to'>(() => (sp.get('olat') ? 'to' : 'from'));
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [qry, setQry] = useState('');
  const [fitN, setFitN] = useState(0);

  useEffect(() => { api<University[]>('/universities').then(setUnis).catch(() => { }); }, []);

  // Sin destino: propone la universidad del estudiante
  useEffect(() => {
    if (to || !unis.length) return;
    let saved: any = null; try { saved = JSON.parse(sessionStorage.getItem('mc_uni') || 'null')?.v; } catch { /* */ }
    const u = unis.find(x => x.id === user?.university_id) || unis.find(x => x.id === saved);
    if (u) setTo({ p: [Number(u.lat), Number(u.lng)], name: u.name });
  }, [unis]); // eslint-disable-line

  // Guarda en la URL para poder compartir la búsqueda
  useEffect(() => {
    const q = new URLSearchParams();
    if (from) { q.set('olat', from.p[0].toFixed(6)); q.set('olng', from.p[1].toFixed(6)); q.set('on', from.name); }
    if (to) { q.set('dlat', to.p[0].toFixed(6)); q.set('dlng', to.p[1].toFixed(6)); q.set('dn', to.name); }
    setSp(q, { replace: true });
  }, [from, to]); // eslint-disable-line

  useEffect(() => {
    setPlans(null); setSel(0);
    if (!from || !to) { setFitN(n => n + 1); return; }
    let alive = true; setBusy(true);
    api<Plan[]>(`/transit/plan?olat=${from.p[0]}&olng=${from.p[1]}&dlat=${to.p[0]}&dlng=${to.p[1]}`)
      .then(r => { if (alive) { setPlans(r); setFitN(n => n + 1); } })
      .catch(e => { if (!alive) return; toastError(e.message); setPlans([]); })
      .finally(() => alive && setBusy(false));
    return () => { alive = false; };
  }, [from?.p[0], from?.p[1], to?.p[0], to?.p[1]]); // eslint-disable-line

  const setPoint = async (which: 'from' | 'to', p: Pt, name?: string) => {
    const place = { p, name: name || 'Buscando dirección…' };
    if (which === 'from') setFrom(place); else setTo(place);
    if (which === 'from' && !to) setActive('to');
    if (which === 'to' && !from) setActive('from');
    if (!name) {
      const n = await nombreDe(p);
      const upd = (x: Place | null) => (x && x.p === p ? { ...x, name: n } : x);
      if (which === 'from') setFrom(upd); else setTo(upd);
    }
  };

  const miUbicacion = () => {
    if (!navigator.geolocation) return toastError('Tu navegador no permite ubicarte.');
    navigator.geolocation.getCurrentPosition(
      pos => { setPoint('from', [pos.coords.latitude, pos.coords.longitude], 'Mi ubicación'); setFitN(n => n + 1); },
      () => toastError('No pudimos obtener tu ubicación. Marca el punto en el mapa.'),
      { enableHighAccuracy: true, timeout: 10000 });
  };

  const buscar = async () => {
    if (qry.trim().length < 3) return;
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=bo&accept-language=es&viewbox=-66.45,-17.25,-65.95,-17.55&q=${encodeURIComponent(qry)}`).then(r => r.json());
      if (!r[0]) return toastError('No encontramos ese lugar. Márcalo tocando el mapa.');
      await setPoint(active, [Number(r[0].lat), Number(r[0].lon)], r[0].display_name.split(',').slice(0, 2).join(','));
      setQry(''); setFitN(n => n + 1);
    } catch { toastError('No se pudo buscar. Márcalo tocando el mapa.'); }
  };

  const plan = plans?.[sel];
  const fitPts = useMemo<Pt[]>(() => {
    if (plan) return [from!.p, to!.p, ...plan.legs.flatMap(l => l.path)];
    return [from?.p, to?.p].filter(Boolean) as Pt[];
  }, [plan, from, to]);

  const invertir = () => { const a = from, b = to; setFrom(b); setTo(a); };

  return (
    <div className="page trpage">
      <section className="trhead">
        <div>
          <span className="kicker">Transporte público · Cochabamba</span>
          <h1>¿Cómo llego en trufi o micro?</h1>
          <p>Marca dónde te recogen y a dónde vas. Te mostramos qué trufis, minibuses y micros pasan por ahí y cuánto caminas.</p>
        </div>
        <div className="trkinds">{['trufi', 'minibus', 'micro'].map(k => <span key={k} style={{ ['--c' as any]: KIND[k].color }}><i />{KIND[k].label}</span>)}</div>
      </section>

      <div className="trgrid">
        <div className="trpanel">
          <div className="trod">
            <button type="button" className={'trpt a' + (active === 'from' ? ' on' : '')} onClick={() => setActive('from')}>
              <span className="mk">A</span>
              <span className="tx"><small>Punto de recogida</small><b>{from?.name || 'Toca el mapa para marcarlo'}</b></span>
            </button>
            <button type="button" className="trswap" title="Invertir" aria-label="Invertir origen y destino" onClick={invertir}>⇅</button>
            <button type="button" className={'trpt b' + (active === 'to' ? ' on' : '')} onClick={() => setActive('to')}>
              <span className="mk">B</span>
              <span className="tx"><small>Destino</small><b>{to?.name || 'Toca el mapa para marcarlo'}</b></span>
            </button>
          </div>
          <div className="trtools">
            <div className="locbar">
              <input className="in" placeholder={active === 'from' ? 'Buscar punto de recogida (ej. Plaza Colón)' : 'Buscar destino'} value={qry}
                onChange={e => setQry(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } }} />
              <button className="btn ghost" type="button" onClick={buscar}><Icon n="search" s={16} /></button>
            </div>
            <div className="trquick">
              <button type="button" className="tq" onClick={miUbicacion}><Icon n="pin" s={14} />Mi ubicación como recogida</button>
              <select className="tq" value="" onChange={e => { const u = unis.find(x => x.id === Number(e.target.value)); if (u) { setPoint('to', [Number(u.lat), Number(u.lng)], u.name); setFitN(n => n + 1); } }}>
                <option value="">🎓 Ir a una universidad…</option>
                {unis.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>
            <p className="note" style={{ margin: 0 }}>Ahora estás marcando: <b>{active === 'from' ? 'punto de recogida (A)' : 'destino (B)'}</b>. Puedes arrastrar los pines.</p>
          </div>

          <div className="trres">
            {!from || !to ? <div className="trempty"><Icon n="bus" s={28} /><b>Marca A y B en el mapa</b><span>y verás las líneas que te sirven.</span></div>
              : busy || plans == null ? <div className="trempty"><span className="spin" /><b>Buscando rutas…</b></div>
                : plans.length === 0 ? <div className="trempty"><Icon n="bus" s={28} /><b>No encontramos una línea que te lleve</b><span>Prueba mover el punto de recogida a una avenida cercana, o el destino está muy cerca para ir caminando.</span></div>
                  : <>
                    <div className="trcount">{plans.length} {plans.length === 1 ? 'opción' : 'opciones'}</div>
                    {plans.map((p, i) => (
                      <button type="button" key={i} className={'trcard' + (i === sel ? ' on' : '')} onClick={() => { setSel(i); setFitN(n => n + 1); }}>
                        <div className="trtop">
                          <div className="trlines">
                            {p.legs.map((l, j) => <span key={j} className="trbadge" style={{ ['--c' as any]: legColor(p, j) }}><small>{kind(l.kind).label}</small>{l.ref}</span>)
                              .reduce<any[]>((a, x, j) => (j ? [...a, <span key={'s' + j} className="trarrow">›</span>, x] : [x]), [])}
                          </div>
                          <div className="trtime"><b>{p.minutes}</b> min</div>
                        </div>
                        <div className="trmeta">
                          <span><Icon n="user" s={13} />{dist(p.walk_start_m + p.walk_end_m + p.walk_transfer_m)} a pie</span>
                          <span>{p.legs.length > 1 ? '1 transbordo' : 'Directo'}</span>
                          <span>{p.fare != null ? `Pasaje Bs ${p.fare}` : 'Pasaje según tramo'}</span>
                        </div>
                        {i === sel && <ol className="trsteps">
                          <li className="w"><i />Camina {dist(p.walk_start_m)} ({walkMin(p.walk_start_m)} min) hasta la parada</li>
                          {p.legs.map((l, j) => <li key={j} className="r" style={{ ['--c' as any]: legColor(p, j) }}><i />
                            {j > 0 && p.walk_transfer_m > 30 && <>Camina {dist(p.walk_transfer_m)} y </>}
                            Toma el <b>{kind(l.kind).label} {l.ref}</b> hacia {l.headsign || 'su destino'}; viaja {dist(l.ride_m)}{l.agency ? <small> · {l.agency}</small> : null}
                          </li>)}
                          <li className="w"><i />Bájate y camina {dist(p.walk_end_m)} ({walkMin(p.walk_end_m)} min) hasta el destino</li>
                        </ol>}
                      </button>
                    ))}
                  </>}
          </div>
          <p className="trsrc">Rutas: <a href="https://www.trufi-association.org/" target="_blank" rel="noreferrer">Trufi Association</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> (ODbL). Tiempos y pasajes son estimados.</p>
        </div>

        <div className="trmap">
          <MapContainer center={from?.p || to?.p || CBBA} zoom={14} scrollWheelZoom style={{ height: '100%' }}>
            <BaseLayers />
            <Clicks onPick={p => setPoint(active, p)} />
            <Fit pts={fitPts} n={fitN} />
            {plan && <>
              <Polyline positions={[from!.p, plan.legs[0].board]} pathOptions={{ color: '#475467', weight: 4, dashArray: '2 8', lineCap: 'round' }} />
              {plan.legs.map((l, j) => <Polyline key={'w' + j} positions={j ? [plan.legs[j - 1].alight, l.board] : []} pathOptions={{ color: '#475467', weight: 4, dashArray: '2 8', lineCap: 'round' }} />)}
              <Polyline positions={[plan.legs[plan.legs.length - 1].alight, to!.p]} pathOptions={{ color: '#475467', weight: 4, dashArray: '2 8', lineCap: 'round' }} />
              {plan.legs.map((l, j) => <Polyline key={'c' + j} positions={l.path} pathOptions={{ color: '#fff', weight: 10, opacity: .95 }} />)}
              {plan.legs.map((l, j) => <Polyline key={'l' + j} positions={l.path} pathOptions={{ color: legColor(plan, j), weight: 6 }} />)}
              {plan.legs.map((l, j) => <CircleMarker key={'b' + j} center={l.board} radius={7} pathOptions={{ color: legColor(plan, j), weight: 3, fillColor: '#fff', fillOpacity: 1 }}>
                <Tooltip permanent direction="top" offset={[0, -8]} className="trtip">Sube: {kind(l.kind).label} {l.ref}</Tooltip>
              </CircleMarker>)}
              {plan.legs.map((l, j) => <CircleMarker key={'a' + j} center={l.alight} radius={6} pathOptions={{ color: legColor(plan, j), weight: 3, fillColor: legColor(plan, j), fillOpacity: 1 }} />)}
            </>}
            {from && <Marker position={from.p} icon={ICON_A} draggable eventHandlers={{ dragend: e => { const ll = (e.target as L.Marker).getLatLng(); setPoint('from', [ll.lat, ll.lng]); } }} />}
            {to && <Marker position={to.p} icon={ICON_B} draggable eventHandlers={{ dragend: e => { const ll = (e.target as L.Marker).getLatLng(); setPoint('to', [ll.lat, ll.lng]); } }} />}
          </MapContainer>
          <div className="trhint">{active === 'from' ? 'Toca el mapa para marcar dónde te recogen (A)' : 'Toca el mapa para marcar tu destino (B)'}</div>
        </div>
      </div>
    </div>
  );
}

/** Líneas que pasan cerca de un inmueble, con accesos a "Cómo llego". */
export function LineasCerca({ lines, lat, lng, title }: { lines: { id: string; ref: string; name: string; kind: string; distance_m: number }[]; lat: number; lng: number; title: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? lines : lines.slice(0, 12);
  const dest = `/transporte?dlat=${lat}&dlng=${lng}&dn=${encodeURIComponent(title)}`;
  const aU = `/transporte?olat=${lat}&olng=${lng}&on=${encodeURIComponent(title)}`;
  return <div className="trnear">
    <div className="trnh">
      <div><b>{lines.length ? `${lines.length} ${lines.length === 1 ? 'línea pasa' : 'líneas pasan'} cerca` : 'No hay líneas a menos de 400 m'}</b><span className="note">Trufis, minibuses y micros a menos de 400 m</span></div>
    </div>
    {lines.length > 0 && <div className="trchips">
      {shown.map(l => <span key={l.id} className="trchip" style={{ ['--c' as any]: kind(l.kind).color }} title={`${l.name} · a ${dist(l.distance_m)}`}><small>{kind(l.kind).label}</small>{l.ref}</span>)}
      {lines.length > 12 && !all && <button type="button" className="trchip more" onClick={() => setAll(true)}>+{lines.length - 12}</button>}
    </div>}
    <div className="trnbtn">
      <Link className="btn" to={dest}><Icon n="pin" s={16} />¿Cómo llego aquí?</Link>
      <Link className="btn ghost" to={aU}><Icon n="cap" s={16} />De aquí a mi universidad</Link>
    </div>
  </div>;
}
