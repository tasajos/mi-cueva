import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { api, type Property } from '../api';
import { useAuth } from '../auth';
import { Empty, Icon, WaIcon, confirmDialog, promptDialog, toast, toastError } from '../ui';

/* Las horas llegan como 'AAAA-MM-DDTHH:MM' en hora de Bolivia. Se leen como texto y nunca se convierten:
   un estudiante que mira desde otra zona horaria debe ver la hora del lugar. */
const day = (at: string) => { const [y, m, d] = at.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const hora = (at: string) => at.slice(11, 16);
const fmt = (at: string, o: Intl.DateTimeFormatOptions) => day(at).toLocaleDateString('es-BO', o).replace('.', '');
const cuando = (at: string) => `${fmt(at, { weekday: 'long', day: 'numeric', month: 'long' })}, ${hora(at)}`;

/* ================= Ficha: elegir un turno ================= */
export function AgendarVisita({ p }: { p: Property }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  const [d, setD] = useState<{ slots: string[]; mine: { id: number; at: string } | null } | null>(null);
  const [date, setDate] = useState('');
  const [at, setAt] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api(`/properties/${p.id}/visit-slots`).then(r => { setD(r); setAt(''); }).catch(() => setD(null));
  useEffect(() => { if (ready) load(); }, [p.id, ready, user?.id]); // eslint-disable-line
  const days = useMemo(() => [...new Set((d?.slots || []).map(s => s.slice(0, 10)))], [d]);
  if (!d || (user && user.role !== 'student')) return null;
  if (d.mine) return (
    <div className="agenda"><h3><Icon n="cal" s={17} />Tu visita</h3>
      <div className="mine"><b>{cuando(d.mine.at)}</b> (hora de Bolivia)</div>
      <Link className="btn sm ghost" to="/mis-visitas">Ver o cancelar mi visita</Link></div>
  );
  if (!days.length) return null; // el propietario no publicó horarios: queda el contacto por WhatsApp
  const cur = days.includes(date) ? date : days[0];
  const book = async () => {
    setBusy(true);
    try { await api('/student/visits', { body: { property_id: p.id, at } }); toast(`Visita agendada para el ${cuando(at)}. Pide la dirección exacta por WhatsApp.`); await load(); }
    catch (e: any) { toastError(e.message); if (e.status === 409) load(); } finally { setBusy(false); }
  };
  return (
    <div className="agenda"><h3><Icon n="cal" s={17} />Agenda una visita</h3>
      <div className="days">{days.map(x => <button key={x} type="button" className="day" aria-pressed={x === cur} onClick={() => { setDate(x); setAt(''); }}>
        <span>{fmt(x, { weekday: 'short' })}</span><b>{day(x).getDate()}</b><span>{fmt(x, { month: 'short' })}</span></button>)}</div>
      <div className="times">{d.slots.filter(s => s.startsWith(cur)).map(s => <button key={s} type="button" aria-pressed={at === s} onClick={() => setAt(s)}>{hora(s)}</button>)}</div>
      {user
        ? <button className="btn" type="button" disabled={!at || busy} onClick={book}>{busy ? 'Agendando…' : at ? `Agendar a las ${hora(at)}` : 'Elige una hora'}</button>
        : <Link className="btn" to={`/ingresar?volver=${encodeURIComponent(loc.pathname)}`}>Ingresa para agendar</Link>}
      <span className="note">Dura unos 30 minutos, en hora de Bolivia. El propietario verá tu nombre, tu universidad y tu WhatsApp.</span>
    </div>
  );
}

/* ================= Listas ================= */
interface Visit { id: number; property_id: number | null; property_title: string; at: string; status: 'booked' | 'cancelled'; cancelled_by: 'student' | 'owner' | 'team' | null; cancel_reason: string | null; upcoming: number; seen: number; cover: string | null; whatsapp: string | null; owner_name?: string; student_name?: string; university_name?: string | null; public_zone?: string | null; city?: string | null }

function useVisits(url: string) {
  const [rows, setRows] = useState<Visit[] | null>(null);
  const load = () => api<Visit[]>(url).then(r => {
    setRows(r);
    const ids = (s: string) => r.filter(v => !v.seen && v.status === s).map(v => v.id);
    const booked = ids('booked'), cancelled = ids('cancelled');
    if (booked.length || cancelled.length) api('/visits/seen', { body: { booked, cancelled } }).catch(() => {});
  }).catch(e => toastError(e.message));
  useEffect(() => { load(); }, []); // eslint-disable-line
  const all = rows || [];
  return { rows, load, next: all.filter(v => v.upcoming && v.status === 'booked').reverse(), rest: all.filter(v => !(v.upcoming && v.status === 'booked')) };
}

function Row({ v, mine, onCancel }: { v: Visit; mine: 'student' | 'owner'; onCancel?: () => void }) {
  const who = v.cancelled_by === 'team' ? 'el equipo de Micueva' : v.cancelled_by === mine ? 'ti' : v.cancelled_by === 'owner' ? 'el propietario' : 'el estudiante';
  const active = !!v.upcoming && v.status === 'booked';
  const msg = mine === 'student'
    ? `Hola, agendé en Micueva una visita a "${v.property_title}" para el ${cuando(v.at)}. ¿Me pasas la dirección exacta, por favor?`
    : `Hola ${(v.student_name || '').split(' ')[0]}, te escribo por tu visita a "${v.property_title}" del ${cuando(v.at)}.`;
  return (
    <div className={`lrow${active ? '' : ' off'}`}>
      <span className="vdate">{fmt(v.at, { weekday: 'short' })}<b>{day(v.at).getDate()}</b>{fmt(v.at, { month: 'short' })}</span>
      <div className="grow">
        <b>{hora(v.at)} · {v.property_id ? <Link to={`/inmueble/${v.property_id}`}>{v.property_title}</Link> : v.property_title}{!v.seen && <span className="badge">Nuevo</span>}</b>
        <span className="muted">{mine === 'student' ? `Con ${v.owner_name}${v.public_zone ? ` · ${[v.public_zone, v.city].filter(Boolean).join(', ')}` : ''}` : `${v.student_name}${v.university_name ? ` · ${v.university_name}` : ''}`}</span>
        {v.status === 'cancelled' && <span className="note">Cancelada por {who}{v.cancel_reason ? `: ${v.cancel_reason}` : '.'}</span>}
        {active && mine === 'owner' && !v.whatsapp && <span className="note">Este estudiante no puso su WhatsApp.</span>}
      </div>
      {v.status === 'cancelled' ? <span className="status s-rejected">Cancelada</span> : active ? <span className="status s-published">Agendada</span> : <span className="status s-paused">Pasada</span>}
      {active ? <div className="acts">
        {v.whatsapp && <a className="btn sm wa" href={`https://wa.me/${v.whatsapp}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener"><WaIcon s={18} />Escribir</a>}
        <button className="btn sm danger" type="button" onClick={onCancel}>Cancelar visita</button>
      </div> : null}
    </div>
  );
}

function Lists({ s, mine, cancel, empty }: { s: ReturnType<typeof useVisits>; mine: 'student' | 'owner'; cancel: (v: Visit) => void; empty: React.ReactNode }) {
  if (!s.rows) return null;
  return <>
    {s.next.length ? s.next.map(v => <Row key={v.id} v={v} mine={mine} onCancel={() => cancel(v)} />) : <Empty icon="cal">{empty}</Empty>}
    {s.rest.length > 0 && <><h2 style={{ fontSize: 19 }}>Pasadas y canceladas</h2>{s.rest.map(v => <Row key={v.id} v={v} mine={mine} />)}</>}
  </>;
}

export function MisVisitas() {
  const s = useVisits('/student/visits');
  const cancel = async (v: Visit) => {
    if (!(await confirmDialog({ title: '¿Cancelar la visita?', message: `"${v.property_title}", ${cuando(v.at)}. El propietario lo verá en su cuenta.`, ok: 'Sí, cancelar', danger: true }))) return;
    try { await api(`/student/visits/${v.id}/cancel`, { method: 'POST' }); toast('Visita cancelada.'); } catch (e: any) { toastError(e.message); }
    s.load();
  };
  return (
    <div className="page">
      <h1>Mis visitas</h1>
      <p className="muted" style={{ marginTop: -8 }}>Las horas son de Bolivia. Pide la dirección exacta por WhatsApp y no pagues nada antes de conocer el lugar.</p>
      <Lists s={s} mine="student" cancel={cancel} empty={<>No tienes visitas pendientes. En la ficha de cada lugar puedes elegir un horario, si el propietario los publicó.<Link className="btn" to="/">Buscar cuartos</Link></>} />
    </div>
  );
}

/* ================= Propietario ================= */
interface Hours { weekday: number; start_min: number; end_min: number }
const WEEK: [number, string, string][] = [[1, 'Lun', 'Lunes'], [2, 'Mar', 'Martes'], [3, 'Mié', 'Miércoles'], [4, 'Jue', 'Jueves'], [5, 'Vie', 'Viernes'], [6, 'Sáb', 'Sábado'], [0, 'Dom', 'Domingo']];
const TIMES = Array.from({ length: 33 }, (_, i) => 360 + i * 30); // 06:00 a 22:00, igual que la API
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

function Horario({ id }: { id: number }) {
  const [hs, setHs] = useState<Hours[] | null>(null);
  const [days, setDays] = useState<number[]>([]);
  const [from, setFrom] = useState(15 * 60);
  const [to, setTo] = useState(18 * 60);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true; setHs(null);
    api<Hours[]>(`/owner/properties/${id}/visit-hours`).then(r => { if (alive) setHs(r); }).catch(e => toastError(e.message));
    return () => { alive = false; };
  }, [id]);
  if (!hs) return <p className="muted">Cargando…</p>;
  const save = async (next: Hours[], ok: string) => {
    setBusy(true);
    try { setHs(await api<Hours[]>(`/owner/properties/${id}/visit-hours`, { method: 'PUT', body: { hours: next } })); toast(ok); return true; }
    catch (e: any) { toastError(e.message); return false; } finally { setBusy(false); }
  };
  const add = async () => { if (await save([...hs, ...days.map(weekday => ({ weekday, start_min: from, end_min: to }))], 'Horario guardado. Los estudiantes ya pueden agendar.')) setDays([]); };
  return <>
    <div className="vdays" role="group" aria-label="Días">{WEEK.map(([k, s, l]) => <button key={k} type="button" aria-label={l} aria-pressed={days.includes(k)} onClick={() => setDays(x => x.includes(k) ? x.filter(y => y !== k) : [...x, k])}>{s}</button>)}</div>
    <div className="vform">
      <label className="f">Desde<select value={from} onChange={e => { const v = Number(e.target.value); setFrom(v); if (to <= v) setTo(v + 30); }}>{TIMES.slice(0, -1).map(m => <option key={m} value={m}>{hm(m)}</option>)}</select></label>
      <label className="f">Hasta<select value={to} onChange={e => setTo(Number(e.target.value))}>{TIMES.filter(m => m > from).map(m => <option key={m} value={m}>{hm(m)}</option>)}</select></label>
      <button className="btn" type="button" disabled={!days.length || busy} onClick={add}><Icon n="plus" s={16} />{days.length ? 'Agregar horario' : 'Elige los días'}</button>
    </div>
    {hs.length === 0 ? <p className="note" style={{ margin: 0 }}>Todavía no hay horarios: los estudiantes no pueden agendar visitas a este lugar.</p>
      : <div className="vweek">{WEEK.filter(([k]) => hs.some(h => h.weekday === k)).map(([k, , l]) => <div key={k}><b>{l}</b>
        {hs.filter(h => h.weekday === k).map(h => <span className="vrange" key={h.start_min}>{hm(h.start_min)} a {hm(h.end_min)}
          <button type="button" disabled={busy} aria-label={`Quitar ${l} de ${hm(h.start_min)} a ${hm(h.end_min)}`} onClick={() => save(hs.filter(x => x !== h), 'Horario quitado. Las visitas ya agendadas se mantienen.')}><Icon n="x" s={14} /></button></span>)}</div>)}</div>}
  </>;
}

export function VisitasPropietario() {
  const s = useVisits('/owner/visits');
  const [sp, setSp] = useSearchParams();
  const [props, setProps] = useState<Property[] | null>(null);
  useEffect(() => { api<Property[]>('/owner/properties').then(setProps).catch(e => toastError(e.message)); }, []);
  const list = (props || []).filter(p => ['published', 'paused', 'pending'].includes(p.status));
  const cur = list.find(p => p.id === Number(sp.get('inmueble'))) || list[0];
  const cancel = async (v: Visit) => {
    const reason = await promptDialog({ title: 'Cancelar la visita', message: `${v.student_name}, ${cuando(v.at)}. Escribe el motivo: lo verá el estudiante.`, ok: 'Cancelar visita', placeholder: 'Ej.: tuve un imprevisto, elige otro horario por favor' });
    if (!reason) return;
    try { await api(`/owner/visits/${v.id}/cancel`, { body: { reason } }); toast('Visita cancelada. El estudiante lo verá en su cuenta.'); } catch (e: any) { toastError(e.message); }
    s.load();
  };
  return (
    <div className="page">
      <h1>Visitas</h1>
      <p className="muted" style={{ marginTop: -8 }}>Marca cuándo puedes mostrar cada lugar y los estudiantes eligen un turno de 30 minutos, con al menos 3 horas de anticipación. Las horas son de Bolivia.</p>
      {props && (cur ? <section className="box" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h2 style={{ fontSize: 19, margin: 0 }}>Horario para mostrar el lugar</h2>
        <label className="f">Inmueble<select value={cur.id} onChange={e => setSp({ inmueble: e.target.value }, { replace: true })}>{list.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
        {cur.status !== 'published' && <p className="note" style={{ margin: 0 }}>Este anuncio no está publicado ahora: los estudiantes podrán agendar cuando lo esté.</p>}
        <Horario key={cur.id} id={cur.id} />
      </section> : <Empty icon="home">Publica un lugar para ofrecer horarios de visita.<Link className="btn" to="/propietario/publicar">Publicar un lugar</Link></Empty>)}
      <h2 style={{ fontSize: 19 }}>Próximas visitas</h2>
      <Lists s={s} mine="owner" cancel={cancel} empty="Todavía no tienes visitas agendadas." />
    </div>
  );
}
