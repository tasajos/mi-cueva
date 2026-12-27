import { useEffect, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, RequireRole, useAuth } from './auth';
import { api } from './api';
import { Icon, LogoMark, Toaster, WaIcon, toastError } from './ui';
import owl from './assets/chakuy-owl.png';
import chakuy from './assets/chakuy-logo.png';
import Home from './pages/Home';
import Ficha from './pages/Ficha';
import Transporte from './pages/Transporte';
import Login from './pages/Login';
import { Favoritos, MisConsultas, Solicitudes } from './pages/Student';
import Especialista from './pages/Especialista';
import { SelectBar } from './inquiry';
import { MisInmuebles, Publicar, Coincidencias, Consultas } from './pages/Owner';
import { MisVisitas, VisitasPropietario } from './pages/Visitas';
import Admin from './pages/Admin';
import Perfil from './pages/Perfil';
import Comparador from './pages/Comparador';
import { useCompare } from './compare';

// visits = reservas o cancelaciones que aún no vio
// badge: 'inq' = consultas sin leer / sin responder · 'alerts' = novedades para el estudiante
type NavItem = { to: string; label: string; icon: string; badge?: 'inq' | 'alerts' | 'visits' };
const VISITS: NavItem = { to: '/propietario/visitas', label: 'Visitas', icon: 'cal', badge: 'visits' };
function navFor(role?: string): NavItem[] {
  const base: NavItem[] = [{ to: '/', label: 'Buscar', icon: 'search' }, { to: '/transporte', label: 'Rutas', icon: 'bus' }];
  if (role === 'student') return [...base, { to: '/mis-consultas', label: 'Mis consultas', icon: 'chat', badge: 'inq' }, { to: '/favoritos', label: 'Favoritos', icon: 'heart' }, { to: '/mis-visitas', label: 'Visitas', icon: 'cal', badge: 'visits' }, { to: '/mis-solicitudes', label: 'Lo que busco', icon: 'bell', badge: 'alerts' }];
  if (role === 'owner') return [...base, { to: '/propietario', label: 'Mis inmuebles', icon: 'home' }, { to: '/propietario/consultas', label: 'Consultas', icon: 'chat', badge: 'inq' }, { to: '/propietario/publicar', label: 'Publicar', icon: 'plus' }, { to: '/propietario/interesados', label: 'Interesados', icon: 'bell' }, VISITS];
  if (role === 'specialist') return [...base, { to: '/especialista', label: 'Panel', icon: 'star' }, { to: '/propietario', label: 'Inmuebles', icon: 'home' }, { to: '/propietario/consultas', label: 'Consultas', icon: 'chat', badge: 'inq' }, { to: '/propietario/publicar', label: 'Publicar', icon: 'plus' }, VISITS];
  if (role === 'admin') return [...base, { to: '/admin', label: 'Panel', icon: 'shield' }, { to: '/propietario', label: 'Inmuebles', icon: 'home' }];
  return [...base, { to: '/ingresar?modo=registro&rol=owner', label: 'Publicar mi cuarto', icon: 'plus' }];
}

const ROLE_LABEL: Record<string, string> = { student: 'Estudiante', owner: 'Propietario', specialist: 'Especialista', admin: 'Administrador' };
const ROLE_ICON: Record<string, string> = { student: 'cap', owner: 'key', specialist: 'star', admin: 'shield' };
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || '').join('') || '?';

function Header() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  const items = navFor(user?.role);
  const [unread, setUnread] = useState(0);
  const [news, setNews] = useState(0);
  const [visits, setVisits] = useState(0);
  const { ids: cmp } = useCompare();
  useEffect(() => {
    const url = user?.role === 'student' ? '/student/inquiries/unread' : (user?.role === 'owner' || user?.role === 'specialist') ? '/owner/inquiries/open' : null;
    if (url) api<{ n: number }>(url).then(r => setUnread(r.n)).catch(() => {}); else setUnread(0);
    if (user?.role === 'student') api<{ n: number }>('/student/alerts/count').then(r => setNews(r.n)).catch(() => {}); else setNews(0);
    if (user && user.role !== 'admin') api<{ n: number }>('/visits/unseen').then(r => setVisits(r.n)).catch(() => {}); else setVisits(0);
  }, [user, loc.pathname]);
  const badge = (i: NavItem) => {
    const n = i.badge === 'inq' ? unread : i.badge === 'alerts' ? news : i.badge === 'visits' ? visits : 0;
    return n > 0 ? <span className="badge">{n}</span> : null;
  };
  return (
    <>
      <header className={`top${user ? ` role-${user.role}` : ''}`}><div className="wrap bar">
        <Link className="logo" to="/" aria-label="Micueva, inicio"><LogoMark /><span>mi<em>cueva</em></span></Link>
        <nav className="topnav" aria-label="Principal">
          {items.map(i => <NavLink key={i.to} to={i.to} end><Icon n={i.icon} s={17} />{i.label}{badge(i)}</NavLink>)}
        </nav>
        {cmp.length > 0 && <NavLink className="cmpchip" to="/comparar" title="Comparar los inmuebles elegidos"><Icon n="cols" s={16} />Comparar<span>{cmp.length}</span></NavLink>}
        {user ? (
          <div className="menu">
            <button className={`who role-${user.role}`} type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="menu">
              <span className="ava" aria-hidden="true">{initials(user.full_name)}{items.slice(4).some(i => badge(i)) && <i className="avadot" />}</span>
              <span className="whotx"><b>{user.full_name.split(' ')[0]}</b><small><Icon n={ROLE_ICON[user.role] || 'user'} s={12} w={2.4} />{ROLE_LABEL[user.role] || user.role}</small></span>
              <Icon n="down" s={16} />
            </button>
            {open && (
              <div className={`pop role-${user.role}`} role="menu">
                <div className="pophead">
                  <span className="ava lg" aria-hidden="true">{initials(user.full_name)}</span>
                  <div><b>{user.full_name}</b><span className="note">{user.email}</span></div>
                </div>
                <div className="popline"><span className="navrole"><Icon n={ROLE_ICON[user.role] || 'user'} s={13} w={2.4} />Entraste como {ROLE_LABEL[user.role] || user.role}</span></div>
                {/* En el celular la barra de abajo solo tiene lugar para 4: el resto va aquí */}
                {items.slice(4).map(i => <Link key={i.to} className="monly" to={i.to}><Icon n={i.icon} s={16} />{i.label}{badge(i)}</Link>)}
                <Link to="/perfil"><Icon n="user" s={16} />Mi perfil y contraseña</Link>
                <button type="button" onClick={async () => {
                  try { await logout(); nav('/'); }
                  catch { toastError('No pudimos cerrar tu sesión. Revisa tu conexión e inténtalo de nuevo.'); }
                }}><Icon n="logout" s={16} />Cerrar sesión</button>
              </div>
            )}
          </div>
        ) : (
          <Link className="who guest" to="/ingresar"><span className="whotx"><b>Ingresar</b></span><Icon n="right" s={16} /></Link>
        )}
      </div></header>
      <nav className={`botnav${user ? ` role-${user.role}` : ''}`} aria-label="Principal móvil">
        {items.slice(0, 4).map(i => <NavLink key={i.to} to={i.to} end><Icon n={i.icon} s={20} />{i.label}{badge(i)}</NavLink>)}
      </nav>
    </>
  );
}

