import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import L from 'leaflet';
import { MapContainer, Marker, useMapEvents } from 'react-leaflet';
import { api, type Amenity, type CostKey, type Photo, type Property, type Transport, type University } from '../api';
import { useAuth } from '../auth';
import { Avatar, RichEditor, RichText, para, richLength } from '../RichText';
import { BaseLayers, FlyTo, PlaceSearch } from '../MapView';
import { COSTS, CONFIRM_DAYS, Cover, EXPIRE_DAYS, Empty, FC, NoPhoto, GARAGE, Icon, STATUS, TRANSPORT, TYPE, WaIcon, availableFrom, daysSinceConfirm, fechaLarga, money, needsConfirm, toast, b, toastError, confirmDialog } from '../ui';

/* ================= Mis inmuebles ================= */
const FILTERS: [string, string][] = [['all', 'Todos'], ['published', 'Publicados'], ['pending', 'En revisión'], ['paused', 'Pausados'], ['rented', 'Alquilados'], ['rejected', 'Rechazados'], ['blocked', 'Bloqueados']];
/** Estados ya aprobados: editar datos sensibles o subir fotos los devuelve a revisión. */
const LIVE = ['published', 'paused', 'rented'];

export function MisInmuebles() {
  const { user } = useAuth();
  const [items, setItems] = useState<Property[] | null>(null);
  const [flt, setFlt] = useState('all');
  const load = () => api<Property[]>('/owner/properties').then(setItems).catch(e => toastError(e.message));
  useEffect(() => { load(); }, []);
  // 409: el equipo cambió el estado mientras tanto (p. ej. lo bloqueó); se recarga para mostrar el actual
  const status = async (p: Property, s: string) => { try { await api(`/owner/properties/${p.id}/status`, { method: 'PATCH', body: { status: s } }); load(); } catch (e: any) { toastError(e.message); if (e.status === 409) load(); } };
  const conVisitas = (p: Property) => p.upcoming_visits ? ` ${p.upcoming_visits === 1 ? 'La visita agendada se cancelará y avisaremos al estudiante.' : `Las ${p.upcoming_visits} visitas agendadas se cancelarán y avisaremos a los estudiantes.`}` : '';
  const alquilado = async (p: Property) => { if (p.upcoming_visits && !(await confirmDialog({ title: '¿Ya se alquiló?', message: `"${p.title}" deja de mostrarse.${conVisitas(p)}`, ok: 'Sí, ya se alquiló' }))) return; status(p, 'rented'); };
  const confirmar = async (p: Property) => { try { await api(`/owner/properties/${p.id}/confirm`, { method: 'POST' }); toast('¡Gracias! Confirmaste que sigue disponible.'); load(); } catch (e: any) { toastError(e.message); } };
  const del = async (p: Property) => { if (!(await confirmDialog({ title: '¿Eliminar este inmueble?', message: `"${p.title}" se borrará con sus fotos. No se puede deshacer.${conVisitas(p)}`, ok: 'Eliminar', danger: true }))) return; await api(`/owner/properties/${p.id}`, { method: 'DELETE' }); toast('Eliminado'); load(); };
  const all = items || [];
  const count = (s: string) => s === 'all' ? all.length : all.filter(p => p.status === s).length;
  const shown = flt === 'all' ? all : all.filter(p => p.status === flt);
  const stale = all.filter(needsConfirm).length;
  return (
    <div className="page">
      <div className="ohead">
        <div>
          <span className="kicker"><Icon n="home" s={14} />Panel del propietario</span>
          <h1>{user?.role === 'admin' ? 'Inmuebles (vista propietario)' : 'Mis inmuebles'}</h1>
          <p className="muted">Administra tus anuncios, revisa en qué estado están y mantenlos al día.</p>
        </div>
        <Link className="btn terra" to="/propietario/publicar"><Icon n="plus" />Publicar un lugar</Link>
      </div>

      {all.length > 0 && <div className="ostats">
        <div className="ostat"><i style={{ background: 'var(--tint-teal)', color: '#1D6E64' }}><Icon n="check" /></i><div><span>Publicados</span><b>{count('published')}</b></div></div>
        <div className="ostat"><i style={{ background: 'var(--tint-sun)', color: '#7A5300' }}><Icon n="bell" /></i><div><span>En revisión</span><b>{count('pending')}</b></div></div>
        <div className="ostat"><i style={{ background: 'var(--tint-lila)', color: '#5B44A8' }}><Icon n="eye" /></i><div><span>Vistas totales</span><b>{all.reduce((a, p) => a + (p.views || 0), 0)}</b></div></div>
        <div className="ostat"><i style={{ background: 'var(--tint-navy)', color: 'var(--navy)' }}><Icon n="key" /></i><div><span>Alquilados</span><b>{count('rented')}</b></div></div>
      </div>}

      {items && items.length === 0 && <div className="onboard">
        <div className="obtxt">
          <span className="obicon"><Icon n="home" s={30} /></span>
          <h2>Publica tu primer lugar</h2>
          <p>Los estudiantes buscan cuarto en el mapa, cerca de su universidad. Tu anuncio queda listo en unos 3 minutos y el equipo de Micueva lo revisa antes de mostrarlo.</p>
          <Link className="btn terra" to="/propietario/publicar"><Icon n="plus" />Publicar mi primer cuarto</Link>
        </div>
        <ol className="obsteps">
          <li><span>1</span><div><b>Datos y precio</b><small>Título, tipo, precio mensual y tu WhatsApp.</small></div></li>
          <li><span>2</span><div><b>Ubicación</b><small>Marca el lugar en el mapa. El estudiante solo ve la zona.</small></div></li>
          <li><span>3</span><div><b>Servicios</b><small>Internet, agua, garaje, mascotas y comodidades.</small></div></li>
          <li><span>4</span><div><b>Fotos</b><small>Sube hasta 10. Con 3 o más recibes más consultas.</small></div></li>
        </ol>
      </div>}

      {stale > 0 && <div className="alert warn"><b>{stale === 1 ? 'Un anuncio está por confirmar.' : `${stale} anuncios están por confirmar.`}</b> Toca <b>Sigue disponible</b> para que los estudiantes sepan que aún se alquila. Si pasan {EXPIRE_DAYS} días sin confirmar, el anuncio se pausa solo.</div>}

      {all.length > 0 && <div className="ofilters">
        {FILTERS.filter(([k]) => k === 'all' || count(k) > 0).map(([k, v]) => <button key={k} type="button" aria-pressed={flt === k} onClick={() => setFlt(k)}>{v}<span>{count(k)}</span></button>)}
      </div>}

      {all.length > 0 && <div className="olist">
        {shown.map(p => (
          <article className="ocard" key={p.id}>
            <Link className="ph" to={`/inmueble/${p.id}`}>
              <Cover p={p} />
              <span className={`status s-${p.status}`}>{STATUS[p.status]}</span>
              <span className="ptag">{money(p.price_month)}<small>/mes</small></span>
            </Link>
            <div className="obody">
              <span className="otype">{TYPE[p.type]}</span>
              <Link to={`/inmueble/${p.id}`}><h3>{p.title}</h3></Link>
              <span className="oaddr"><Icon n="pin" s={15} />{[p.address, p.city].filter(Boolean).join(', ')}</span>
              <div className="ometa">
                <span><Icon n="eye" s={15} />{p.views || 0} vistas</span>
                <span><Icon n="camera" s={15} />{p.photos.length} {p.photos.length === 1 ? 'foto' : 'fotos'}</span>
                {availableFrom(p) && <span><Icon n="cal" s={15} />{availableFrom(p)}</span>}
                {!!p.upcoming_visits && <span><Icon n="cal" s={15} />{p.upcoming_visits} {p.upcoming_visits === 1 ? 'visita' : 'visitas'}</span>}
              </div>
              {p.status === 'rejected' && p.reject_reason && <span className="onote bad">Motivo: {p.reject_reason}. Corrige y guarda para volver a revisión.</span>}
              {p.status === 'blocked' && <span className="onote bad">Bloqueado por el equipo de Micueva{p.reject_reason ? `: ${p.reject_reason}` : ''}. No se muestra a los estudiantes. Escríbenos si crees que es un error.</span>}
              {needsConfirm(p) && <span className="onote">Por confirmar: hace {daysSinceConfirm(p)} días que no confirmas que sigue disponible. Se pausará solo a los {EXPIRE_DAYS} días.</span>}
              {p.status === 'paused' && daysSinceConfirm(p) >= EXPIRE_DAYS && <span className="onote">Si no lo pausaste tú, se pausó solo por no confirmar en {EXPIRE_DAYS} días. Toca <b>Volver a publicar</b> si sigue disponible.</span>}
              {!p.public_zone && p.status !== 'blocked' && <span className="onote">Agrega la <b>zona o barrio</b> en Editar › Ubicación: es lo que ven los estudiantes en lugar de tu dirección.</span>}
              {p.status === 'pending' && <span className="onote">El equipo la revisará pronto.{p.photos.length < 3 ? ' Sube al menos 3 fotos para que se vea mejor.' : ''}</span>}
              {p.status === 'published' && p.photos.length < 3 && <span className="onote">Tip: los anuncios con 3 fotos o más reciben más consultas.</span>}
            </div>
            <div className="ofoot">
              <Link className="btn sm ghost" to={`/propietario/editar/${p.id}`}>Editar</Link>
              {['published', 'paused', 'pending'].includes(p.status) && <Link className="btn sm ghost" to={`/propietario/visitas?inmueble=${p.id}`}>Horario de visitas</Link>}
              {p.status === 'published' && <button className={`btn sm${needsConfirm(p) ? '' : ' ghost'}`} type="button" title={`Confirma cada ${CONFIRM_DAYS} días que el lugar aún se alquila`} onClick={() => confirmar(p)}><Icon n="check" s={15} />Sigue disponible</button>}
              {p.status === 'published' && <button className="btn sm ghost" type="button" onClick={() => status(p, 'paused')}>Pausar</button>}
              {p.status === 'published' && <button className="btn sm ghost" type="button" onClick={() => alquilado(p)}>Ya se alquiló</button>}
              {(p.status === 'paused' || p.status === 'rented') && <button className="btn sm" type="button" onClick={() => status(p, 'published')}>Volver a publicar</button>}
              <button className="btn sm danger icon" type="button" title="Eliminar" aria-label="Eliminar" onClick={() => del(p)}><Icon n="x" s={16} /></button>
            </div>
          </article>
        ))}
      </div>}
    </div>
  );
}

