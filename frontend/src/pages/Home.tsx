import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, type Property, type University } from '../api';
import { useAuth } from '../auth';
import { SearchMap } from '../MapView';
import { Cover, Empty, FC, Icon, Tags, TYPE, availableFrom, costSummary, dist, money, needsConfirm, toast, walk, toastError } from '../ui';
import { SelectToggle } from '../inquiry';
import { CompareToggle } from '../compare';

type Sort = 'dist' | 'price' | 'total';
/**
 * maxTotal: alquiler + gastos informados · maxEntry: primer mes + garantía · allCosts: solo con todos los gastos informados
 * moveBy: 'AAAA-MM-DD' (libre para esa fecha) · maxMonths: contrato mínimo de hasta N meses
 */
interface Filters { pets: boolean; garage: boolean; internet: '' | 'any' | 'own' | 'shared'; water: '' | 'shared' | 'own' | 'included'; transport: boolean; furnished: boolean; bathroom: boolean; type: string; maxPrice: string; maxTotal: string; maxEntry: string; allCosts: boolean; moveBy: string; maxMonths: string; gender: string; radius: number; sort: Sort }
const F0: Filters = { pets: false, garage: false, internet: '', water: '', transport: false, furnished: false, bathroom: false, type: '', maxPrice: '', maxTotal: '', maxEntry: '', allCosts: false, moveBy: '', maxMonths: '', gender: '', radius: 1500, sort: 'dist' };
const load = <T,>(k: string, d: T): T => { try { const v = sessionStorage.getItem(k); return v ? { ...d, ...JSON.parse(v) } : d; } catch { return d; } };

const SLIDES = [
  { k: 'Para estudiantes', t: 'Tu cuarto cerca de la U', p: 'Mira en el mapa qué tan cerca estás de tu facultad, a pie o en micro.', bg: '#3D5A80', icon: 'pin' },
  { k: 'Filtros a tu medida', t: '¿Tienes mascota o moto?', p: 'Filtra por garaje, mascotas, internet, agua compartida y transporte cercano.', bg: '#C2431D', icon: 'paw' },
  { k: 'Sin intermediarios', t: 'Habla directo con el dueño', p: 'Un toque y escribes por WhatsApp con un mensaje ya preparado.', bg: '#167A43', icon: 'check' },
  { k: 'Propietarios', t: 'Publica gratis tu espacio', p: 'Sube fotos, marca la ubicación y llega a estudiantes de tu zona.', bg: '#B7791F', icon: 'home', cta: true },
];

