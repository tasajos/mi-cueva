import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Amenity, type Property, type University } from '../api';
import { useAuth } from '../auth';
import { LocationPicker } from '../MapView';
import { Cover, Empty, FC, STATUS, TYPE, Tags, money, toast } from '../ui';

const ROLE: Record<string, string> = { student: 'Estudiante', owner: 'Propietario', admin: 'Superadmin' };

function Inmuebles() {
  const [st, setSt] = useState('pending');
  const [items, setItems] = useState<(Property & { clicks: number })[] | null>(null);
  const load = () => api<any[]>(`/admin/properties?status=${st}`).then(setItems).catch(e => toast(e.message));
  useEffect(() => { setItems(null); load(); }, [st]); // eslint-disable-line
  const act = async (p: Property, action: string) => {
    let reason: string | undefined;
    if (action === 'reject') { reason = prompt('Motivo del rechazo (lo verá el propietario):') || ''; if (!reason.trim()) return; }
    try { await api(`/admin/properties/${p.id}`, { method: 'PATCH', body: { action, reason } }); toast(action === 'approve' ? 'Publicado' : action === 'reject' ? 'Rechazado' : 'Pausado'); load(); } catch (e: any) { toast(e.message); }
  };
  const del = async (p: Property) => { if (!confirm(`¿Eliminar definitivamente "${p.title}"?`)) return; await api(`/admin/properties/${p.id}`, { method: 'DELETE' }); load(); };
  return <>
    <div className="tabs">{['pending', 'published', 'paused', 'rejected', 'rented', 'all'].map(s => <button key={s} type="button" aria-pressed={st === s} onClick={() => setSt(s)}>{s === 'all' ? 'Todos' : STATUS[s]}</button>)}</div>
    {items && items.length === 0 && <Empty icon="check">No hay inmuebles en este estado.</Empty>}
    {(items || []).map(p => (
      <div className="lrow" key={p.id}>
        <div className="ph"><Cover p={p} /></div>
        <div className="grow"><Link to={`/inmueble/${p.id}`} target="_blank"><b>{p.title}</b></Link>
          <span className="muted">{TYPE[p.type]} · {money(p.price_month)} · {p.address}, {p.city}</span>
          <span className="note">{p.owner_name} ({p.owner_email}) · WhatsApp {p.whatsapp} · {p.photos.length} fotos · {p.views} vistas · {p.clicks} contactos</span>
          <Tags p={p} /></div>
        <span className={`status s-${p.status}`}>{STATUS[p.status]}</span>
        <div className="acts">
          {p.status !== 'published' && <button className="btn sm" type="button" onClick={() => act(p, 'approve')}>Aprobar</button>}
          {p.status !== 'rejected' && <button className="btn sm ghost" type="button" onClick={() => act(p, 'reject')}>Rechazar</button>}
          {p.status === 'published' && <button className="btn sm ghost" type="button" onClick={() => act(p, 'pause')}>Pausar</button>}
          <Link className="btn sm ghost" to={`/propietario/editar/${p.id}`}>Editar</Link>
          <button className="btn sm danger" type="button" onClick={() => del(p)}>Eliminar</button>
        </div>
      </div>
    ))}
  </>;
}

