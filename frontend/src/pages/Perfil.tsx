import { useEffect, useState, type FormEvent } from 'react';
import { api, type University } from '../api';
import { useAuth } from '../auth';
import { Icon, WaIcon, toast, toastError } from '../ui';

const ROLE_ICON: Record<string, string> = { student: 'cap', owner: 'key', specialist: 'star', admin: 'shield' };
const ROLE: Record<string, string> = { student: 'Estudiante', owner: 'Propietario', specialist: 'Especialista', admin: 'Superadministrador' };

export default function Perfil() {
  const { user, refresh } = useAuth();
  const [unis, setUnis] = useState<University[]>([]);
  const [f, setF] = useState({ full_name: user!.full_name, whatsapp: user!.whatsapp || '', university_id: String(user!.university_id || '') });
  const [pw, setPw] = useState({ current: '', password: '', again: '' });
  const [err, setErr] = useState('');
  const [ok, setOk] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const p = pw.password;
  const strength = !p ? 0 : Math.min(4, (p.length >= 8 ? 1 : 0) + (p.length >= 12 ? 1 : 0) + (/[0-9]/.test(p) && /[a-zA-Z]/.test(p) ? 1 : 0) + (/[^a-zA-Z0-9]/.test(p) || /[A-Z]/.test(p) && /[a-z]/.test(p) ? 1 : 0)) || 1;
  useEffect(() => { api<University[]>('/universities').then(setUnis).catch(() => {}); }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    try { await api('/me', { method: 'PUT', body: { ...f, university_id: f.university_id || null, whatsapp: f.whatsapp || null } }); await refresh(); toast('Perfil guardado'); }
    catch (e: any) { toastError(e.message); }
  };
  const change = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setOk(false);
    if (pw.password !== pw.again) return setErr('Las contraseñas nuevas no coinciden.');
    if (pw.password === pw.current) return setErr('La nueva contraseña debe ser distinta de la actual.');
    setBusy(true);
    try { await api('/me/password', { method: 'PUT', body: { current: pw.current, password: pw.password } }); setPw({ current: '', password: '', again: '' }); setOk(true); toast('Contraseña actualizada'); }
    catch (e: any) { setErr(e.message); toastError(e.message); } finally { setBusy(false); }
  };
  const first = user!.full_name.trim().split(/\s+/);
  const initials = (first[0]?.[0] || '') + (first[1]?.[0] || '');
  const uni = unis.find(u => String(u.id) === String(user!.university_id || ''));
  return (
    <div className="page">
      <div className={`profhero rc-${user!.role}`}>
        <span className="pav">{initials.toUpperCase()}</span>
        <div className="pinfo">
          <h1>{user!.full_name}</h1>
          <div className="pmeta"><span className={`rolepill rc-${user!.role}`}><Icon n={ROLE_ICON[user!.role] || 'user'} s={14} />{ROLE[user!.role]}</span>
            <span><Icon n="user" s={15} />{user!.email}</span>
            {user!.whatsapp && <span><WaIcon s={15} />+{user!.whatsapp}</span>}
            {uni && <span><Icon n="cap" s={15} />{uni.name}</span>}</div>
        </div>
      </div>
      <div className="profgrid">
        <form className="pcard" onSubmit={save}>
          <div className="phead"><span className="pic k-blue"><Icon n="user" s={20} /></span><div><h2>Datos personales</h2><p>Así te ven propietarios y estudiantes.</p></div></div>
          <label className="f">Nombre completo<input className="in" value={f.full_name} onChange={e => setF({ ...f, full_name: e.target.value })} required /></label>
          <label className="f">WhatsApp<small>Con código de país (591…).</small><input className="in" inputMode="tel" value={f.whatsapp} onChange={e => setF({ ...f, whatsapp: e.target.value })} /></label>
          {user!.role === 'student' && <label className="f">Universidad<select value={f.university_id} onChange={e => setF({ ...f, university_id: e.target.value })}><option value="">—</option>{unis.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>}
          <button className="btn">Guardar cambios</button>
        </form>
        <form className="pcard" onSubmit={change}>
          <div className="phead"><span className="pic k-terra"><Icon n="key" s={20} /></span><div><h2>Contraseña</h2><p>Usa al menos 8 caracteres, mezcla letras y números.</p></div></div>
          <label className="f">Contraseña actual<input className="in" type={show ? 'text' : 'password'} autoComplete="current-password" value={pw.current} onChange={e => { setOk(false); setPw({ ...pw, current: e.target.value }); }} required /></label>
          <label className="f">Nueva contraseña<input className="in" type={show ? 'text' : 'password'} autoComplete="new-password" minLength={8} value={pw.password} onChange={e => setPw({ ...pw, password: e.target.value })} required /></label>
          <div className={`meter m${strength}`}><i /><i /><i /><i /><span>{['', 'Débil', 'Regular', 'Buena', 'Fuerte'][strength]}</span></div>
          <label className="f">Repite la nueva<input className="in" type={show ? 'text' : 'password'} autoComplete="new-password" minLength={8} value={pw.again} onChange={e => setPw({ ...pw, again: e.target.value })} required /></label>
          <label className="chk"><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} /> Mostrar contraseñas</label>
          {err && <div className="alert bad">{err}</div>}
          {ok && <div className="alert ok"><b>Listo.</b> Tu contraseña se cambió. La próxima vez ingresa con la nueva.</div>}
          <button className="btn terra" disabled={busy}>{busy ? 'Guardando…' : 'Cambiar contraseña'}</button>
        </form>
      </div>
    </div>
  );
}
