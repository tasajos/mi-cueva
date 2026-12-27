import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from './config';
import { q } from './db';

export type Role = 'student' | 'owner' | 'specialist' | 'admin';
export interface AuthUser { id: number; role: Role; full_name: string; email: string; whatsapp: string | null; university_id: number | null }
declare global { namespace Express { interface Request { user?: AuthUser; authError?: unknown } } }

const COOKIE = 'mc_session';

/** session_version va en el token: al cambiar o restablecer la contraseña se incrementa y los tokens viejos dejan de valer. */
export function setSession(res: Response, u: { id: number; role: Role; session_version?: number | null }) {
  const token = jwt.sign({ sub: u.id, role: u.role, sv: Number(u.session_version || 0) }, config.jwtSecret, { expiresIn: '7d' });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, maxAge: 7 * 24 * 3600 * 1000, path: '/' });
}
export function clearSession(res: Response) { res.clearCookie(COOKIE, { path: '/' }); }

export async function loadUser(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  if (!token) return next();
  let p: any;
  try { p = jwt.verify(token, config.jwtSecret); } catch { return next(); /* sesión inválida o vencida */ }
  try {
    const [u] = await q<AuthUser & { status: string; session_version: number }>('SELECT id, role, full_name, email, whatsapp, university_id, status, session_version FROM users WHERE id=?', [p.sub]);
    // Los tokens anteriores a session_version no traen "sv": cuentan como versión 0
    if (u && u.status === 'active' && Number(p.sv || 0) === Number(u.session_version || 0)) {
      req.user = { id: u.id, role: u.role, full_name: u.full_name, email: u.email, whatsapp: u.whatsapp, university_id: u.university_id };
    }
  } catch (e) {
    // Un fallo de la base no es "sin sesión": las rutas que necesitan la cuenta (y /me) responden 500 para que la
    // interfaz ofrezca reintentar. Las públicas siguen como visitante y cerrar sesión funciona igual.
    req.authError = e;
  }
  next();
}

export const requireAuth = (req: Request, res: Response, next: NextFunction) =>
  req.user ? next() : req.authError ? next(req.authError) : res.status(401).json({ error: 'Necesitas iniciar sesión.' });

export const requireRole = (...roles: Role[]) => (req: Request, res: Response, next: NextFunction) => {
  if (!req.user && req.authError) return next(req.authError);
  if (!req.user) return res.status(401).json({ error: 'Necesitas iniciar sesión.' });
  if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'No tienes permiso para esto.' });
  next();
};