function Usuarios() {
  const { user } = useAuth();
  const [qs, setQs] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const load = () => api<any[]>(`/admin/users?q=${encodeURIComponent(qs)}`).then(setRows).catch(e => toast(e.message));
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [qs]); // eslint-disable-line
  const patch = async (id: number, body: any) => { try { await api(`/admin/users/${id}`, { method: 'PATCH', body }); load(); } catch (e: any) { toast(e.message); } };
  return <>
    <input className="in" style={{ maxWidth: 420 }} placeholder="Buscar por nombre o correo" value={qs} onChange={e => setQs(e.target.value)} />
    <div className="tscroll"><table className="t"><thead><tr><th>Nombre</th><th>Correo</th><th>WhatsApp</th><th>Rol</th><th>Inmuebles</th><th>Estado</th><th></th></tr></thead><tbody>
      {rows.map(u => <tr key={u.id}>
        <td>{u.full_name}</td><td>{u.email}</td><td>{u.whatsapp || '—'}</td>
        <td>{u.id === user!.id ? ROLE[u.role] : <select style={{ height: 36 }} value={u.role} onChange={e => patch(u.id, { role: e.target.value })}>{Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</td>
        <td>{u.properties}</td>
        <td><span className={`status ${u.status === 'active' ? 's-published' : 's-rejected'}`}>{u.status === 'active' ? 'Activo' : 'Suspendido'}</span></td>
        <td>{u.id !== user!.id && <button className="btn sm ghost" type="button" onClick={() => patch(u.id, { status: u.status === 'active' ? 'suspended' : 'active' })}>{u.status === 'active' ? 'Suspender' : 'Reactivar'}</button>}</td>
      </tr>)}
    </tbody></table></div>
  </>;
}

function Catalogos() {
  const [ams, setAms] = useState<Amenity[]>([]);
  const [unis, setUnis] = useState<University[]>([]);
  const [na, setNa] = useState('');
  const [nu, setNu] = useState({ name: '', city: '', lat: '', lng: '' });
  const load = () => { api<Amenity[]>('/amenities').then(setAms); api<University[]>('/universities').then(setUnis); };
  useEffect(load, []);
  const run = async (fn: () => Promise<any>, ok: string) => { try { await fn(); toast(ok); load(); } catch (e: any) { toast(e.message); } };
  return <>
    <h2>Universidades</h2>
    <div className="tscroll"><table className="t"><thead><tr><th>Nombre</th><th>Ciudad</th><th>Lat, Lng</th><th></th></tr></thead><tbody>
      {unis.map(u => <tr key={u.id}><td>{u.name}</td><td>{u.city}</td><td>{u.lat}, {u.lng}</td>
        <td><button className="btn sm danger" type="button" onClick={() => confirm(`¿Eliminar ${u.name}?`) && run(() => api(`/admin/universities/${u.id}`, { method: 'DELETE' }), 'Eliminada')}>Eliminar</button></td></tr>)}
    </tbody></table></div>
    <form className="grid2 box" onSubmit={e => {
      e.preventDefault();
      if (nu.lat === '' || nu.lng === '') { toast('Marca la universidad en el mapa.'); return; }
      run(() => api('/admin/universities', { body: nu }), 'Universidad agregada').then(() => setNu({ name: '', city: '', lat: '', lng: '' }));
    }}>
      <h3 style={{ gridColumn: '1/-1', margin: 0 }}>Agregar universidad</h3>
      <label className="f">Nombre<input className="in" required value={nu.name} onChange={e => setNu({ ...nu, name: e.target.value })} /></label>
      <label className="f">Ciudad<input className="in" required value={nu.city} onChange={e => setNu({ ...nu, city: e.target.value })} /></label>
      <LocationPicker label={nu.name || 'Universidad'} center={unis[0] ? [Number(unis[0].lat), Number(unis[0].lng)] : [-17.3935, -66.157]}
        pos={nu.lat !== '' && nu.lng !== '' ? [Number(nu.lat), Number(nu.lng)] : null}
        setPos={([a, c]) => setNu(v => ({ ...v, lat: a.toFixed(6), lng: c.toFixed(6) }))}
        hint="Busca la universidad por nombre o toca el mapa sobre su entrada principal. Puedes arrastrar el pin para ajustarlo." />
      <button className="btn" style={{ gridColumn: '1/-1', justifySelf: 'start' }}>Agregar universidad</button>
    </form>
    <h2>Comodidades</h2>
    <div className="seg">{ams.map(a => <button key={a.id} type="button" title="Eliminar" onClick={() => confirm(`¿Eliminar "${a.name}"?`) && run(() => api(`/admin/amenities/${a.id}`, { method: 'DELETE' }), 'Eliminada')}>{a.name} ✕</button>)}</div>
    <form style={{ display: 'flex', gap: 8, maxWidth: 480 }} onSubmit={e => { e.preventDefault(); run(() => api('/admin/amenities', { body: { name: na } }), 'Agregada').then(() => setNa('')); }}>
      <input className="in" required minLength={2} placeholder="Nueva comodidad" value={na} onChange={e => setNa(e.target.value)} /><button className="btn">Agregar</button>
    </form>
  </>;
}

export default function Admin() {
  const [tab, setTab] = useState<'inm' | 'usr' | 'cat'>('inm');
  const [s, setS] = useState<any>(null);
  useEffect(() => { api('/admin/stats').then(setS).catch(() => {}); }, [tab]);
  return (
    <div className="page">
      <h1>Panel del superadministrador</h1>
      {s && <div className="stats">
        <div className="stat" style={FC.transport}><span>Por revisar</span><b>{s.properties.pending}</b></div>
        <div className="stat" style={FC.water}><span>Publicados</span><b>{s.properties.published}</b></div>
        <div className="stat" style={FC.internet}><span>Estudiantes</span><b>{s.users.student || 0}</b></div>
        <div className="stat" style={FC.pets}><span>Propietarios</span><b>{s.users.owner || 0}</b></div>
        <div className="stat" style={FC.garage}><span>Contactos por WhatsApp (30 días)</span><b>{s.clicks.last30}</b></div>
      </div>}
      <div className="tabs">
        <button type="button" aria-pressed={tab === 'inm'} onClick={() => setTab('inm')}>Inmuebles</button>
        <button type="button" aria-pressed={tab === 'usr'} onClick={() => setTab('usr')}>Usuarios</button>
        <button type="button" aria-pressed={tab === 'cat'} onClick={() => setTab('cat')}>Universidades y comodidades</button>
      </div>
      {tab === 'inm' && <Inmuebles />}{tab === 'usr' && <Usuarios />}{tab === 'cat' && <Catalogos />}
    </div>
  );
}
