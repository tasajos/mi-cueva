import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, type Property, type University } from '../api';
import { PropCard } from './Home';
import { Empty, FC, Icon, TYPE, money, toast, toastError, confirmDialog } from '../ui';
import { Avatar, RichText } from '../RichText';

export function Favoritos() {
  // La página mantiene su propia lista: todo lo que trae /student/favorites es favorito, y al quitar uno sale de la lista
  const [items, setItems] = useState<Property[] | null>(null);
  useEffect(() => { api<Property[]>('/student/favorites').then(setItems).catch(e => toastError(e.message)); }, []);
  const remove = async (p: Property) => {
    try { await api(`/student/favorites/${p.id}`, { method: 'DELETE' }); setItems(xs => (xs || []).filter(x => x.id !== p.id)); toast('Quitado de favoritos'); }
    catch (e: any) { toastError(e.message); }
  };
  return (
    <div className="page">
      <h1>Mis favoritos</h1>
      {items && items.length === 0 ? <Empty icon="heart">Aún no guardaste lugares. Toca el corazón en cualquier anuncio.<Link className="btn" to="/">Buscar cuartos</Link></Empty>
        : <div className="list">{(items || []).map((p, i) => <PropCard key={p.id} p={p} idx={i} fav onFav={remove} />)}</div>}
    </div>
  );
}

type Drop = Property & { old_price: number };
/** Novedades: inmuebles nuevos que coinciden con mis solicitudes activas y favoritos que bajaron de precio. */
function Novedades() {
  const [a, setA] = useState<{ fresh: Property[]; drops: Drop[] } | null>(null);
  useEffect(() => {
    api<{ fresh: Property[]; drops: Drop[] }>('/student/alerts').then(r => {
      setA(r);
      // Lo mostrado deja de contar como nuevo (el contador del menú se actualiza al cambiar de página)
      if (r.fresh.length || r.drops.length) api('/student/alerts/seen', { method: 'POST' }).catch(() => {});
    }).catch(() => {});
  }, []);
  if (!a || (!a.fresh.length && !a.drops.length)) return null;
  return (
    <section className="novedades">
      {a.fresh.length > 0 && <>
        <h2><Icon n="bell" s={18} />Nuevos para ti <span className="badge">{a.fresh.length}</span></h2>
        <p className="note" style={{ margin: 0 }}>Publicados desde tu última visita y coinciden con lo que buscas.</p>
        <div className="list">{a.fresh.map((p, i) => <PropCard key={p.id} p={p} idx={i} />)}</div>
      </>}
      {a.drops.length > 0 && <>
        <h2><Icon n="heart" s={18} />Bajaron de precio</h2>
        {a.drops.map(p => (
          <Link className="lrow drop" key={p.id} to={`/inmueble/${p.id}`}>
            <div className="grow"><b>{p.title}</b><span className="muted">{TYPE[p.type]} · {p.city}</span></div>
            <span className="old">{money(p.old_price)}</span><b className="new">{money(p.price_month)}</b>
          </Link>
        ))}
      </>}
    </section>
  );
}

interface Req { id?: number; max_price: string; type: string; needs_garage: boolean; has_pets: boolean; needs_internet: boolean; water_pref: string; needs_transport: boolean; near_university_id: string; radius_m: number; notes: string; active: boolean; university_name?: string }
const R0: Req = { max_price: '', type: '', needs_garage: false, has_pets: false, needs_internet: false, water_pref: 'any', needs_transport: false, near_university_id: '', radius_m: 2000, notes: '', active: true };