function Carousel() {
  const ref = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const go = (n: number) => { const el = ref.current; if (!el) return; const k = (n + SLIDES.length) % SLIDES.length; el.scrollTo({ left: k * el.clientWidth }); };
  useEffect(() => { const t = setInterval(() => go(i + 1), 6000); return () => clearInterval(t); }, [i]); // eslint-disable-line
  return (
    <section className="carousel" aria-label="Novedades">
      <div className="track" ref={ref} onScroll={e => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {SLIDES.map((s, k) => (
          <div className="slide" key={k} style={{ ['--sb' as any]: s.bg }}>
            <div className="st"><small>{s.k}</small><h3>{s.t}</h3><p>{s.p}</p>
              {s.cta && <Link className="btn" to="/ingresar?modo=registro&rol=owner">Publicar ahora</Link>}</div>
            <div className="si"><div className="sicon"><Icon n={s.icon} s={64} w={1.4} /></div></div>
          </div>
        ))}
      </div>
      <button className="cnav prev" type="button" aria-label="Anterior" onClick={() => go(i - 1)}><Icon n="left" /></button>
      <button className="cnav next" type="button" aria-label="Siguiente" onClick={() => go(i + 1)}><Icon n="right" /></button>
      <div className="dots">{SLIDES.map((_, k) => <button key={k} type="button" aria-label={`Ir a ${k + 1}`} aria-current={k === i} onClick={() => go(k)} />)}</div>
    </section>
  );
}

export function PropCard({ p, idx, hot, onHover, fav, onFav }: { p: Property; idx: number; hot?: boolean; onHover?: (id: number | null) => void; fav?: boolean; onFav?: (p: Property) => void }) {
  const live = p.status === undefined || p.status === 'published';
  const { extra, total } = costSummary(p);
  const from = availableFrom(p);
  return (
    <Link to={`/inmueble/${p.id}`} className={`card${hot ? ' hot' : ''}`} style={{ ['--i' as any]: idx }}
      onMouseEnter={() => onHover?.(p.id)} onMouseLeave={() => onHover?.(null)}>
      <div className="ph"><Cover p={p} />
        <span className="ptag">{money(p.price_month)} <small>/mes</small></span>
        {onFav && <button className="heart" type="button" aria-pressed={!!fav} aria-label="Guardar en favoritos"
          onClick={e => { e.preventDefault(); onFav(p); }}><Icon n="heart" /></button>}
      </div>
      <div className="cbody">
        <h3>{p.title}</h3>
        <div className="meta"><span><Icon n="home" s={15} />{TYPE[p.type]}</span>{p.distance_m != null && <span><Icon n="pin" s={15} />{dist(p.distance_m)} · {walk(p.distance_m)}</span>}</div>
        {(extra > 0 || from || needsConfirm(p)) && <div className="meta">
          {extra > 0 && <span title="Alquiler más los gastos que informó el propietario"><Icon n="wallet" s={15} />≈ {money(total)}/mes con gastos</span>}
          {from && <span className="avail"><Icon n="cal" s={15} />{from}</span>}
          {needsConfirm(p) && <span className="stale">Por confirmar</span>}
        </div>}
        <Tags p={p} />
        {live && <div className="cacts"><SelectToggle p={p} /><CompareToggle p={p} /></div>}
      </div>
    </Link>
  );
}

export function useFavorites() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [favs, setFavs] = useState<Set<number>>(new Set());
  useEffect(() => {
    if (user?.role === 'student') api<Property[]>('/student/favorites').then(r => setFavs(new Set(r.map(x => x.id)))).catch(() => {});
    else setFavs(new Set());
  }, [user]);
  const toggle = async (p: Property) => {
    if (!user) { toast('Ingresa como estudiante para guardar favoritos.'); nav('/ingresar?volver=/'); return; }
    if (user.role !== 'student') { toast('Los favoritos son para cuentas de estudiante.'); return; }
    const on = favs.has(p.id);
    try {
      if (on) await api(`/student/favorites/${p.id}`, { method: 'DELETE' }); else await api('/student/favorites', { body: { property_id: p.id } });
      const n = new Set(favs); on ? n.delete(p.id) : n.add(p.id); setFavs(n);
      toast(on ? 'Quitado de favoritos' : 'Guardado en favoritos');
    } catch (e: any) { toastError(e.message); }
  };
  return { favs, toggle };
}

