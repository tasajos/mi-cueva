import { useEffect, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, RequireRole, useAuth } from './auth';
import { api } from './api';
import { Icon, LogoMark, Toaster, WaIcon } from './ui';
import owl from './assets/chakuy-owl.png';
import chakuy from './assets/chakuy-logo.png';
import Home from './pages/Home';
import Ficha from './pages/Ficha';
import Login from './pages/Login';
import { Favoritos, Solicitudes } from './pages/Student';
import { MisInmuebles, Publicar, Coincidencias } from './pages/Owner';
import Admin from './pages/Admin';
import Perfil from './pages/Perfil';

function navFor(role?: string) {
  const base = [{ to: '/', label: 'Buscar', icon: 'search' }];
  if (role === 'student') return [...base, { to: '/favoritos', label: 'Favoritos', icon: 'heart' }, { to: '/mis-solicitudes', label: 'Lo que busco', icon: 'bell' }];
  if (role === 'owner') return [...base, { to: '/propietario', label: 'Mis inmuebles', icon: 'home' }, { to: '/propietario/publicar', label: 'Publicar', icon: 'plus' }, { to: '/propietario/interesados', label: 'Interesados', icon: 'bell' }];
  if (role === 'admin') return [...base, { to: '/admin', label: 'Panel', icon: 'shield' }, { to: '/propietario', label: 'Inmuebles', icon: 'home' }];
  return [...base, { to: '/ingresar?modo=registro&rol=owner', label: 'Publicar mi cuarto', icon: 'plus' }];
}

function Header() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  const items = navFor(user?.role);
  return (
    <>
      <header className="top"><div className="wrap bar">
        <Link className="logo" to="/" aria-label="Micueva, inicio"><LogoMark /><span>mi<em>cueva</em></span></Link>
        <nav className="topnav" aria-label="Principal">
          {items.map(i => <NavLink key={i.to} to={i.to} end>{i.label}</NavLink>)}
        </nav>
        {user ? (
          <div className="menu">
            <button className="who" type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}>
              <span>{user.full_name.split(' ')[0]}</span><i aria-hidden="true"><Icon n="user" s={16} /></i>
            </button>
            {open && (
              <div className="pop">
                <span className="note" style={{ padding: '6px 12px' }}>{user.email}</span>
                <Link to="/perfil">Mi perfil y contraseña</Link>
                <button type="button" onClick={async () => { await logout(); nav('/'); }}>Cerrar sesión</button>
              </div>
            )}
          </div>
        ) : (
          <Link className="who" to="/ingresar"><span>Ingresar</span><i aria-hidden="true">→</i></Link>
        )}
      </div></header>
      <nav className="botnav" aria-label="Principal móvil">
        {items.slice(0, 4).map(i => <NavLink key={i.to} to={i.to} end><Icon n={i.icon} s={20} />{i.label}</NavLink>)}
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
          <Route path="/ingresar" element={<Login />} />
          <Route path="/perfil" element={<RequireRole roles={['student', 'owner', 'admin']}><Perfil /></RequireRole>} />
          <Route path="/favoritos" element={<RequireRole roles={['student']}><Favoritos /></RequireRole>} />
          <Route path="/mis-solicitudes" element={<RequireRole roles={['student']}><Solicitudes /></RequireRole>} />
          <Route path="/propietario" element={<RequireRole roles={['owner', 'admin']}><MisInmuebles /></RequireRole>} />
          <Route path="/propietario/publicar" element={<RequireRole roles={['owner', 'admin']}><Publicar /></RequireRole>} />
          <Route path="/propietario/editar/:id" element={<RequireRole roles={['owner', 'admin']}><Publicar /></RequireRole>} />
          <Route path="/propietario/interesados" element={<RequireRole roles={['owner', 'admin']}><Coincidencias /></RequireRole>} />
          <Route path="/admin" element={<RequireRole roles={['admin']}><Admin /></RequireRole>} />
          <Route path="*" element={<div className="page"><h1>No encontramos esta página</h1><Link className="btn" to="/">Volver al inicio</Link></div>} />
        </Routes>
      </main>
      <Footer />
      <TeamButton />
      <Toaster />
    </AuthProvider>
  );
}