/* ================= Publicar / editar ================= */
/** Gasto mensual en el formulario: '' = no informado, 'inc' = incluido en el precio, dígitos = monto aproximado. */
type Cost = string;
type Form = {
  title: string; description: string; type: Property['type']; price_month: string; deposit: string; address: string; public_zone: string; city: string;
  lat: number | null; lng: number | null; whatsapp: string; garage: Property['garage']; pets_allowed: boolean; internet: Property['internet'];
  water: Property['water']; furnished: boolean; private_bathroom: boolean; gender_policy: Property['gender_policy']; min_months: number; rules: string;
  amenities: number[]; transport: Transport[]; available_from: string;
} & Record<CostKey, Cost>;
// Sin redondear: un importe con decimales (cargado por la API) no cambia solo por abrir y guardar el anuncio
const costIn = (v: number | null | undefined): Cost => v == null ? '' : Number(v) === 0 ? 'inc' : String(Number(v));
const costOut = (c: Cost) => c === '' ? null : c === 'inc' ? 0 : Number(c);
/** Gastos tal como se envían a la API: el agua incluida cuenta 0 y sin internet no hay gasto de internet. */
const costsOut = (f: Form): Record<CostKey, number | null> => ({
  cost_electricity: costOut(f.cost_electricity), cost_water: f.water === 'included' ? 0 : costOut(f.cost_water),
  cost_internet: f.internet === 'none' ? null : costOut(f.cost_internet), cost_fees: costOut(f.cost_fees),
});
/** Transporte tal como se envía (sin filas vacías) y normalizado para comparar sin importar el orden. */
const transportOut = (ts: Transport[]) => ts.filter(t => t.name.trim()).map(t => ({ ...t, name: t.name.trim(), distance_m: t.distance_m || null }));
const transportKey = (ts: Transport[]) => transportOut(ts).map(t => JSON.stringify([t.kind, t.name, t.distance_m])).sort().join('|');
/** Lo que un estafador cambiaría: si cambia en un anuncio aprobado, vuelve a revisión (igual que en la API, owner.ts). */
const sensitiveChanged = (a: Form, z: Form) => {
  const t = (s: string) => s.trim();
  const ll = (n: number | null) => n == null ? '' : n.toFixed(6);
  const ca = costsOut(a), cz = costsOut(z);
  return t(a.title) !== t(z.title) || t(a.description) !== t(z.description) || Number(a.price_month) !== Number(z.price_month)
    || Number(a.deposit || 0) !== Number(z.deposit || 0) || (Object.keys(ca) as CostKey[]).some(k => ca[k] !== cz[k])
    || t(a.address) !== t(z.address) || t(a.public_zone) !== t(z.public_zone) || t(a.city) !== t(z.city) || a.whatsapp.replace(/\D/g, '') !== z.whatsapp.replace(/\D/g, '')
    || t(a.rules) !== t(z.rules) || ll(a.lat) !== ll(z.lat) || ll(a.lng) !== ll(z.lng) || transportKey(a.transport) !== transportKey(z.transport);
};