export default function Home() {
  const nav = useNavigate();
  const { user } = useAuth();
  const [unis, setUnis] = useState<University[]>([]);
  const [uniId, setUniId] = useState<number | 'me'>(() => load('mc_uni', { v: 0 as number | 'me' }).v);
  const [me, setMe] = useState<[number, number] | null>(null);
  const [f, setF] = useState<Filters>(() => load('mc_f2', F0));
  const [items, setItems] = useState<Property[] | null>(null);
  const [hot, setHot] = useState<number | null>(null);
  const { favs, toggle } = useFavorites();

  useEffect(() => {
    api<University[]>('/universities').then(u => {
      setUnis(u);
      // Si la universidad guardada ya no existe (se eliminó), usa la del usuario o la primera
      const ok = (id: any) => u.some(x => x.id === id);
      if (uniId !== 'me' && !ok(uniId)) setUniId(ok(user?.university_id) ? user!.university_id! : u[0]?.id || 0);
    }).catch(e => toastError(e.message));
  }, []); // eslint-disable-line
  useEffect(() => { sessionStorage.setItem('mc_f2', JSON.stringify(f)); }, [f]);
  useEffect(() => { if (uniId !== 'me') sessionStorage.setItem('mc_uni', JSON.stringify({ v: uniId })); }, [uniId]);

  const uni = typeof uniId === 'number' ? unis.find(u => u.id === uniId) || null : null;
  const center: [number, number] | null = uniId === 'me' ? me : uni ? [uni.lat, uni.lng] : null;

  useEffect(() => {
    if (!center) return;
    const qs = new URLSearchParams({ lat: String(center[0]), lng: String(center[1]), radius: String(f.radius) });
    if (f.pets) qs.set('pets', '1'); if (f.garage) qs.set('garage', '1'); if (f.transport) qs.set('transport', '1');
    if (f.furnished) qs.set('furnished', '1'); if (f.bathroom) qs.set('bathroom', '1');
    if (f.internet) qs.set('internet', f.internet); if (f.water) qs.set('water', f.water);
    if (f.type) qs.set('type', f.type); if (f.maxPrice) qs.set('maxPrice', f.maxPrice); if (f.gender) qs.set('gender', f.gender);
    if (f.maxTotal) qs.set('maxTotal', f.maxTotal); if (f.maxEntry) qs.set('maxEntry', f.maxEntry); if (f.allCosts) qs.set('allCosts', '1');
    if (f.moveBy) qs.set('moveBy', f.moveBy); if (f.maxMonths) qs.set('maxMonths', f.maxMonths);
    if (f.sort !== 'dist') qs.set('sort', f.sort);
    let alive = true;
    // Si una búsqueda vieja falla después de otra nueva, no debe vaciar los resultados actuales
    api<Property[]>('/properties?' + qs).then(r => alive && setItems(r)).catch(e => { if (!alive) return; toastError(e.message); setItems([]); });
    return () => { alive = false; };
  }, [center?.[0], center?.[1], JSON.stringify(f)]); // eslint-disable-line

  const locate = () => {
    if (!navigator.geolocation) return toast('Tu navegador no permite ubicarte.');
    navigator.geolocation.getCurrentPosition(p => { setMe([p.coords.latitude, p.coords.longitude]); setUniId('me'); }, () => toast('No pudimos obtener tu ubicación. Elige tu universidad.'));
  };
  const cities = useMemo(() => [...new Set(unis.map(u => u.city))], [unis]);
  const set = (p: Partial<Filters>) => setF(x => ({ ...x, ...p }));
  const active = JSON.stringify({ ...f, radius: 0, sort: 'dist' }) !== JSON.stringify({ ...F0, radius: 0 });

  return (
    <>
      <section className="hero">
        <div className="txt">
          <span className="kicker" style={{ color: '#C9D6E8' }}>Alquileres para estudiantes</span>
          <h1>Encuentra tu <span className="u">cueva</span> cerca de la U</h1>
          <p>Cuartos, monoambientes y departamentos con mapa, filtros pensados para estudiantes y contacto directo por WhatsApp.</p>
          <div className="uni">
            <Icon n="cap" />
            <select aria-label="Universidad" value={String(uniId)} onChange={e => e.target.value === 'me' ? locate() : setUniId(Number(e.target.value))}>
              {cities.map(c => <optgroup key={c} label={c}>{unis.filter(u => u.city === c).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</optgroup>)}
              <option value="me">📍 Cerca de mi ubicación</option>
            </select>
            <button className="btn terra" type="button" onClick={() => document.getElementById('resultados')?.scrollIntoView({ behavior: 'smooth' })}><Icon n="search" />Buscar</button>
          </div>
          <div className="perks"><span><Icon n="check" s={14} />Publicaciones revisadas</span><span><Icon n="pin" s={14} />Distancia a tu facultad</span><span><Icon n="check" s={14} />Sin comisiones</span></div>
        </div>
        <div className="hlogo" aria-hidden="true">
          <div className="ring">
            <svg viewBox="2 4 28 25" xmlns="http://www.w3.org/2000/svg">
              <rect x="7.5" y="22" width="4.5" height="5.5" rx="1.6" fill="#A7D86E" /><rect x="18" y="22" width="4.5" height="5.5" rx="1.6" fill="#A7D86E" />
              <circle cx="26.8" cy="20.6" r="2.9" fill="#A7D86E" /><circle cx="27.7" cy="19.9" r=".75" fill="#1E2A22" />
              <path d="M4.5 24a10.5 9 0 0 1 21 0z" fill="#52B788" /><path d="M7 24a8 6 0 0 1 16 0" stroke="#2D6A4F" strokeWidth="1.3" fill="none" />
              <rect x="11.8" y="10.5" width="6.4" height="5.5" fill="#FFF4E0" /><path d="M10.4 11.2L15 6.4l4.6 4.8z" fill="#E4572E" />
              <rect x="14" y="12.6" width="2" height="3.4" fill="#3D5A80" />
            </svg>
          </div>
          <b>Micueva</b>
        </div>
      </section>

      <Carousel />

      <div className="fpanel" role="toolbar" aria-label="Filtros">
        <div className="fhead">
          <span className="ft"><Icon n="grid" s={16} />Filtra a tu medida</span>
          {active && <button className="fclear" type="button" onClick={() => setF({ ...F0, radius: f.radius, sort: f.sort })}><Icon n="x" s={14} />Limpiar filtros</button>}
        </div>
        <div className="chips">
        <button className="chip" style={FC.garage} aria-pressed={f.garage} onClick={() => set({ garage: !f.garage })}><span className="dot"><Icon n="car" s={16} /></span>Garaje</button>
        <button className="chip" style={FC.pets} aria-pressed={f.pets} onClick={() => set({ pets: !f.pets })}><span className="dot"><Icon n="paw" s={16} /></span>Mascotas</button>
        <button className="chip" style={FC.internet} aria-pressed={f.internet === 'shared'} onClick={() => set({ internet: f.internet === 'shared' ? '' : 'shared' })}><span className="dot"><Icon n="wifi" s={16} /></span>Internet compartido</button>
        <button className="chip" style={FC.water} aria-pressed={f.water === 'shared'} onClick={() => set({ water: f.water === 'shared' ? '' : 'shared' })}><span className="dot"><Icon n="drop" s={16} /></span>Agua compartida</button>
        <button className="chip" style={FC.transport} aria-pressed={f.transport} onClick={() => set({ transport: !f.transport })}><span className="dot"><Icon n="bus" s={16} /></span>Transporte cerca</button>
        <button className="chip" style={FC.furnished} aria-pressed={f.furnished} onClick={() => set({ furnished: !f.furnished })}><span className="dot"><Icon n="sofa" s={16} /></span>Amoblado</button>
        <button className="chip" style={FC.bathroom} aria-pressed={f.bathroom} onClick={() => set({ bathroom: !f.bathroom })}><span className="dot"><Icon n="bath" s={16} /></span>Baño privado</button>
        <button className="chip" style={FC.water} aria-pressed={f.allCosts} title="Solo anuncios que informan luz, agua, internet y expensas (o los incluyen en el precio)" onClick={() => set({ allCosts: !f.allCosts })}><span className="dot"><Icon n="wallet" s={16} /></span>Gastos informados</button>
        </div>
        <div className="sels">
        <label className="sel"><span className="si"><Icon n="home" s={15} /></span><span className="sl">Tipo</span><select value={f.type} onChange={e => set({ type: e.target.value })}><option value="">Todos</option>{Object.entries(TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="sel"><span className="si"><Icon n="bolt" s={15} /></span><span className="sl">Hasta</span><select value={f.maxPrice} onChange={e => set({ maxPrice: e.target.value })}><option value="">Sin límite</option>{[500, 800, 1000, 1500, 2000, 3000].map(n => <option key={n} value={n}>{money(n)}</option>)}</select></label>
        <label className="sel" title="Alquiler más los gastos que informó el propietario"><span className="si"><Icon n="wallet" s={15} /></span><span className="sl">Total/mes</span><select value={f.maxTotal} onChange={e => set({ maxTotal: e.target.value })}><option value="">Sin límite</option>{[600, 800, 1000, 1200, 1500, 2000, 3000].map(n => <option key={n} value={n}>{`hasta ${money(n)}`}</option>)}</select></label>
        <label className="sel" title="Lo que pagas al entrar: primer mes más garantía"><span className="si"><Icon n="key" s={15} /></span><span className="sl">Para entrar</span><select value={f.maxEntry} onChange={e => set({ maxEntry: e.target.value })}><option value="">Sin límite</option>{[800, 1000, 1500, 2000, 3000, 4000].map(n => <option key={n} value={n}>{`hasta ${money(n)}`}</option>)}</select></label>
        <label className="sel" title="Solo lugares libres para esa fecha"><span className="si"><Icon n="cal" s={15} /></span><span className="sl">Me mudo antes del</span><input type="date" aria-label="Me mudo antes del" value={f.moveBy} onChange={e => set({ moveBy: e.target.value })} /></label>
        <label className="sel" title="Descarta los que exigen un contrato más largo"><span className="si"><Icon n="cal" s={15} /></span><span className="sl">Contrato</span><select value={f.maxMonths} onChange={e => set({ maxMonths: e.target.value })}><option value="">Cualquiera</option>{[3, 6, 12].map(n => <option key={n} value={n}>{`hasta ${n} meses`}</option>)}</select></label>
        <label className="sel"><span className="si"><Icon n="users" s={15} /></span><span className="sl">Para</span><select value={f.gender} onChange={e => set({ gender: e.target.value })}><option value="">Todos</option><option value="women">Mujeres</option><option value="men">Varones</option></select></label>
        <label className="sel"><span className="si"><Icon n="pin" s={15} /></span><span className="sl">Radio</span><select value={f.radius} onChange={e => set({ radius: Number(e.target.value) })}>{[500, 1000, 1500, 2000, 3000].map(n => <option key={n} value={n}>{n < 1000 ? `${n} m` : `${n / 1000} km`}</option>)}</select></label>
        <label className="sel"><span className="si"><Icon n="list" s={15} /></span><span className="sl">Ordenar</span><select value={f.sort} onChange={e => set({ sort: e.target.value as Sort })}><option value="dist">Más cerca</option><option value="price">Menor alquiler</option><option value="total">Menor costo total</option></select></label>
        </div>
      </div>

      <div className="split" id="resultados">
        <div>
          <div className="lhead">
            <h2>{items == null ? 'Buscando…' : <><b>{items.length}</b> {items.length === 1 ? 'lugar' : 'lugares'} {uniId === 'me' ? 'cerca de ti' : 'cerca'}</>}</h2>
            <span className="muted">{uni ? uni.name : uniId === 'me' ? 'Tu ubicación' : ''}</span>
          </div>
          {items && items.length === 0 ? (
            <Empty>Aún no hay lugares con esos filtros en esta zona.<br />Prueba ampliar el radio o quitar algún filtro.
              {user?.role === 'student' && <Link className="btn ghost" to="/mis-solicitudes">Avisar a propietarios qué busco</Link>}</Empty>
          ) : (
            <div className="list">{(items || []).map((p, i) => <PropCard key={p.id} p={p} idx={i} hot={hot === p.id} onHover={setHot} fav={favs.has(p.id)} onFav={toggle} />)}</div>
          )}
        </div>
        <div className="mapbox">{center && <SearchMap center={center} radius={f.radius} items={items || []} uni={uni} hot={hot} onHover={setHot} onPick={id => nav(`/inmueble/${id}`)} />}</div>
      </div>
    </>
  );
}
