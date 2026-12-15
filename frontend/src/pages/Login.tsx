import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, type University, type User } from '../api';
import { useAuth } from '../auth';
import { Icon, LogoMark, WaIcon } from '../ui';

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
  const [showPw, setShowPw] = useState(false);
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

  const reg = mode === 'registro';
  return (
    <div className="authwrap">
      <aside className="authside">
        <div className="abrand"><LogoMark /><span>mi<em>cueva</em></span></div>
        <h2>{reg ? 'Únete a la comunidad de alquiler estudiantil' : 'Tu próximo cuarto, cerca de la U'}</h2>
        <p>Cuartos, monoambientes y departamentos revisados, con mapa y contacto directo.</p>
        <ul className="aperks">
          <li><span><Icon n="pin" s={18} /></span><div><b>Distancia real a tu facultad</b>Minutos a pie y transporte cercano.</div></li>
          <li><span><Icon n="check" s={18} /></span><div><b>Publicaciones revisadas</b>Cada anuncio pasa por el equipo antes de salir.</div></li>
          <li><span><Icon n="chat" s={18} /></span><div><b>Consulta a varios a la vez</b>Pregunta hasta a 5 propietarios con un mensaje.</div></li>
        </ul>
        <span className="afoot">Sin comisiones · Hecho en Bolivia</span>
      </aside>
      <section className="authcard">
        <div className="aseg" role="tablist">
          <button type="button" role="tab" aria-selected={!reg} onClick={() => { setMode('login'); setErr(''); }}>Ingresar</button>
          <button type="button" role="tab" aria-selected={reg} onClick={() => { setMode('registro'); setErr(''); }}>Crear cuenta</button>
        </div>
        <h1>{reg ? 'Crea tu cuenta' : 'Bienvenido de nuevo'}</h1>
        <p className="muted asub">{reg ? 'Te toma menos de un minuto.' : 'Ingresa con tu correo y contraseña.'}</p>
        {reg && (
          <div className="aroles">
            <button type="button" aria-pressed={role === 'student'} onClick={() => setRole('student')}>
              <span className="ri"><Icon n="cap" s={22} /></span><span><b>Soy estudiante</b><small>Busco cuarto</small></span>
            </button>
            <button type="button" aria-pressed={role === 'owner'} onClick={() => setRole('owner')}>
              <span className="ri"><Icon n="key" s={22} /></span><span><b>Soy propietario</b><small>Publico inmuebles</small></span>
            </button>
          </div>
        )}
        <form className="aform" onSubmit={submit}>
          {reg && <label className="f">Nombre completo<span className="iw"><Icon n="user" s={18} /><input className="in" required minLength={2} value={form.full_name} onChange={set('full_name')} autoComplete="name" placeholder="Tu nombre y apellido" /></span></label>}
          <label className="f">Correo<span className="iw"><Icon n="mail" s={18} /><input className="in" type="email" required value={form.email} onChange={set('email')} autoComplete="email" placeholder="tucorreo@ejemplo.com" /></span></label>
          <label className="f">Contraseña<span className="iw"><Icon n="key" s={18} />
            <input className="in" type={showPw ? 'text' : 'password'} required minLength={reg ? 8 : 1} value={form.password} onChange={set('password')} autoComplete={reg ? 'new-password' : 'current-password'} placeholder={reg ? 'Mínimo 8 caracteres' : 'Tu contraseña'} />
            <button type="button" className="eye" aria-label={showPw ? 'Ocultar contraseña' : 'Mostrar contraseña'} onClick={() => setShowPw(v => !v)}>{showPw ? 'Ocultar' : 'Ver'}</button></span></label>
          {reg && <>
            <label className="f">WhatsApp {role === 'owner' ? '' : <span className="opt">(opcional)</span>}<span className="iw"><WaIcon s={18} /><input className="in" inputMode="tel" required={role === 'owner'} value={form.whatsapp} onChange={set('whatsapp')} placeholder="591 7xxxxxxx" /></span></label>
            {role === 'student' && <label className="f">Tu universidad <span className="opt">(opcional)</span>
              <select value={form.university_id} onChange={set('university_id')}><option value="">Elegir…</option>{unis.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>}
          </>}
          {err && <div className="alert bad">{err}</div>}
          <button className="btn abtn" disabled={busy}>{busy ? 'Un momento…' : reg ? 'Crear cuenta' : 'Ingresar'}<Icon n="send" s={18} /></button>
        </form>
        <p className="aswitch">{reg ? '¿Ya tienes cuenta? ' : '¿Primera vez en Micueva? '}
          <button type="button" onClick={() => { setMode(reg ? 'login' : 'registro'); setErr(''); }}>{reg ? 'Ingresa aquí' : 'Crea tu cuenta gratis'}</button></p>
        {!reg && <p className="note acenter">¿Olvidaste tu contraseña? Escríbenos con el botón “Habla con el equipo” y te ayudamos.</p>}
      </section>
    </div>
  );
}
