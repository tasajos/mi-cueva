import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, type University, type User } from '../api';
import { useAuth } from '../auth';
import { FC, Icon } from '../ui';

export default function Login() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { user, setUser } = useAuth();
  const [mode, setMode] = useState<'login' | 'registro'>(sp.get('modo') === 'registro' ? 'registro' : 'login');
  const [role, setRole] = useState<'student' | 'owner'>(sp.get('rol') === 'owner' ? 'owner' : 'student');
  const [unis, setUnis] = useState<University[]>([]);
  const [form, setForm] = useState({ full_name: '', email: '', password: '', whatsapp: '', university_id: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<University[]>('/universities').then(setUnis).catch(() => {}); }, []);
  const home = (u: User) => sp.get('volver') || (u.role === 'owner' ? '/propietario' : u.role === 'admin' ? '/admin' : u.role === 'specialist' ? '/especialista' : '/');
  useEffect(() => { if (user) nav(home(user), { replace: true }); }, [user]); // eslint-disable-line
  const set = (k: string) => (e: any) => setForm(f => ({ ...f, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const u = mode === 'login'
        ? await api<User>('/auth/login', { body: { email: form.email, password: form.password } })
        : await api<User>('/auth/register', { body: { ...form, role, university_id: form.university_id || null, whatsapp: form.whatsapp || null } });
      setUser(u);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="page">
      <h1>{mode === 'login' ? 'Ingresa a Micueva' : 'Crea tu cuenta'}</h1>
      <div className="tabs">
        <button type="button" aria-pressed={mode === 'login'} onClick={() => setMode('login')}>Ya tengo cuenta</button>
        <button type="button" aria-pressed={mode === 'registro'} onClick={() => setMode('registro')}>Soy nuevo</button>
      </div>
      {mode === 'registro' && (
        <div className="roles">
          <button type="button" style={FC.internet} aria-pressed={role === 'student'} onClick={() => setRole('student')}>
            <span className="ri"><Icon n="cap" s={28} /></span><b>Soy estudiante</b><span>Busco cuarto, guardo favoritos y aviso qué necesito.</span>
          </button>
          <button type="button" style={FC.pets} aria-pressed={role === 'owner'} onClick={() => setRole('owner')}>
            <span className="ri"><Icon n="home" s={28} /></span><b>Soy propietario</b><span>Publico cuartos o departamentos y recibo mensajes por WhatsApp.</span>
          </button>
        </div>
      )}
      <form className="form narrow" onSubmit={submit}>
        {mode === 'registro' && <label className="f">Nombre completo<input className="in" required minLength={2} value={form.full_name} onChange={set('full_name')} autoComplete="name" /></label>}
        <label className="f">Correo<input className="in" type="email" required value={form.email} onChange={set('email')} autoComplete="email" /></label>
        <label className="f">Contraseña{mode === 'registro' && <small>Mínimo 8 caracteres.</small>}
          <input className="in" type="password" required minLength={mode === 'registro' ? 8 : 1} value={form.password} onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
        {mode === 'registro' && <>
          <label className="f">WhatsApp {role === 'owner' ? '' : '(opcional)'}<small>Con código de país, por ejemplo 591 70000000.</small>
            <input className="in" inputMode="tel" required={role === 'owner'} value={form.whatsapp} onChange={set('whatsapp')} placeholder="591 7xxxxxxx" /></label>
          {role === 'student' && <label className="f">Tu universidad (opcional)
            <select value={form.university_id} onChange={set('university_id')}><option value="">Elegir…</option>{unis.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>}
        </>}
        {err && <div className="err">{err}</div>}
        <button className="btn terra" disabled={busy}>{busy ? 'Un momento…' : mode === 'login' ? 'Ingresar' : 'Crear cuenta'}</button>
        {mode === 'login' && <p className="note">¿Olvidaste tu contraseña? Usa el botón “Habla con el equipo” y te ayudamos a recuperarla.</p>}
      </form>
    </div>
  );
}
