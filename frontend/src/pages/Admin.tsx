import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, type Amenity, type Property, type University } from '../api';
import { useAuth } from '../auth';
import { LocationPicker } from '../MapView';
import { Cover, Empty, Icon, STATUS, TYPE, Tags, money, toast, toastError, confirmDialog, promptDialog } from '../ui';

export const ROLE: Record<string, string> = { student: 'Estudiante', owner: 'Propietario', specialist: 'Especialista', admin: 'Superadmin' };
const ROLE_ICON: Record<string, string> = { student: 'cap', owner: 'key', specialist: 'star', admin: 'shield' };

function Inmuebles() {
  const [st, setSt] = useState('pending');
  const [items, setItems] = useState<(Property & { clicks: number })[] | null>(null);
  const load = () => api<any[]>(`/admin/properties?status=${st}`).then(setItems).catch(e => toastError(e.message));
  useEffect(() => { setItems(null); load(); }, [st]); // eslint-disable-line
  const act = async (p: Property, action: string) => {
    let reason: string | undefined;
    if (action === 'reject') { reason = await promptDialog({ title: 'Rechazar inmueble', message: `Escribe el motivo. Lo verá el propietario de "${p.title}".`, ok: 'Rechazar', placeholder: 'Ej.: faltan fotos del baño' }) || ''; if (!reason.trim()) return; }
    if (action === 'block') { reason = await promptDialog({ title: 'Bloquear inmueble', message: `"${p.title}" deja de mostrarse y el propietario no podrá volver a publicarlo por su cuenta. Escribe el motivo: lo verá el propietario.`, ok: 'Bloquear', placeholder: 'Ej.: datos de contacto falsos' }) || ''; if (!reason.trim()) return; }
    // expected_updated_at: la versión que el admin tiene en pantalla. Si el propietario la editó después, la API responde 409
    // y se recarga la lista para revisar la versión nueva.
    try { await api(`/admin/properties/${p.id}`, { method: 'PATCH', body: { action, reason, expected_updated_at: p.updated_at } }); toast(action === 'approve' ? 'Publicado' : action === 'reject' ? 'Rechazado' : 'Bloqueado'); load(); }
    catch (e: any) { toastError(e.message); if (e.status === 409) load(); }
  };
  const del = async (p: Property) => { if (!(await confirmDialog({ title: '¿Eliminar este inmueble?', message: `"${p.title}" se borrará definitivamente con sus fotos y consultas.`, ok: 'Eliminar', danger: true }))) return; try { await api(`/admin/properties/${p.id}`, { method: 'DELETE' }); } catch (e: any) { toastError(e.message); } load(); };
  return <>
    <div className="stchips">{['pending', 'published', 'paused', 'blocked', 'rejected', 'rented', 'all'].map(s => <button key={s} type="button" className={`stc st-${s}`} aria-pressed={st === s} onClick={() => setSt(s)}><i />{s === 'all' ? 'Todos' : STATUS[s]}</button>)}</div>
    {items && items.length === 0 && <Empty icon="check">No hay inmuebles en este estado.</Empty>}
    {(items || []).map(p => (
      <div className="lrow" key={p.id}>
        <div className="ph"><Cover p={p} /></div>
        <div className="grow"><Link to={`/inmueble/${p.id}`} target="_blank"><b>{p.title}</b></Link>
          <span className="muted">{TYPE[p.type]} · {money(p.price_month)} · {p.address}, {p.city}{p.public_zone ? ` · zona pública: ${p.public_zone}` : ' · sin zona pública'}</span>
          {p.status === 'blocked' && p.reject_reason && <span className="note">Motivo del bloqueo: {p.reject_reason}</span>}
          <span className="note">{p.owner_name} ({p.owner_email}) · WhatsApp {p.whatsapp} · {p.photos.length} fotos · {p.views} vistas · {p.clicks} contactos</span>
          <Tags p={p} /></div>
        <span className={`status s-${p.status}`}>{STATUS[p.status]}</span>
        <div className="acts">
          {p.status !== 'published' && <button className="btn sm" type="button" onClick={() => act(p, 'approve')}>{p.status === 'blocked' ? 'Desbloquear y publicar' : 'Aprobar'}</button>}
          {p.status !== 'rejected' && p.status !== 'blocked' && <button className="btn sm ghost" type="button" onClick={() => act(p, 'reject')}>Rechazar</button>}
          {['published', 'paused', 'rented'].includes(p.status) && <button className="btn sm ghost" type="button" onClick={() => act(p, 'block')}>Bloquear</button>}
          <Link className="btn sm ghost" to={`/propietario/editar/${p.id}`}>Editar</Link>
          <button className="btn sm danger" type="button" onClick={() => del(p)}>Eliminar</button>
        </div>
      </div>
    ))}
  </>;
}

