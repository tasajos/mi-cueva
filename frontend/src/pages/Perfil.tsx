import { useEffect, useState, type FormEvent } from 'react';
import { api, type University } from '../api';
import { useAuth } from '../auth';
import { toast } from '../ui';

const ROLE: Record<string, string> = { student: 'Estudiante', owner: 'Propietario', admin: 'Superadministrador' };

export default function Perfil() {
  const { user, refresh } = useAuth();
  const [unis, setUnis] = useState<University[]>([]);
  const [f, setF] = useState({ full_name: user!.full_name, whatsapp: user!.whatsapp || '', university_id: String(user!.university_id || '') });
  const [pw, setPw] = useState({ current: '', password: '', again: '' });
  const [err, setErr] = useState('');
  useEffect(() => { api<University[]>('/universities').then(setUnis).catch(() => {}); }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    try { await api('/me', { method: 'PUT', body: { ...f, university_id: f.university_id || null, whatsapp: f.whatsapp || null } }); await refresh(); toast('Perfil guardado'); }
    catch (e: any) { toast(e.message); }
  };
  const change = async (e: FormEvent) => {
    e.preventDefault(); setErr('');
    if (pw.password !== pw.again) return setErr('Las contraseñas nuevas no coinciden.');
    try { await api('/me/password', { method: 'PUT', body: { current: pw.current, password: pw.password } }); setPw({ current: '', password: '', again: '' }); toast('Contraseña actualizada'); }
    catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="page">
      <h1>Mi perfil</h1>
      <p className="muted">{user!.email} · {ROLE[user!.role]}</p>
      <form className="form narrow box" onSubmit={save}>
        <label className="f">Nombre completo<input className="in" value={f.full_name} onChange={e => setF({ ...f, full_name: e.target.value })} required /></label>
        <label className="f">WhatsApp<small>Con código de país (591…).</small><input className="in" value={f.whatsapp} onChange={e => setF({ ...f, whatsapp: e.target.value })} /></label>
        {user!.role === 'student' && <label className="f">Universidad<select value={f.university_id} onChange={e => setF({ ...f, university_id: e.target.value })}><option value="">—</option>{unis.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>}
        <button className="btn">Guardar</button>
      </form>
      <h2>Cambiar contraseña</h2>
      <form className="form narrow box" onSubmit={change}>
        <label className="f">Contraseña actual<input className="in" type="password" autoComplete="current-password" value={pw.current} onChange={e => setPw({ ...pw, current: e.target.value })} required /></label>
        <label className="f">Nueva contraseña<small>Mínimo 8 caracteres.</small><input className="in" type="password" autoComplete="new-password" minLength={8} value={pw.password} onChange={e => setPw({ ...pw, password: e.target.value })} required /></label>
        <label className="f">Repite la nueva<input className="in" type="password" autoComplete="new-password" minLength={8} value={pw.again} onChange={e => setPw({ ...pw, again: e.target.value })} required /></label>
        {err && <div className="err">{err}</div>}
        <button className="btn terra">Cambiar contraseña</button>
      </form>
    </div>
  );
}
