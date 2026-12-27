import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { q, exec } from '../db';
import { ah, HttpError, RateLimiter, waOptional } from '../util';
import { setSession, clearSession, requireAuth } from '../auth';

export const authRouter = Router();

// Contadores independientes: por cuenta (ataque a un correo desde muchas IP) y por IP (muchos correos desde una IP)
const MIN15 = 15 * 60 * 1000;
const loginByEmail = new RateLimiter(8, MIN15);
const loginByIp = new RateLimiter(30, MIN15);
const registerByIp = new RateLimiter(10, 60 * 60 * 1000);

const registerSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(160),
  password: z.string().min(8, 'mínimo 8 caracteres').max(100),
  role: z.enum(['student', 'owner']),
  whatsapp: waOptional,
  university_id: z.coerce.number().int().positive().optional().nullable(),
});

authRouter.post('/auth/register', ah(async (req, res) => {
  if (!registerByIp.hit(req.ip || '')) throw new HttpError(429, 'Demasiados registros desde esta conexión. Intenta en una hora.');
  const d = registerSchema.parse(req.body);
  const wa = d.whatsapp;
  if (d.role === 'owner' && !wa) throw new HttpError(400, 'El propietario necesita un número de WhatsApp con código de país.');
  const exists = await q('SELECT id FROM users WHERE email=?', [d.email]);
  if (exists.length) throw new HttpError(409, 'Ya existe una cuenta con ese correo.');
  const hash = await bcrypt.hash(d.password, 10);
  const r = await exec('INSERT INTO users (role, full_name, email, password_hash, whatsapp, university_id) VALUES (?,?,?,?,?,?)',
    [d.role, d.full_name, d.email, hash, wa, d.university_id ?? null]);
  setSession(res, { id: r.insertId, role: d.role });
  res.status(201).json({ id: r.insertId, role: d.role, full_name: d.full_name, email: d.email, whatsapp: wa });
}));

const loginSchema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1) });

authRouter.post('/auth/login', ah(async (req, res) => {
  const d = loginSchema.parse(req.body);
  const ip = req.ip || '';
  // Se cuenta antes de comparar la contraseña: las solicitudes simultáneas no se saltan el límite
  const okIp = loginByIp.hit(ip), okEmail = loginByEmail.hit(d.email);
  if (!okIp || !okEmail) throw new HttpError(429, 'Demasiados intentos. Espera 15 minutos.');
  const [u] = await q('SELECT id, role, full_name, email, whatsapp, password_hash, status, university_id, session_version FROM users WHERE email=?', [d.email]);
  if (!u || !(await bcrypt.compare(d.password, u.password_hash))) throw new HttpError(401, 'Correo o contraseña incorrectos.');
  loginByIp.undo(ip); loginByEmail.reset(d.email);
  if (u.status !== 'active') throw new HttpError(403, 'Tu cuenta está suspendida. Escribe al equipo de Micueva.');
  setSession(res, u);
  res.json({ id: u.id, role: u.role, full_name: u.full_name, email: u.email, whatsapp: u.whatsapp, university_id: u.university_id });
}));

authRouter.post('/auth/logout', (_req, res) => { clearSession(res); res.json({ ok: true }); });

// Si la base falló al leer la sesión, /me responde 500 (no "sin sesión") para que la interfaz ofrezca reintentar
authRouter.get('/me', (req, res, next) => { if (req.authError) return next(req.authError); res.json(req.user ?? null); });

const profileSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  whatsapp: waOptional,
  university_id: z.coerce.number().int().positive().optional().nullable(),
});
authRouter.put('/me', requireAuth, ah(async (req, res) => {
  const d = profileSchema.parse(req.body);
  await exec('UPDATE users SET full_name=?, whatsapp=?, university_id=? WHERE id=?',
    [d.full_name, d.whatsapp, d.university_id ?? null, req.user!.id]);
  res.json({ ok: true });
}));

const passSchema = z.object({ current: z.string().min(1), password: z.string().min(8, 'mínimo 8 caracteres').max(100) });
authRouter.put('/me/password', requireAuth, ah(async (req, res) => {
  const d = passSchema.parse(req.body);
  const [u] = await q('SELECT password_hash FROM users WHERE id=?', [req.user!.id]);
  if (!(await bcrypt.compare(d.current, u.password_hash))) throw new HttpError(400, 'La contraseña actual no es correcta.');
  // Cierra las demás sesiones (session_version+1) y reemite la cookie para no perder la actual
  await exec('UPDATE users SET password_hash=?, session_version=session_version+1 WHERE id=?', [await bcrypt.hash(d.password, 10), req.user!.id]);
  const [nu] = await q('SELECT id, role, session_version FROM users WHERE id=?', [req.user!.id]);
  setSession(res, nu);
  res.json({ ok: true });
}));
