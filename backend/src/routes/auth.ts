import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { q, exec } from '../db';
import { ah, HttpError, digits } from '../util';
import { setSession, clearSession, requireAuth } from '../auth';

export const authRouter = Router();

const attempts = new Map<string, { n: number; until: number }>();
function checkRate(key: string) {
  const a = attempts.get(key);
  if (a && a.until > Date.now() && a.n >= 8) throw new HttpError(429, 'Demasiados intentos. Espera 15 minutos.');
}
function fail(key: string) {
  const a = attempts.get(key);
  if (!a || a.until < Date.now()) attempts.set(key, { n: 1, until: Date.now() + 15 * 60 * 1000 });
  else a.n++;
}

const registerSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(160),
  password: z.string().min(8, 'mínimo 8 caracteres').max(100),
  role: z.enum(['student', 'owner']),
  whatsapp: z.string().max(25).optional().nullable(),
  university_id: z.coerce.number().int().positive().optional().nullable(),
});

authRouter.post('/auth/register', ah(async (req, res) => {
  const d = registerSchema.parse(req.body);
  const wa = d.whatsapp ? digits(d.whatsapp) : null;
  if (d.role === 'owner' && (!wa || wa.length < 8)) throw new HttpError(400, 'El propietario necesita un número de WhatsApp con código de país.');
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
  const key = (req.ip || '') + '|' + d.email;
  checkRate(key);
  const [u] = await q('SELECT id, role, full_name, email, whatsapp, password_hash, status, university_id FROM users WHERE email=?', [d.email]);
  if (!u || !(await bcrypt.compare(d.password, u.password_hash))) { fail(key); throw new HttpError(401, 'Correo o contraseña incorrectos.'); }
  if (u.status !== 'active') throw new HttpError(403, 'Tu cuenta está suspendida. Escribe al equipo de Micueva.');
  attempts.delete(key);
  setSession(res, u);
  res.json({ id: u.id, role: u.role, full_name: u.full_name, email: u.email, whatsapp: u.whatsapp, university_id: u.university_id });
}));

authRouter.post('/auth/logout', (_req, res) => { clearSession(res); res.json({ ok: true }); });

authRouter.get('/me', (req, res) => { res.json(req.user ?? null); });

const profileSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  whatsapp: z.string().max(25).optional().nullable(),
  university_id: z.coerce.number().int().positive().optional().nullable(),
});
authRouter.put('/me', requireAuth, ah(async (req, res) => {
  const d = profileSchema.parse(req.body);
  await exec('UPDATE users SET full_name=?, whatsapp=?, university_id=? WHERE id=?',
    [d.full_name, d.whatsapp ? digits(d.whatsapp) : null, d.university_id ?? null, req.user!.id]);
  res.json({ ok: true });
}));

const passSchema = z.object({ current: z.string().min(1), password: z.string().min(8, 'mínimo 8 caracteres').max(100) });
authRouter.put('/me/password', requireAuth, ah(async (req, res) => {
  const d = passSchema.parse(req.body);
  const [u] = await q('SELECT password_hash FROM users WHERE id=?', [req.user!.id]);
  if (!(await bcrypt.compare(d.current, u.password_hash))) throw new HttpError(400, 'La contraseña actual no es correcta.');
  await exec('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(d.password, 10), req.user!.id]);
  res.json({ ok: true });
}));