export function Solicitudes() {
  const [list, setList] = useState<any[]>([]);
  const [unis, setUnis] = useState<University[]>([]);
  const [f, setF] = useState<Req | null>(null);
  const load = () => api<any[]>('/student/requests').then(setList).catch(e => toastError(e.message));
  useEffect(() => { load(); api<University[]>('/universities').then(setUnis); }, []);
  const save = async (e: FormEvent) => {
    e.preventDefault(); if (!f) return;
    const body = { ...f, max_price: f.max_price || null, type: f.type || null, near_university_id: f.near_university_id || null, notes: f.notes || null };
    try { f.id ? await api(`/student/requests/${f.id}`, { method: 'PUT', body }) : await api('/student/requests', { body }); toast('Guardado. Los propietarios con lugares que coinciden podrán escribirte.'); setF(null); load(); }
    catch (e: any) { toastError(e.message); }
  };
  const del = async (id: number) => { if (!(await confirmDialog({ title: '¿Borrar esta solicitud?', message: 'Los propietarios ya no la verán.', ok: 'Borrar', danger: true }))) return; await api(`/student/requests/${id}`, { method: 'DELETE' }); load(); };
  const tg = (k: keyof Req, label: string, icon: string, st: any) => (
    <button type="button" style={st} aria-pressed={!!f![k]} onClick={() => setF({ ...f!, [k]: !f![k] })}><span className="dot"><Icon n={icon} /></span><span>{label}</span><span className="sw" /></button>
  );
  return (
    <div className="page">
      <h1>Lo que busco</h1>
      <p className="muted" style={{ margin: 0 }}>Cuenta qué necesitas. Los propietarios con un lugar que coincide verán tu pedido y tu WhatsApp (si lo pusiste en tu perfil) para escribirte. Cuando se publique algo que coincide, te avisamos aquí.</p>
      <Novedades />
      {!f && <button className="btn terra" style={{ alignSelf: 'flex-start' }} type="button" onClick={() => setF({ ...R0 })}><Icon n="plus" />Nueva solicitud</button>}
      {f && (
        <form className="form box" onSubmit={save}>
          <div className="grid2">
            <label className="f">Presupuesto máximo (Bs)<input className="in" inputMode="numeric" value={f.max_price} onChange={e => setF({ ...f, max_price: e.target.value.replace(/\D/g, '') })} /></label>
            <label className="f">Tipo<select value={f.type} onChange={e => setF({ ...f, type: e.target.value })}><option value="">Cualquiera</option>{Object.entries(TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="f">Cerca de<select value={f.near_university_id} onChange={e => setF({ ...f, near_university_id: e.target.value })}><option value="">Cualquier zona</option>{unis.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
            <label className="f">Radio<select value={f.radius_m} onChange={e => setF({ ...f, radius_m: Number(e.target.value) })}>{[500, 1000, 2000, 3000, 5000].map(n => <option key={n} value={n}>{n / 1000} km</option>)}</select></label>
          </div>
          <div className="toggles">
            {tg('needs_garage', 'Necesito garaje', 'car', FC.garage)}{tg('has_pets', 'Tengo mascota', 'paw', FC.pets)}
            {tg('needs_internet', 'Necesito internet', 'wifi', FC.internet)}{tg('needs_transport', 'Transporte cerca', 'bus', FC.transport)}
          </div>
          <label className="f">Agua<select value={f.water_pref} onChange={e => setF({ ...f, water_pref: e.target.value })}><option value="any">Me da igual</option><option value="own">Propia</option><option value="shared">Compartida</option><option value="included">Incluida</option></select></label>
          <label className="f">Notas<textarea className="in" maxLength={500} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} placeholder="Ej.: entro a clases a las 7, busco lugar tranquilo para estudiar" /></label>
          <div style={{ display: 'flex', gap: 8 }}><button className="btn terra">Guardar</button><button className="btn ghost" type="button" onClick={() => setF(null)}>Cancelar</button></div>
        </form>
      )}
      {list.length === 0 && !f ? <Empty icon="bell">Todavía no creaste solicitudes.</Empty> : list.map(r => (
        <div className="lrow" key={r.id}>
          <div className="grow"><b>{r.type ? TYPE[r.type as keyof typeof TYPE] : 'Cualquier tipo'}{r.max_price ? ` hasta ${money(r.max_price)}` : ''}</b>
            <span className="muted">{r.university_name ? `Cerca de ${r.university_name} (${r.radius_m / 1000} km)` : 'Cualquier zona'}{r.needs_garage ? ' · garaje' : ''}{r.has_pets ? ' · mascota' : ''}{r.needs_internet ? ' · internet' : ''}{r.needs_transport ? ' · transporte' : ''}</span>
            {r.notes && <span className="note">{r.notes}</span>}</div>
          <span className={`status ${r.active ? 's-published' : 's-paused'}`}>{r.active ? 'Activa' : 'Pausada'}</span>
          <div className="acts">
            <button className="btn sm ghost" type="button" onClick={() => setF({ ...R0, ...r, max_price: r.max_price ? String(Math.round(r.max_price)) : '', type: r.type || '', near_university_id: r.near_university_id ? String(r.near_university_id) : '', notes: r.notes || '', needs_garage: !!r.needs_garage, has_pets: !!r.has_pets, needs_internet: !!r.needs_internet, needs_transport: !!r.needs_transport, active: !!r.active })}>Editar</button>
            <button className="btn sm danger" type="button" onClick={() => del(r.id)}>Borrar</button>
          </div>
        </div>
      ))}
    </div>
  );
}

const fecha = (d: string) => new Date(d).toLocaleString('es-BO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function MisConsultas() {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => {
    api<any[]>('/student/inquiries').then(r => { setRows(r); api('/student/inquiries/seen', { method: 'POST' }).catch(() => {}); }).catch(e => toastError(e.message));
  }, []);
  return (
    <div className="page">
      <h1>Mis consultas</h1>
      <p className="muted" style={{ marginTop: -8 }}>Aquí conversas con los propietarios. Elige hasta 5 inmuebles con el botón <b>Consultar</b>, escribe una sola vez y cada propietario te responde por separado.</p>
      {rows && rows.length === 0 && <Empty icon="chat">Todavía no le has escrito a ningún propietario. Cuando veas un cuarto que te guste, pregunta con confianza: no te compromete a nada.<Link className="btn" to="/">Buscar cuartos</Link></Empty>}
      {(rows || []).map(i => {
        const n = i.items.length, done = i.items.filter((x: any) => x.reply).length;
        return (
          <section className="cv" key={i.id}>
            <header className="cvhead">
              <div><b>Tu consulta</b><span>{fecha(i.created_at)} · para {n} {n === 1 ? 'propietario' : 'propietarios'}</span></div>
              {done === n ? <span className="answered"><Icon n="check" s={14} />{n === 1 ? 'Ya te respondió' : 'Ya te respondieron todos'}</span>
                : done ? <span className="pending">{done} de {n} ya respondieron</span>
                : <span className="pending">Esperando respuesta</span>}
            </header>
            <div className="cvbody">
              <div className="cvrow me"><div className="cvbub me"><small>Tú escribiste</small><RichText html={i.message} /></div></div>
              {i.items.map((x: any) => (
                <div className="cvthread" key={x.id}>
                  <Link to={`/inmueble/${x.property_id}`} className="cvprop">
                    <span className="thumb">{x.cover ? <img src={x.cover} alt="" /> : <Icon n="home" s={18} />}</span>
                    <span className="tx"><b>{x.title}</b><small>{TYPE[x.type as keyof typeof TYPE]} · {money(x.price_month)} al mes</small></span>
                    <Icon n="right" s={16} />
                  </Link>
                  {x.reply
                    ? <div className="cvrow"><Avatar name={x.owner_name} kind="owner" /><div className="cvbub them"><small>{x.owner_name} · {fecha(x.replied_at)}</small><RichText html={x.reply} /></div></div>
                    : <div className="cvwait"><span className="cvdots" aria-hidden="true"><i /><i /><i /></span>{x.owner_name ? `${x.owner_name.split(' ')[0]} todavía no responde.` : 'Todavía no hay respuesta.'} Te avisaremos aquí apenas escriba.</div>}
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