function CostField({ label, value, onChange }: { label: string; value: Cost; onChange: (c: Cost) => void }) {
  const inc = value === 'inc';
  return <div className="f costf">
    <span>{label}</span>
    <span className="affix"><i>Bs</i><input className="in" inputMode="numeric" placeholder="No sé" disabled={inc} value={inc ? '' : value} onChange={e => onChange(e.target.value.replace(/\D/g, ''))} aria-label={`${label}: monto mensual aproximado`} /></span>
    <label className="inc"><input type="checkbox" checked={inc} onChange={e => onChange(e.target.checked ? 'inc' : '')} />Incluido en el precio</label>
  </div>;
}
const STEPS = ['Datos', 'Ubicación', 'Detalles', 'Fotos'];
const STEP_HINT = ['Título, precio y contacto', 'Dónde está el lugar', 'Servicios y comodidades', 'Imágenes del lugar'];
const STEP_SUB = [
  'Cuéntanos lo básico: qué ofreces, cuánto cuesta y cómo te contactan.',
  'Marca el lugar en el mapa. Los estudiantes solo verán una zona aproximada.',
  'Lo que incluye el lugar. Son los filtros que usan los estudiantes para buscar.',
  'Las fotos son lo primero que miran. Sube buenas fotos con luz natural.',
];
const TIPS = [
  'Un buen título dice el tipo de lugar y una referencia cercana, por ejemplo: "Cuarto amoblado a 5 cuadras de la UMSS".',
  'Usa la capa "Satélite" para encontrar tu casa. Puedes arrastrar el pin hasta el lugar exacto.',
  'Marca con honestidad el internet, el agua y el garaje: evita consultas que no terminan en alquiler.',
  'Pon como portada la foto más luminosa del cuarto. Con 3 fotos o más recibes más consultas.',
];

function PinPicker({ pos, setPos }: { pos: [number, number] | null; setPos: (p: [number, number]) => void }) {
  useMapEvents({ click: e => setPos([e.latlng.lat, e.latlng.lng]) });
  const icon = L.divIcon({ className: 'mc-icon', html: '<span class="pin hot">Aquí</span>', iconSize: [0, 0] });
  return pos ? <Marker position={pos} draggable icon={icon} eventHandlers={{ dragend: e => { const ll = (e.target as L.Marker).getLatLng(); setPos([ll.lat, ll.lng]); } }} /> : null;
}

async function compress(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file;
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) return file;
  const max = 1600, k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(bl => r(bl || file), 'image/jpeg', 0.82));
}