function TeamButton() {
  const [open, setOpen] = useState(false);
  const [num, setNum] = useState<string | null>(null);
  const [msg, setMsg] = useState('Hola equipo Chakuy, les escribo desde Micueva: ');
  useEffect(() => { api<{ teamWhatsapp: string | null }>('/config').then(c => setNum(c.teamWhatsapp)).catch(() => {}); }, []);
  const href = `https://wa.me/${num || ''}?text=${encodeURIComponent(msg)}`;
  return (
    <div className="dev">
      {open && (
        <div className="devpanel" role="dialog" aria-label="Hablar con el equipo desarrollador">
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <span className="av owl" style={{ width: 48, height: 48 }}><img src={owl} alt="" /></span>
            <div><b>Equipo Chakuy</b><div className="note">¿Dudas, ideas o problemas con Micueva? Escríbenos.</div></div>
          </div>
          <textarea value={msg} onChange={e => setMsg(e.target.value)} aria-label="Mensaje" />
          <a className="btn wa" href={href} target="_blank" rel="noopener"><WaIcon />Escribir por WhatsApp</a>
          {!num && <span className="note">El número del equipo aún no está configurado: WhatsApp te dejará elegir el contacto.</span>}
        </div>
      )}
      <button className="devbtn" type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span className="av wa"><WaIcon s={24} /></span><span className="lbl">Habla con el equipo</span>
      </button>
    </div>
  );
}

function Footer() {
  return (
    <footer className="foot"><div className="wrap">
      <span>© {new Date().getFullYear()} <b>Micueva</b>. Todos los derechos reservados.</span>
      <span className="chk">Desarrollado por <img src={chakuy} alt="Chakuy" /></span>
    </div></footer>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Header />
      <main className="wrap">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/inmueble/:id" element={<Ficha />} />
          <Route path="/transporte" element={<Transporte />} />
          <Route path="/comparar" element={<Comparador />} />
          <Route path="/ingresar" element={<Login />} />
          <Route path="/perfil" element={<RequireRole roles={['student', 'owner', 'specialist', 'admin']}><Perfil /></RequireRole>} />
          <Route path="/favoritos" element={<RequireRole roles={['student']}><Favoritos /></RequireRole>} />
          <Route path="/mis-solicitudes" element={<RequireRole roles={['student']}><Solicitudes /></RequireRole>} />
          <Route path="/mis-consultas" element={<RequireRole roles={['student']}><MisConsultas /></RequireRole>} />
          <Route path="/mis-visitas" element={<RequireRole roles={['student']}><MisVisitas /></RequireRole>} />
          <Route path="/propietario/visitas" element={<RequireRole roles={['owner', 'specialist', 'admin']}><VisitasPropietario /></RequireRole>} />
          <Route path="/propietario" element={<RequireRole roles={['owner', 'specialist', 'admin']}><MisInmuebles /></RequireRole>} />
          <Route path="/propietario/publicar" element={<RequireRole roles={['owner', 'specialist', 'admin']}><Publicar /></RequireRole>} />
          <Route path="/propietario/editar/:id" element={<RequireRole roles={['owner', 'specialist', 'admin']}><Publicar /></RequireRole>} />
          <Route path="/propietario/consultas" element={<RequireRole roles={['owner', 'specialist', 'admin']}><Consultas /></RequireRole>} />
          <Route path="/especialista" element={<RequireRole roles={['specialist']}><Especialista /></RequireRole>} />
          <Route path="/propietario/interesados" element={<RequireRole roles={['owner', 'admin']}><Coincidencias /></RequireRole>} />
          <Route path="/admin" element={<RequireRole roles={['admin']}><Admin /></RequireRole>} />
          <Route path="*" element={<div className="page"><h1>No encontramos esta página</h1><Link className="btn" to="/">Volver al inicio</Link></div>} />
        </Routes>
      </main>
      <Footer />
      <TeamButton />
      <SelectBar />
      <Toaster />
    </AuthProvider>
  );
}
