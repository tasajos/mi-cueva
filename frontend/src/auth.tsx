import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api, type Role, type User } from './api';
import { resetConsulta } from './inquiry';
import { Icon } from './ui';

/** failed: no se pudo comprobar la sesión (sin conexión o error del servidor). No es lo mismo que "sin sesión". */
interface Ctx { user: User | null; ready: boolean; failed: boolean; refresh: () => Promise<void>; setUser: (u: User | null) => void; logout: () => Promise<void> }
const AuthCtx = createContext<Ctx>(null as any);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(async () => {
    try { setUser(await api<User | null>('/me')); setFailed(false); }
    catch { setUser(null); setFailed(true); }
    finally { setReady(true); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  // La cookie es HttpOnly: solo el servidor puede borrarla. Si la petición falla, la sesión sigue viva y no se limpia nada
  // (el error sube para que la interfaz lo diga). Al salir se vacían la selección y el mensaje de consulta.
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' });
    setUser(null); setFailed(false); resetConsulta();
  };
  return <AuthCtx.Provider value={{ user, ready, failed, refresh, setUser, logout }}>{children}</AuthCtx.Provider>;
}

export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user, ready, failed, refresh } = useAuth();
  const loc = useLocation();
  const [retrying, setRetrying] = useState(false);
  if (!ready) return <p className="muted" style={{ padding: 40 }}>Cargando…</p>;
  if (!user && failed) return (
    <div className="page">
      <h1>No pudimos comprobar tu sesión</h1>
      <p className="muted">Puede ser tu conexión o un problema momentáneo de Micueva. Tu sesión no se cerró.</p>
      <button className="btn" type="button" style={{ alignSelf: 'flex-start' }} disabled={retrying}
        onClick={async () => { setRetrying(true); await refresh(); setRetrying(false); }}><Icon n="right" s={16} />{retrying ? 'Reintentando…' : 'Reintentar'}</button>
    </div>
  );
  if (!user) return <Navigate to={`/ingresar?volver=${encodeURIComponent(loc.pathname)}`} replace />;
  if (!roles.includes(user.role)) return <Navigate to="/" replace />;
  return <>{children}</>;
}