export function Publicar() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [step, setStep] = useState(0);
  const [pid, setPid] = useState<number | null>(id ? Number(id) : null);
  const [unis, setUnis] = useState<University[]>([]);
  const [ams, setAms] = useState<Amenity[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [fly, setFly] = useState<{ p: [number, number]; n: number } | null>(null);
  const [f, setF] = useState<Form>({
    title: '', description: '', type: 'room', price_month: '', deposit: '', address: '', public_zone: '', city: 'Cochabamba', lat: null, lng: null,
    whatsapp: user?.whatsapp || '', garage: 'none', pets_allowed: false, internet: 'shared', water: 'shared', furnished: false, private_bathroom: false,
    gender_policy: 'any', min_months: 6, rules: '', amenities: [], transport: [], available_from: '',
    cost_electricity: '', cost_water: '', cost_internet: '', cost_fees: '',
  });
  // Lo guardado en la base (para avisar si un cambio devuelve el anuncio a revisión)
  const [orig, setOrig] = useState<Form | null>(null);
  const [st, setSt] = useState<{ status: Property['status']; reason?: string | null } | null>(null);
  const isAdmin = user?.role === 'admin';
  const set = (p: Partial<Form>) => setF(x => ({ ...x, ...p }));

  useEffect(() => {
    api<University[]>('/universities').then(setUnis); api<Amenity[]>('/amenities').then(setAms);
    if (id) api<Property>(`/owner/properties/${id}`).then(p => {
      const loaded: Form = { title: p.title, description: p.description || '', type: p.type, price_month: String(Number(p.price_month)), deposit: p.deposit ? String(Number(p.deposit)) : '',
        address: p.address || '', public_zone: p.public_zone || '', city: p.city, lat: Number(p.lat), lng: Number(p.lng), whatsapp: p.whatsapp || '', garage: p.garage, pets_allowed: b(p.pets_allowed),
        internet: p.internet, water: p.water, furnished: b(p.furnished), private_bathroom: b(p.private_bathroom), gender_policy: p.gender_policy, min_months: p.min_months,
        rules: p.rules || '', amenities: p.amenities.map(a => a.id), transport: p.transport.map(t => ({ kind: t.kind, name: t.name, distance_m: t.distance_m })),
        available_from: p.available_from || '',
        cost_electricity: costIn(p.cost_electricity), cost_water: costIn(p.cost_water), cost_internet: costIn(p.cost_internet), cost_fees: costIn(p.cost_fees) };
      setF(loaded); setOrig(loaded); setSt({ status: p.status, reason: p.reject_reason });
      setPhotos(p.photos);
    }).catch(e => setErr(e.message));
  }, [id]);

  const center: [number, number] = f.lat != null && f.lng != null ? [f.lat, f.lng] : unis.find(u => u.city === f.city) ? [unis.find(u => u.city === f.city)!.lat, unis.find(u => u.city === f.city)!.lng] : [-17.3895, -66.1568];

  const check = (s: number) => {
    if (s === 0) {
      if (f.title.trim().length < 5) return 'Escribe un título de al menos 5 letras.';
      if (!Number(f.price_month)) return 'Indica el precio mensual.';
      if (f.whatsapp.replace(/\D/g, '').length < 8) return 'Indica tu WhatsApp con código de país (591…).';
    }
    if (s === 1) {
      if (f.public_zone.trim().length < 3) return 'Escribe la zona o barrio que verán los estudiantes.';
      if (f.address.trim().length < 3) return 'Escribe la dirección exacta (solo la ve el equipo).';
      if (f.lat == null) return 'Marca en el mapa dónde está el inmueble (toca el mapa).';
    }
    return '';
  };
  const next = () => { const e = check(step); setErr(e); if (!e) setStep(step + 1); };

  const save = async () => {
    for (const s of [0, 1]) { const e = check(s); if (e) { setErr(e); setStep(s); return; } }
    // Aviso antes de guardar: en un anuncio aprobado, cambiar contacto, textos, ubicación, precio o gastos lo devuelve a revisión
    if (pid && orig && st && !isAdmin && LIVE.includes(st.status) && sensitiveChanged(orig, f)
      && !(await confirmDialog({ title: 'Estos cambios pasan por revisión', message: 'Cambiaste el título, la descripción, el precio, la garantía, los gastos, la dirección, la zona, la ciudad, el WhatsApp, las reglas o el transporte. El anuncio dejará de mostrarse hasta que el equipo de Micueva lo apruebe (suele ser rápido).', ok: 'Guardar y enviar a revisión' }))) return;
    setBusy(true); setErr('');
    const body = { ...f, price_month: Number(f.price_month), deposit: f.deposit ? Number(f.deposit) : null, description: f.description || null, rules: f.rules || null,
      available_from: f.available_from || null, ...costsOut(f), transport: transportOut(f.transport) };
    try {
      if (pid) {
        const r = await api<{ status: Property['status'] }>(`/owner/properties/${pid}`, { method: 'PUT', body });
        toast(r.status === 'pending' ? 'Guardado. Quedó en revisión.' : 'Cambios guardados');
        setSt(s => ({ status: r.status, reason: r.status === 'pending' ? null : s?.reason })); setOrig(f);
      } else { const r = await api<{ id: number }>('/owner/properties', { body }); setPid(r.id); setSt({ status: 'pending' }); setOrig(f); toast('¡Listo! Ahora sube las fotos.'); }
      setStep(3);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const upload = async (files: FileList | null) => {
    if (!files?.length || !pid) return;
    if (photos.length + files.length > 10) return toast('Máximo 10 fotos.');
    const review = !isAdmin && !!st && LIVE.includes(st.status);
    if (review && !(await confirmDialog({ title: 'Las fotos nuevas pasan por revisión', message: 'El anuncio dejará de mostrarse hasta que el equipo de Micueva revise las fotos nuevas.', ok: 'Subir fotos' }))) {
      if (fileRef.current) fileRef.current.value = ''; return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      for (const file of Array.from(files)) { const bl = await compress(file); fd.append('photos', bl, file.name.replace(/\.\w+$/, '') + '.jpg'); }
      setPhotos(await api<Photo[]>(`/owner/properties/${pid}/photos`, { form: fd }));
      if (review) { setSt({ status: 'pending' }); toast('Fotos subidas. El anuncio quedó en revisión.'); }
    } catch (e: any) { toastError(e.message); } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  };
  const delPhoto = async (ph: Photo) => { await api(`/owner/photos/${ph.id}`, { method: 'DELETE' }); setPhotos(photos.filter(x => x.id !== ph.id)); };
  const cover = async (ph: Photo) => { await api(`/owner/properties/${pid}/cover`, { method: 'PATCH', body: { photoId: ph.id } }); setPhotos([ph, ...photos.filter(x => x.id !== ph.id)]); toast('Foto de portada actualizada'); };

  const tg = (k: keyof Form, label: string, icon: string, st: any) => (
    <button type="button" style={st} aria-pressed={!!f[k]} onClick={() => set({ [k]: !f[k] } as any)}><span className="dot"><Icon n={icon} /></span><span>{label}</span><span className="sw" /></button>
  );

  return (
    <div className="page pub">
      <Link className="back" to="/propietario"><Icon n="left" s={16} />Mis inmuebles</Link>
      <div className="pubhead">
        <span className="kicker">Paso {step + 1} de {STEPS.length}</span>
        <h1>{id ? 'Editar inmueble' : 'Publicar un lugar'}</h1>
        <p className="muted">{STEP_SUB[step]}</p>
      </div>
      {st?.status === 'blocked' && <div className="err">Este anuncio fue <b>bloqueado por el equipo de Micueva</b>{st.reason ? `: ${st.reason}` : ''}. Puedes corregirlo, pero solo el equipo puede volver a publicarlo.</div>}
      {st && LIVE.includes(st.status) && !isAdmin && <p className="note" style={{ margin: 0 }}><Icon n="shield" s={14} /> Anuncio aprobado: si cambias el título, la descripción, el precio, la garantía, los gastos, la ubicación, el WhatsApp, las reglas, el transporte o subes fotos, vuelve a revisión.</p>}
      <ol className="stepper">{STEPS.map((s, i) => {
        const can = i < 3 || !!pid;
        return <li key={s} className={i < step ? 'done' : i === step ? 'cur' : ''}>
          <button type="button" disabled={!can} onClick={() => can && setStep(i)}>
            <span className="num">{i < step ? <Icon n="check" s={16} w={2.6} /> : i + 1}</span>
            <span className="lbl"><b>{s}</b><small>{STEP_HINT[i]}</small></span>
          </button>
        </li>;
      })}</ol>
      <div className="pubgrid">
      <div className="pubcard">
      <div className="form">
        {step === 0 && <>
          <label className="f">Título del anuncio<small>Ej.: Cuarto amoblado a 5 cuadras de la UMSS</small><input className="in" maxLength={140} value={f.title} onChange={e => set({ title: e.target.value })} /></label>
          <div className="grid2">
            <label className="f">Tipo<select value={f.type} onChange={e => set({ type: e.target.value as any })}>{Object.entries(TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="f">Precio mensual<span className="affix"><i>Bs</i><input className="in" inputMode="numeric" placeholder="800" value={f.price_month} onChange={e => set({ price_month: e.target.value.replace(/\D/g, '') })} /></span></label>
            <label className="f"><span>Garantía <small>(opcional)</small></span><span className="affix"><i>Bs</i><input className="in" inputMode="numeric" value={f.deposit} onChange={e => set({ deposit: e.target.value.replace(/\D/g, '') })} /></span></label>
            <label className="f">WhatsApp de contacto<small>Con código de país: 591…</small><span className="affix wa"><i><WaIcon s={18} /></i><input className="in" inputMode="tel" value={f.whatsapp} onChange={e => set({ whatsapp: e.target.value })} /></span></label>
          </div>
          <label className="f">Descripción<textarea className="in" maxLength={3000} value={f.description} onChange={e => set({ description: e.target.value })} placeholder="Cuenta cómo es el lugar, qué incluye y qué hay cerca." /></label>
        </>}
        {step === 1 && <>
          <div className="grid2">
            <label className="f">Ciudad<select value={f.city} onChange={e => set({ city: e.target.value })}>{[...new Set([...unis.map(u => u.city), f.city])].map(c => <option key={c}>{c}</option>)}</select></label>
            <label className="f">Zona o barrio (público)<small>Es lo único que ven los estudiantes. Ej.: Queru Queru, cerca de la Plaza Colón</small><input className="in" maxLength={120} value={f.public_zone} onChange={e => set({ public_zone: e.target.value })} placeholder="Zona o barrio" /></label>
          </div>
          <label className="f">Dirección exacta (privada)<small>No se publica: la ve solo el equipo de Micueva. Al estudiante se la das tú por WhatsApp.</small><input className="in" maxLength={200} value={f.address} onChange={e => set({ address: e.target.value })} placeholder="Calle, número" /></label>
          <div className="f"><span style={{ fontWeight: 600, fontSize: 14 }}>Buscar en el mapa</span>
            <PlaceSearch near={center} city={f.city} onPick={pl => {
              const zone = !f.public_zone.trim() && ['suburb', 'neighbourhood', 'quarter'].includes(pl.kind) ? { public_zone: pl.name } : {};
              set({ lat: pl.p[0], lng: pl.p[1], ...zone, ...(f.address.trim() ? {} : { address: [pl.name, pl.detail.split(',')[0]].filter(Boolean).join(', ') }) }); setFly({ p: pl.p, n: Date.now() });
            }} />
            <small className="note">Escribe el barrio, la calle o un lugar conocido (ej.: “Los Cedros”, “Plaza Colón”, “UMSS”). Luego ajusta el pin arrastrándolo.</small>
          </div>
          <p className="hint"><Icon n="pin" s={16} />Toca el mapa para marcar el lugar y arrastra el pin para ajustarlo. {f.lat != null ? <b>Ubicación marcada ✓</b> : <b>Aún no marcaste el lugar.</b>}</p>
          <div className="pinmap" style={{ height: 420 }}>
            <MapContainer center={center} zoom={f.lat != null ? 17 : 14} style={{ height: '100%' }}>
              <BaseLayers /><FlyTo to={fly} /><PinPicker pos={f.lat != null && f.lng != null ? [f.lat, f.lng] : null} setPos={([lat, lng]) => set({ lat, lng })} />
            </MapContainer>
          </div>
          <button className="btn ghost" type="button" style={{ alignSelf: 'flex-start' }} onClick={() => navigator.geolocation?.getCurrentPosition(p => set({ lat: p.coords.latitude, lng: p.coords.longitude }), () => toast('No pudimos obtener tu ubicación.'))}><Icon n="pin" />Estoy en el lugar: usar mi ubicación</button>
        </>}
        {step === 2 && <>
          <h3 className="fsec"><Icon n="shield" s={18} />Servicios y condiciones</h3>
          <div className="toggles">
            {tg('pets_allowed', 'Acepta mascotas', 'paw', FC.pets)}{tg('furnished', 'Amoblado', 'sofa', FC.furnished)}{tg('private_bathroom', 'Baño privado', 'bath', FC.bathroom)}
          </div>
          <div className="grid2">
            <label className="f">Garaje<select value={f.garage} onChange={e => set({ garage: e.target.value as any })}>{Object.entries(GARAGE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="f">Internet<select value={f.internet} onChange={e => set({ internet: e.target.value as any })}><option value="none">No tiene</option><option value="own">Propio (solo para este cuarto)</option><option value="shared">Compartido</option></select></label>
            <label className="f">Agua<select value={f.water} onChange={e => set({ water: e.target.value as any })}><option value="own">Medidor propio</option><option value="shared">Compartida (se divide)</option><option value="included">Incluida en el precio</option></select></label>
            <label className="f">Para<select value={f.gender_policy} onChange={e => set({ gender_policy: e.target.value as any })}><option value="any">Mixto</option><option value="women">Solo mujeres</option><option value="men">Solo varones</option></select></label>
            <label className="f">Contrato mínimo (meses)<input className="in" type="number" min={1} max={60} value={f.min_months} onChange={e => set({ min_months: Number(e.target.value) || 1 })} /></label>
          </div>
          <h3 className="fsec"><Icon n="sofa" s={18} />Comodidades</h3>
          <div className="seg">{ams.map(a => <button key={a.id} type="button" aria-pressed={f.amenities.includes(a.id)} onClick={() => set({ amenities: f.amenities.includes(a.id) ? f.amenities.filter(x => x !== a.id) : [...f.amenities, a.id] })}>{a.name}</button>)}</div>
          <h3 className="fsec"><Icon n="bus" s={18} />Transporte cercano</h3>
          {f.transport.map((t, i) => (
            <div className="grid2" key={i} style={{ alignItems: 'end' }}>
              <label className="f">Tipo<select value={t.kind} onChange={e => set({ transport: f.transport.map((x, j) => j === i ? { ...x, kind: e.target.value as any } : x) })}>{Object.entries(TRANSPORT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="f">Línea o nombre<input className="in" value={t.name} onChange={e => set({ transport: f.transport.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} placeholder="Línea 102" /></label>
              <label className="f">A cuántos metros<input className="in" inputMode="numeric" value={t.distance_m ?? ''} onChange={e => set({ transport: f.transport.map((x, j) => j === i ? { ...x, distance_m: Number(e.target.value.replace(/\D/g, '')) || null } : x) })} /></label>
              <button className="btn sm danger" type="button" onClick={() => set({ transport: f.transport.filter((_, j) => j !== i) })}>Quitar</button>
            </div>
          ))}
          {f.transport.length < 10 && <button className="btn ghost" type="button" style={{ alignSelf: 'flex-start' }} onClick={() => set({ transport: [...f.transport, { kind: 'minibus', name: '', distance_m: null }] })}><Icon n="plus" />Agregar línea</button>}
          <label className="f">Reglas de la casa (opcional)<textarea className="in" maxLength={2000} value={f.rules} onChange={e => set({ rules: e.target.value })} placeholder="Horarios, visitas, limpieza…" /></label>
          <h3 className="fsec"><Icon n="cal" s={18} />Disponibilidad</h3>
          <label className="f">Disponible desde<small>Déjalo vacío si ya se puede ocupar. Sirve para que te encuentren quienes buscan para el próximo semestre.</small>
            <input className="in" type="date" style={{ maxWidth: 220 }} value={f.available_from} onChange={e => set({ available_from: e.target.value })} /></label>
          <h3 className="fsec"><Icon n="wallet" s={18} />Gastos mensuales aproximados</h3>
          <p className="note" style={{ margin: 0 }}>Opcional, pero ayuda mucho: el estudiante ve el costo total del mes. Marca “Incluido” si ya está en el alquiler o deja vacío si no sabes.</p>
          <div className="grid2">
            {COSTS.filter(([k]) => !(k === 'cost_water' && f.water === 'included') && !(k === 'cost_internet' && f.internet === 'none')).map(([k, label]) =>
              <CostField key={k} label={label} value={f[k]} onChange={v => set({ [k]: v } as Partial<Form>)} />)}
          </div>
        </>}
        {step === 3 && <>
          {!pid ? <div className="err">Primero guarda los datos del inmueble.</div> : <>
            <label className="drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); upload(e.dataTransfer.files); }}>
              <Icon n="camera" s={36} /><b>{busy ? 'Subiendo…' : 'Toca para subir fotos o arrástralas aquí'}</b><span className="note">Hasta 10 fotos (JPG, PNG o WEBP). Las reducimos para que carguen rápido.</span>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={e => upload(e.target.files)} />
            </label>
            <div className="thumbs">{photos.map((ph, i) => (
              <div className="thumb" key={ph.id}><img src={ph.url} alt="" />{i === 0 && <span className="cov">Portada</span>}
                <div className="acts">{i > 0 && <button type="button" onClick={() => cover(ph)}>Portada</button>}<button type="button" onClick={() => delPhoto(ph)}>Quitar</button></div></div>
            ))}</div>
            <div className="ok">{st?.status === 'pending' ? 'Tu inmueble está en revisión. El equipo de Micueva lo aprobará pronto y aparecerá en el mapa.' : 'Cambios guardados.'}</div>
            {!isAdmin && st && LIVE.includes(st.status) && <p className="note">Si subes fotos nuevas, el anuncio vuelve a revisión hasta que el equipo las apruebe.</p>}
          </>}
        </>}
        {err && <div className="err">{err}</div>}
      </div>
        <div className="pubacts">
          {step > 0 && step < 3 && <button className="btn ghost" type="button" onClick={() => setStep(step - 1)}><Icon n="left" s={16} />Atrás</button>}
          <span style={{ flex: 1 }} />
          {step < 2 && pid && <button className="btn ghost" type="button" disabled={busy} onClick={save}>Guardar cambios</button>}
          {step < 2 && <button className="btn" type="button" onClick={next}>Siguiente<Icon n="right" s={16} /></button>}
          {step === 2 && <button className="btn terra" type="button" disabled={busy} onClick={save}>{busy ? 'Guardando…' : pid ? 'Guardar cambios' : 'Guardar y subir fotos'}</button>}
          {step === 3 && <button className="btn" type="button" onClick={() => nav('/propietario')}>Terminar<Icon n="check" s={16} /></button>}
        </div>
      </div>
      <aside className="pubside">
        <span className="kicker">Vista previa</span>
        <div className="card preview">
          <div className="ph">{photos[0] ? <img src={photos[0].url} alt="" /> : <NoPhoto />}
            {Number(f.price_month) > 0 && <span className="ptag">{money(f.price_month)}<small>/mes</small></span>}</div>
          <div className="cbody">
            <h3>{f.title.trim() || 'El título de tu anuncio'}</h3>
            <div className="meta"><span><Icon n="home" s={15} />{TYPE[f.type]}</span><span><Icon n="pin" s={15} />{[f.public_zone.trim(), f.city].filter(Boolean).join(', ')}</span></div>
            <div className="tags">
              {f.garage !== 'none' && <span className="tag"><Icon n="car" s={15} />Garaje</span>}
              {f.pets_allowed && <span className="tag"><Icon n="paw" s={15} />Mascotas</span>}
              {f.internet !== 'none' && <span className="tag"><Icon n="wifi" s={15} />Internet</span>}
              {f.furnished && <span className="tag"><Icon n="sofa" s={15} />Amoblado</span>}
              {f.private_bathroom && <span className="tag"><Icon n="bath" s={15} />Baño privado</span>}
            </div>
          </div>
        </div>
        <div className="tipbox"><b><Icon n="bolt" s={16} />Consejo</b><p>{TIPS[step]}</p></div>
      </aside>
      </div>
    </div>
  );
}

/* ================= Estudiantes que buscan algo como lo tuyo ================= */
export function Coincidencias() {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { api<any[]>('/owner/matching-requests').then(setRows).catch(e => toastError(e.message)); }, []);
  return (
    <div className="page">
      <h1>Estudiantes interesados</h1>
      <p className="muted" style={{ margin: 0 }}>Pedidos de estudiantes que coinciden con tus inmuebles publicados (precio, tipo, zona y servicios).</p>
      {rows && rows.length === 0 && <Empty icon="bell">Por ahora no hay pedidos que coincidan. Vuelve pronto.</Empty>}
      {(rows || []).map((r, i) => {
        const msg = `Hola ${r.student_name.split(' ')[0]}, vi en Micueva que buscas lugar. Tengo "${r.property_title}" que coincide con lo que necesitas: ${location.origin}/inmueble/${r.property_id}`;
        return (
          <div className="lrow" key={i}>
            <span className="av">{r.student_name[0]}</span>
            <div className="grow"><b>{r.student_name}</b>
              <span className="muted">{r.type ? TYPE[r.type as keyof typeof TYPE] : 'Cualquier tipo'}{r.max_price ? ` hasta ${money(r.max_price)}` : ''}{r.university_name ? ` · cerca de ${r.university_name}` : ''}
                {r.move_by ? ` · se muda antes del ${fechaLarga(r.move_by)}` : ''}{r.max_months ? ` · contrato de hasta ${r.max_months} ${r.max_months === 1 ? 'mes' : 'meses'}` : ''}</span>
              {r.notes && <span className="note">“{r.notes}”</span>}
              <span className="note">Coincide con: <Link to={`/inmueble/${r.property_id}`}>{r.property_title}</Link></span></div>
            {r.student_whatsapp ? <a className="btn sm wa" href={`https://wa.me/${r.student_whatsapp}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener"><WaIcon s={18} />Escribir</a>
              : <span className="note">Sin WhatsApp en su perfil</span>}
          </div>
        );
      })}
    </div>
  );
}

const fechaC = (d: string) => new Date(d).toLocaleString('es-BO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const SUGERENCIAS = [
  '¡Hola! Gracias por escribir. Sí, el inmueble sigue disponible.',
  'Con gusto te lo muestro. ¿Qué día y a qué hora te queda bien para visitarlo?',
  'Cualquier otra duda, escríbeme con confianza.',
];

export function Consultas() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const load = () => api<any[]>('/owner/inquiries').then(setRows).catch(e => toastError(e.message));
  useEffect(() => { load(); }, []);
  const reply = async (id: number, name: string) => {
    setBusy(id);
    try { await api(`/owner/inquiries/${id}/reply`, { body: { reply: draft[id] || '' } }); toast(`¡Listo! ${name} ya puede ver tu respuesta.`); setDraft(d => ({ ...d, [id]: '' })); await load(); }
    catch (e: any) { toastError(e.message); } finally { setBusy(null); }
  };
  const open = (rows || []).filter(r => !r.reply).length;
  return (
    <div className="page">
      <h1>Consultas de estudiantes</h1>
      <p className="muted" style={{ marginTop: -8 }}>{open
        ? `${open === 1 ? 'Hay 1 estudiante esperando' : `Hay ${open} estudiantes esperando`} tu respuesta. Una respuesta pronta y cordial suele terminar en una visita.`
        : rows && rows.length ? '¡Estás al día! Ya respondiste todas tus consultas.' : 'Aquí conversas con los estudiantes interesados en tus inmuebles.'}</p>
      {rows && rows.length === 0 && <Empty icon="chat">Todavía no tienes consultas. Apenas un estudiante te escriba por alguno de tus inmuebles, la verás aquí.</Empty>}
      {(rows || []).map(r => {
        const first = (r.student_name || 'El estudiante').split(' ')[0];
        const n = richLength(draft[r.id] || '');
        return (
          <section className="cv" key={r.id}>
            <header className="cvhead">
              <div className="cvwho"><Avatar name={r.student_name} kind="student" />
                <div><b>{r.student_name}</b><span>{r.university_name ? `${r.university_name} · ` : ''}{fechaC(r.created_at)}</span></div></div>
              {r.reply ? <span className="answered"><Icon n="check" s={14} />Respondida</span> : <span className="pending">Espera tu respuesta</span>}
            </header>
            <div className="cvctx"><Icon n="home" s={15} /><span>Pregunta por <Link to={`/inmueble/${r.property_id}`}><b>{r.property_title}</b></Link>{r.compared_with > 1 ? ` · también consultó por ${r.compared_with - 1} ${r.compared_with - 1 === 1 ? 'inmueble más' : 'inmuebles más'}` : ''}</span></div>
            <div className="cvbody">
              <div className="cvrow"><div className="cvbub them"><small>{first} escribió</small><RichText html={r.message} /></div></div>
              {r.reply
                ? <div className="cvrow me"><div className="cvbub me"><small>Tu respuesta · {fechaC(r.replied_at)}</small><RichText html={r.reply} /></div></div>
                : <div className="cvreply">
                    <div className="cvsug"><span>Para empezar:</span>
                      {SUGERENCIAS.map(t => <button key={t} type="button" onClick={() => setDraft(d => ({ ...d, [r.id]: (d[r.id] || '') + para(t) }))}>{t}</button>)}
                    </div>
                    <RichEditor label={`Tu respuesta para ${first}`} placeholder={`Escríbele a ${first}. Puedes resaltar lo importante o armar una lista.`}
                      maxLength={1500} value={draft[r.id] || ''} onChange={h => setDraft(d => ({ ...d, [r.id]: h }))} />
                    <div className="cvsend"><span className="note">{first} verá tu respuesta en su cuenta.</span>
                      <button className="btn" type="button" disabled={busy === r.id || n < 2 || n > 1500} onClick={() => reply(r.id, first)}><Icon n="send" s={18} />{busy === r.id ? 'Enviando…' : 'Enviar respuesta'}</button></div>
                  </div>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