const REASON: Record<string, string> = { fake: 'Anuncio falso o engañoso', price: 'Precio distinto', rented: 'Ya está alquilado', abuse: 'Trato indebido', other: 'Otro motivo' };
const RESOLUTION: Record<string, string> = { dismiss: 'Descartada', block: 'Anuncio bloqueado', suspend: 'Propietario suspendido' };

/** Bandeja de denuncias: descartar, bloquear el anuncio o suspender al propietario. */
function Denuncias({ onChange }: { onChange: () => void }) {
  const [st, setSt] = useState<'open' | 'all'>('open');
  const [rows, setRows] = useState<any[] | null>(null);
  const load = () => api<any[]>(`/admin/reports?status=${st}`).then(setRows).catch(e => toastError(e.message));
  useEffect(() => { setRows(null); load(); }, [st]); // eslint-disable-line
  const act = async (r: any, action: 'dismiss' | 'block' | 'suspend') => {
    let reason: string | undefined;
    if (action === 'block') {
      reason = await promptDialog({ title: 'Bloquear el anuncio', message: `"${r.title}" deja de mostrarse. El propietario verá este motivo.`, ok: 'Bloquear', placeholder: `Ej.: ${REASON[r.reason]}` }) || '';
      if (!reason.trim()) return;
    }
    if (action === 'suspend' && !(await confirmDialog({ title: `¿Suspender a ${r.owner_name}?`, message: 'No podrá ingresar y ninguno de sus anuncios se mostrará ni recibirá contactos. Se puede reactivar desde Usuarios.', ok: 'Suspender', danger: true }))) return;
    try {
      await api(`/admin/reports/${r.id}`, { method: 'PATCH', body: { action, reason } });
      toast(action === 'dismiss' ? 'Denuncia descartada' : action === 'block' ? 'Anuncio bloqueado' : 'Propietario suspendido');
      load(); onChange();
    } catch (e: any) { toastError(e.message); }
  };
  return <>
    <div className="stchips">{(['open', 'all'] as const).map(s => <button key={s} type="button" className={`stc st-${s === 'open' ? 'rejected' : 'all'}`} aria-pressed={st === s} onClick={() => setSt(s)}><i />{s === 'open' ? 'Abiertas' : 'Todas'}</button>)}</div>
    {rows && rows.length === 0 && <Empty icon="flag">{st === 'open' ? 'No hay denuncias abiertas.' : 'Todavía no hay denuncias.'}</Empty>}
    {(rows || []).map(r => (
      <div className="lrow" key={r.id}>
        <div className="grow">
          <Link to={`/inmueble/${r.property_id}`} target="_blank"><b>{r.title}</b></Link>
          <span><span className="status s-rejected">{REASON[r.reason]}</span>{r.open_for_property > 1 && <span className="note"> · {r.open_for_property} denuncias abiertas de este anuncio</span>}</span>
          {r.comment && <span className="note">“{r.comment}”</span>}
          <span className="note">Propietario: {r.owner_name} ({r.owner_email}){r.owner_status !== 'active' ? ' · suspendido' : ''} · Anuncio: {STATUS[r.property_status]}{r.property_status === 'blocked' && r.reject_reason ? ` (${r.reject_reason})` : ''}</span>
          <span className="note">Denunció: {r.reporter_name ? `${r.reporter_name} (${r.reporter_email})` : 'visitante sin cuenta'} · {new Date(r.created_at).toLocaleString('es-BO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
        </div>
        {r.status === 'open' ? <div className="acts">
          <button className="btn sm ghost" type="button" onClick={() => act(r, 'dismiss')}>Descartar</button>
          {r.property_status !== 'blocked' && <button className="btn sm" type="button" onClick={() => act(r, 'block')}>Bloquear anuncio</button>}
          {r.owner_status === 'active' && r.owner_role !== 'admin' && <button className="btn sm danger" type="button" onClick={() => act(r, 'suspend')}>Suspender propietario</button>}
        </div> : <span className={`status ${r.status === 'dismissed' ? 's-paused' : 's-published'}`}>{RESOLUTION[r.resolution] || 'Resuelta'}</span>}
      </div>
    ))}
  </>;
}

function NuevoUsuario({ onDone }: { onDone: () => void }) {
  const empty = { full_name: '', email: '', whatsapp: '', role: 'owner', password: '' };
  const [f, setF] = useState(empty);
  const [made, setMade] = useState<{ email: string; password: string } | null>(null);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await api<{ id: number; password: string | null }>('/admin/users', { body: f });
      toast('Usuario creado'); if (r.password) setMade({ email: f.email, password: r.password }); setF(empty); onDone();
    } catch (err: any) { toastError(err.message); }
  };
  return <form className="box newuser" onSubmit={submit}>
    <h3><Icon n="plus" s={18} />Crear usuario</h3>
    <div className="grid3">
      <label className="f">Nombre completo<input className="in" required minLength={2} value={f.full_name} onChange={set('full_name')} /></label>
      <label className="f">Correo<input className="in" type="email" required value={f.email} onChange={set('email')} /></label>
      <label className="f">WhatsApp<input className="in" inputMode="tel" placeholder="591 7xxxxxxx" value={f.whatsapp} onChange={set('whatsapp')} /></label>
      <label className="f">Rol<select value={f.role} onChange={set('role')}>{Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="f">Contraseña<small>Déjala vacía y se genera una segura.</small><input className="in" type="text" minLength={8} autoComplete="new-password" value={f.password} onChange={set('password')} /></label>
      <button className="btn" style={{ alignSelf: 'end' }}>Crear usuario</button>
    </div>
    {made && <div className="alert ok"><b>Cuenta creada.</b> Entrega estos datos a la persona (la contraseña no se vuelve a mostrar):<br />
      Correo: <code>{made.email}</code> · Contraseña: <code>{made.password}</code>
      <button type="button" className="btn sm ghost" style={{ marginLeft: 8 }} onClick={() => { navigator.clipboard?.writeText(`${made.email} / ${made.password}`); toast('Copiado'); }}>Copiar</button></div>}
  </form>;
}

function Usuarios() {
  const { user } = useAuth();
  const [qs, setQs] = useState('');
  const [role, setRole] = useState('all');
  const [rows, setRows] = useState<any[]>([]);
  const [all, setAll] = useState<any[]>([]);
  const [nuevo, setNuevo] = useState(false);
  const load = () => {
    api<any[]>(`/admin/users?q=${encodeURIComponent(qs)}&role=${role}`).then(setRows).catch(e => toastError(e.message));
    api<any[]>('/admin/users').then(setAll).catch(() => {});
  };
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [qs, role]); // eslint-disable-line
  const patch = async (id: number, body: any) => { try { await api(`/admin/users/${id}`, { method: 'PATCH', body }); load(); } catch (e: any) { toastError(e.message); } };
  const [resetInfo, setResetInfo] = useState<{ email: string; password: string } | null>(null);
  const reset = async (u: any) => {
    if (!(await confirmDialog({ title: 'Generar contraseña nueva', message: `${u.full_name} ya no podrá ingresar con su contraseña actual.`, ok: 'Generar' }))) return;
    try { const r = await api<{ password: string }>(`/admin/users/${u.id}/reset-password`, { method: 'POST' }); setResetInfo({ email: u.email, password: r.password }); }
    catch (e: any) { toastError(e.message); }
  };
  const count = (r: string) => r === 'all' ? all.length : all.filter(u => u.role === r).length;
  return <>
    <div className="ubar">
      <div className="rolechips">{['all', 'student', 'owner', 'specialist', 'admin'].map(r =>
        <button key={r} type="button" className={`rc rc-${r}`} aria-pressed={role === r} onClick={() => setRole(r)}>
          {r !== 'all' && <Icon n={ROLE_ICON[r]} s={15} />}{r === 'all' ? 'Todos' : ROLE[r]}<span>{count(r)}</span></button>)}</div>
      <button className="btn" type="button" onClick={() => setNuevo(v => !v)}><Icon n={nuevo ? 'x' : 'plus'} s={18} />{nuevo ? 'Cerrar' : 'Crear usuario'}</button>
    </div>
    {nuevo && <NuevoUsuario onDone={load} />}
    {resetInfo && <div className="alert ok"><b>Contraseña nueva generada.</b> Entrégala a la persona (no se vuelve a mostrar):<br />
      Correo: <code>{resetInfo.email}</code> · Contraseña: <code>{resetInfo.password}</code>
      <button type="button" className="btn sm ghost" style={{ marginLeft: 8 }} onClick={() => { navigator.clipboard?.writeText(`${resetInfo.email} / ${resetInfo.password}`); toast('Copiado'); }}>Copiar</button>
      <button type="button" className="btn sm ghost" style={{ marginLeft: 8 }} onClick={() => setResetInfo(null)}>Cerrar</button></div>}
    <input className="in" style={{ maxWidth: 420 }} placeholder="Buscar por nombre, correo o WhatsApp" value={qs} onChange={e => setQs(e.target.value)} />
    {rows.length === 0 ? <Empty icon="users">No hay usuarios con ese filtro.</Empty> :
    <div className="tscroll"><table className="t"><thead><tr><th>Usuario</th><th>WhatsApp</th><th>Rol</th><th>Actividad</th><th>Alta</th><th>Estado</th><th></th></tr></thead><tbody>
      {rows.map(u => <tr key={u.id}>
        <td><div className="ucell"><span className={`uav rc-${u.role}`}>{u.full_name.trim()[0]?.toUpperCase()}</span><div><b>{u.full_name}</b><div className="note">{u.email}{u.university_name ? ` · ${u.university_name}` : ''}</div></div></div></td>
        <td>{u.whatsapp || '—'}</td>
        <td>{u.id === user!.id ? <span className={`rolepill rc-${u.role}`}>{ROLE[u.role]}</span> : <select className={`rolesel rc-${u.role}`} value={u.role} onChange={e => patch(u.id, { role: e.target.value })}>{Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</td>
        <td className="note">{u.role === 'student' ? `${u.inquiries} consultas` : `${u.properties} inmuebles`}</td>
        <td className="note">{new Date(u.created_at).toLocaleDateString('es-BO')}</td>
        <td><span className={`status ${u.status === 'active' ? 's-published' : 's-rejected'}`}>{u.status === 'active' ? 'Activo' : 'Suspendido'}</span></td>
        <td>{u.id !== user!.id && <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn sm ghost" type="button" onClick={() => patch(u.id, { status: u.status === 'active' ? 'suspended' : 'active' })}>{u.status === 'active' ? 'Suspender' : 'Reactivar'}</button>
          <button className="btn sm ghost" type="button" onClick={() => reset(u)}>Nueva contraseña</button></div>}</td>
      </tr>)}
    </tbody></table></div>}
  </>;
}

/** Universidades: lo usan el superadmin y el especialista (este último no puede eliminar). */
export function Universidades({ canDelete }: { canDelete: boolean }) {
  const empty = { name: '', city: '', lat: '', lng: '' };
  const [unis, setUnis] = useState<University[]>([]);
  const [nu, setNu] = useState(empty);
  const [editId, setEditId] = useState<number | null>(null);
  const [mapKey, setMapKey] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const load = () => { api<University[]>('/universities').then(setUnis); };
  useEffect(load, []);
  const run = async (fn: () => Promise<any>, ok: string) => { try { await fn(); toast(ok); load(); return true; } catch (e: any) { toastError(e.message); return false; } };
  const edit = (u: University) => {
    setEditId(u.id); setNu({ name: u.name, city: u.city, lat: String(u.lat), lng: String(u.lng) }); setMapKey(k => k + 1);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  const reset = () => { setEditId(null); setNu(empty); setMapKey(k => k + 1); };
  return <>
    <div className="tscroll"><table className="t"><thead><tr><th>Nombre</th><th>Ciudad</th><th>Ubicación</th><th></th></tr></thead><tbody>
      {unis.map(u => <tr key={u.id} className={editId === u.id ? 'editing' : ''}><td><b>{u.name}</b></td><td>{u.city}</td><td className="note">{Number(u.lat).toFixed(5)}, {Number(u.lng).toFixed(5)}</td>
        <td><div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
          <button className="btn sm ghost" type="button" onClick={() => edit(u)}><Icon n="pin" s={15} />Editar ubicación</button>
          {canDelete && <button className="btn sm danger" type="button" onClick={async () => {
            if (!(await confirmDialog({ title: '¿Eliminar universidad?', message: `${u.name}. Las solicitudes de estudiantes que la usan como referencia se pausarán hasta que elijan otra (así su WhatsApp no llega a propietarios de cualquier zona).`, ok: 'Eliminar', danger: true }))) return;
            try {
              const { paused_requests: n } = await api<{ paused_requests: number }>(`/admin/universities/${u.id}`, { method: 'DELETE' });
              toast(`Universidad eliminada.${n ? n === 1 ? ' Se pausó 1 solicitud de estudiante que la usaba.' : ` Se pausaron ${n} solicitudes de estudiantes que la usaban.` : ''}`);
              load(); if (editId === u.id) reset();
            } catch (e: any) { toastError(e.message); }
          }}>Eliminar</button>}
        </div></td></tr>)}
    </tbody></table></div>
    <form ref={formRef} className={`grid2 box${editId ? ' editbox' : ''}`} onSubmit={async e => {
      e.preventDefault();
      if (nu.lat === '' || nu.lng === '') { toast('Marca la universidad en el mapa.'); return; }
      const ok = editId
        ? await run(() => api(`/admin/universities/${editId}`, { method: 'PUT', body: nu }), 'Universidad actualizada')
        : await run(() => api('/admin/universities', { body: nu }), 'Universidad agregada');
      if (ok) reset();
    }}>
      <h3 style={{ gridColumn: '1/-1', margin: 0 }}>{editId ? `Editar: ${unis.find(u => u.id === editId)?.name || ''}` : 'Agregar universidad'}</h3>
      <label className="f">Nombre<input className="in" required value={nu.name} onChange={e => setNu({ ...nu, name: e.target.value })} /></label>
      <label className="f">Ciudad<input className="in" required value={nu.city} onChange={e => setNu({ ...nu, city: e.target.value })} /></label>
      <LocationPicker key={mapKey} label={nu.name || 'Universidad'} center={unis[0] ? [Number(unis[0].lat), Number(unis[0].lng)] : [-17.3935, -66.157]}
        pos={nu.lat !== '' && nu.lng !== '' ? [Number(nu.lat), Number(nu.lng)] : null}
        setPos={([a, c]) => setNu(v => ({ ...v, lat: a.toFixed(6), lng: c.toFixed(6) }))}
        hint={editId ? 'Arrastra el pin o toca el mapa en la nueva ubicación y guarda los cambios.' : 'Busca la universidad por nombre o toca el mapa sobre su entrada principal. Puedes arrastrar el pin para ajustarlo.'} />
      <div style={{ gridColumn: '1/-1', display: 'flex', gap: 8 }}>
        <button className="btn">{editId ? 'Guardar cambios' : 'Agregar universidad'}</button>
        {editId && <button className="btn ghost" type="button" onClick={reset}>Cancelar</button>}
      </div>
    </form>
  </>;
}

function Catalogos() {
  const [ams, setAms] = useState<Amenity[]>([]);
  const [na, setNa] = useState('');
  const load = () => { api<Amenity[]>('/amenities').then(setAms); };
  useEffect(load, []);
  const run = async (fn: () => Promise<any>, ok: string) => { try { await fn(); toast(ok); load(); } catch (e: any) { toastError(e.message); } };
  return <>
    <h2>Universidades</h2>
    <Universidades canDelete />
    <h2>Comodidades</h2>
    <div className="seg">{ams.map(a => <button key={a.id} type="button" title="Eliminar" onClick={async () => { if (await confirmDialog({ title: '¿Eliminar comodidad?', message: a.name, ok: 'Eliminar', danger: true })) run(() => api(`/admin/amenities/${a.id}`, { method: 'DELETE' }), 'Comodidad eliminada'); }}>{a.name} ✕</button>)}</div>
    <form style={{ display: 'flex', gap: 8, maxWidth: 480 }} onSubmit={e => { e.preventDefault(); run(() => api('/admin/amenities', { body: { name: na } }), 'Agregada').then(() => setNa('')); }}>
      <input className="in" required minLength={2} placeholder="Nueva comodidad" value={na} onChange={e => setNa(e.target.value)} /><button className="btn">Agregar</button>
    </form>
  </>;
}

export default function Admin() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'inm' | 'den' | 'usr' | 'cat'>('inm');
  const [s, setS] = useState<any>(null);
  const [nUnis, setNUnis] = useState<number | undefined>();
  const stats = () => { api('/admin/stats').then(setS).catch(() => {}); };
  useEffect(() => { stats(); api<University[]>('/universities').then(u => setNUnis(u.length)).catch(() => {}); }, [tab]);
  const tiles = s ? [
    { k: 'Por revisar', v: s.properties.pending, i: 'eye', c: 'amber', go: () => setTab('inm') },
    { k: 'Denuncias abiertas', v: s.reports?.open || 0, i: 'flag', c: 'rose', go: () => setTab('den') },
    { k: 'Publicados', v: s.properties.published, i: 'home', c: 'green' },
    { k: 'Estudiantes', v: s.users.student || 0, i: 'cap', c: 'blue', go: () => setTab('usr') },
    { k: 'Propietarios', v: s.users.owner || 0, i: 'key', c: 'terra', go: () => setTab('usr') },
    { k: 'Especialistas', v: s.users.specialist || 0, i: 'star', c: 'violet', go: () => setTab('usr') },
    { k: 'Consultas sin responder', v: s.inquiries?.open || 0, i: 'chat', c: 'rose' },
    { k: 'Contactos WhatsApp (30 días)', v: s.clicks.last30, i: 'bolt', c: 'teal' },
    { k: 'Visitas agendadas (30 días)', v: s.visits?.last30 || 0, i: 'cal', c: 'violet' },
  ] : [];
  return (
    <div className="page">
      <div className="adminhero">
        <div><span className="kick">Panel del superadministrador</span><h1>Hola, {user?.full_name.split(' ')[0]}</h1>
          <p>{s ? (s.properties.pending ? `Tienes ${s.properties.pending} ${s.properties.pending === 1 ? 'inmueble' : 'inmuebles'} esperando revisión.` : 'No hay inmuebles pendientes de revisión.') : ' '}</p></div>
        <Icon n="shield" s={64} w={1.2} />
      </div>
      {s && <div className="kpis">{tiles.map(t =>
        <button key={t.k} type="button" className={`kpi k-${t.c}`} onClick={t.go} disabled={!t.go}>
          <span className="ki"><Icon n={t.i} s={20} /></span><b>{t.v}</b><span>{t.k}</span></button>)}</div>}
      <div className="atabs" role="tablist">
        {[
          { k: 'inm', icon: 'home', t: 'Inmuebles', d: 'Revisar, aprobar y editar', n: s?.properties.pending, nl: 'por revisar', c: 'k-terra' },
          { k: 'den', icon: 'flag', t: 'Denuncias', d: 'Reportes de estudiantes y visitas', n: s?.reports?.open, nl: 'abiertas', c: 'k-rose' },
          { k: 'usr', icon: 'users', t: 'Usuarios', d: 'Cuentas, roles y accesos', n: s ? Object.values(s.users as Record<string, number>).reduce((a, b) => a + b, 0) : undefined, nl: 'cuentas', c: 'k-blue' },
          { k: 'cat', icon: 'cap', t: 'Universidades y comodidades', d: 'Catálogos y ubicaciones', n: nUnis, nl: 'universidades', c: 'k-violet' },
        ].map(x => (
          <button key={x.k} type="button" role="tab" aria-selected={tab === x.k} className={`atab ${x.c}`} onClick={() => setTab(x.k as any)}>
            <span className="ki"><Icon n={x.icon} s={22} /></span>
            <span className="at"><b>{x.t}</b><small>{x.d}</small></span>
            {x.n != null && <span className="an"><b>{x.n}</b><small>{x.nl}</small></span>}
          </button>
        ))}
      </div>
      {tab === 'inm' && <Inmuebles />}{tab === 'den' && <Denuncias onChange={stats} />}{tab === 'usr' && <Usuarios />}{tab === 'cat' && <Catalogos />}
    </div>
  );
}
