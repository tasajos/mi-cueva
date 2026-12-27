import { Router } from 'express';
import { z } from 'zod';
import { q, exec, pool } from '../db';
import { ah, HttpError, RateLimiter } from '../util';
import { requireRole } from '../auth';
import { AT_SQL, NOW_BO, SLOT_MIN, freeSlots, mergeHours } from '../visits';

export const visitsRouter = Router();
const student = requireRole('student');
const owner = requireRole('owner', 'specialist', 'admin');

const MAX_UPCOMING = 5;
const bookByUser = new RateLimiter(20, 60 * 60 * 1000);
const VISIBLE = "p.status='published' AND EXISTS (SELECT 1 FROM users o WHERE o.id=p.owner_id AND o.status='active')";

// ----- Turnos libres (público) y reserva (estudiante) -----
visitsRouter.get('/properties/:id/visit-slots', ah(async (req, res) => {
  const [p] = await q(`SELECT p.id, p.owner_id FROM properties p WHERE p.id=? AND ${VISIBLE}`, [Number(req.params.id)]);
  if (!p) throw new HttpError(404, 'No encontramos este inmueble.');
  const [mine] = req.user?.role === 'student'
    ? await q(`SELECT v.id, ${AT_SQL} AS at FROM visits v WHERE v.property_id=? AND v.student_id=? AND v.status='booked' AND v.starts_at > ${NOW_BO}`, [p.id, req.user.id]) : [];
  res.json({ slots: await freeSlots(p.id, p.owner_id), mine: mine ?? null });
}));

visitsRouter.post('/student/visits', student, ah(async (req, res) => {
  const d = z.object({ property_id: z.coerce.number().int().positive(), at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'horario inválido') }).parse(req.body);
  const uid = req.user!.id;
  if (!bookByUser.hit(String(uid))) throw new HttpError(429, 'Hiciste muchas reservas seguidas. Intenta de nuevo en una hora.');
  const conn = await pool.getConnection();
  const run = async (sql: string, params: any[]) => (await conn.query(sql, params))[0] as any[];
  try {
    await conn.beginTransaction();
    const [ref] = await run('SELECT owner_id FROM properties WHERE id=?', [d.property_id]);
    if (!ref) throw new HttpError(404, 'No encontramos este inmueble.');
    // Se bloquean las dos cuentas (en orden de id): dos reservas simultáneas no pueden tomar el mismo turno ni pasar los límites.
    // El anuncio se lee después y con bloqueo, para ver su estado actual
    await run('SELECT id FROM users WHERE id IN (?) ORDER BY id FOR UPDATE', [[ref.owner_id, uid]]);
    const [p] = await run(`SELECT p.id, p.owner_id, p.title FROM properties p WHERE p.id=? AND ${VISIBLE} LOCK IN SHARE MODE`, [d.property_id]);
    if (!p) throw new HttpError(409, 'Este inmueble ya no recibe visitas.');
    const mine = await run(`SELECT v.property_id, ${AT_SQL} AS at FROM visits v WHERE v.student_id=? AND v.status='booked' AND v.starts_at > ${NOW_BO} LOCK IN SHARE MODE`, [uid]);
    if (mine.some(v => v.property_id === p.id)) throw new HttpError(409, 'Ya tienes una visita agendada en este lugar. Cancélala si quieres otro horario.');
    if (mine.some(v => v.at === d.at)) throw new HttpError(409, 'Ya tienes otra visita a esa misma hora.');
    if (mine.length >= MAX_UPCOMING) throw new HttpError(400, `Puedes tener hasta ${MAX_UPCOMING} visitas pendientes. Cancela alguna para agendar otra.`);
    if (!(await freeSlots(p.id, p.owner_id, (s, a) => run(`${s} LOCK IN SHARE MODE`, a))).includes(d.at)) throw new HttpError(409, 'Ese horario ya no está libre. Elige otro.');
    const [r]: any = await conn.query('INSERT INTO visits (property_id, property_title, owner_id, student_id, starts_at) VALUES (?,?,?,?,?)', [p.id, p.title, p.owner_id, uid, d.at.replace('T', ' ')]);
    await conn.commit();
    res.status(201).json({ id: r.insertId, at: d.at });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

// ----- Mis visitas (estudiante) -----
const LIST = `v.id, v.property_id, v.property_title, ${AT_SQL} AS at, v.status, v.cancelled_by, v.cancel_reason, v.starts_at > ${NOW_BO} AS upcoming`;
const COVER = '(SELECT url FROM property_photos ph WHERE ph.property_id=v.property_id ORDER BY sort_order, id LIMIT 1) AS cover';

visitsRouter.get('/student/visits', student, ah(async (req, res) => {
  // El WhatsApp del anuncio solo va en las visitas pendientes (es el mismo que da el botón de contacto)
  res.json(await q(`SELECT ${LIST}, v.seen_by_student AS seen, o.full_name AS owner_name, ${COVER}, p.public_zone, p.city,
      IF(v.status='booked' AND v.starts_at > ${NOW_BO}, p.whatsapp, NULL) AS whatsapp
    FROM visits v JOIN users o ON o.id=v.owner_id LEFT JOIN properties p ON p.id=v.property_id
    WHERE v.student_id=? ORDER BY v.starts_at DESC LIMIT 100`, [req.user!.id]));
}));

visitsRouter.post('/student/visits/:id/cancel', student, ah(async (req, res) => {
  const r = await exec(`UPDATE visits SET status='cancelled', cancelled_by='student', seen_by_owner=0, seen_by_student=1
    WHERE id=? AND student_id=? AND status='booked' AND starts_at > ${NOW_BO}`, [Number(req.params.id), req.user!.id]);
  if (!r.affectedRows) throw new HttpError(409, 'Esta visita ya no se puede cancelar.');
  res.json({ ok: true });
}));

// ----- Visitas a mis inmuebles (propietario) -----
visitsRouter.get('/owner/visits', owner, ah(async (req, res) => {
  res.json(await q(`SELECT ${LIST}, v.seen_by_owner AS seen, s.full_name AS student_name, un.name AS university_name, ${COVER},
      IF(v.status='booked', s.whatsapp, NULL) AS whatsapp
    FROM visits v JOIN users s ON s.id=v.student_id LEFT JOIN universities un ON un.id=s.university_id
    WHERE v.owner_id=? ORDER BY v.starts_at DESC LIMIT 300`, [req.user!.id]));
}));

visitsRouter.post('/owner/visits/:id/cancel', owner, ah(async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(3, 'escribe el motivo').max(255) }).parse(req.body);
  const r = await exec(`UPDATE visits SET status='cancelled', cancelled_by='owner', cancel_reason=?, seen_by_student=0, seen_by_owner=1
    WHERE id=? AND owner_id=? AND status='booked' AND starts_at > ${NOW_BO}`, [reason, Number(req.params.id), req.user!.id]);
  if (!r.affectedRows) throw new HttpError(409, 'Esta visita ya no se puede cancelar.');
  res.json({ ok: true });
}));

// ----- Novedades (contador del menú): reservas y cancelaciones que la otra parte aún no vio -----
const side = (role: string) => role === 'student' ? { id: 'student_id', seen: 'seen_by_student' } : { id: 'owner_id', seen: 'seen_by_owner' };
visitsRouter.get('/visits/unseen', requireRole('student', 'owner', 'specialist', 'admin'), ah(async (req, res) => {
  const s = side(req.user!.role);
  const [r] = await q(`SELECT COUNT(*) AS n FROM visits WHERE ${s.id}=? AND ${s.seen}=0`, [req.user!.id]);
  res.json({ n: Number(r.n) });
}));
/** Marca solo lo mostrado y en el estado en que se mostró: una cancelación que llegue después sigue contando como nueva. */
visitsRouter.post('/visits/seen', requireRole('student', 'owner', 'specialist', 'admin'), ah(async (req, res) => {
  const ids = z.array(z.coerce.number().int().positive()).max(300).default([]);
  const d = z.object({ booked: ids, cancelled: ids }).parse(req.body ?? {});
  const s = side(req.user!.role);
  for (const st of ['booked', 'cancelled'] as const)
    if (d[st].length) await exec(`UPDATE visits SET ${s.seen}=1 WHERE ${s.id}=? AND status=? AND id IN (?)`, [req.user!.id, st, d[st]]);
  res.json({ ok: true });
}));

// ----- Horario semanal de un inmueble -----
async function own(id: number, user: { id: number; role: string }) {
  const [p] = await q('SELECT id, owner_id FROM properties WHERE id=?', [id]);
  if (!p || (p.owner_id !== user.id && user.role !== 'admin')) throw new HttpError(404, 'No encontramos este inmueble.');
  return p;
}
const readHours = (id: number) => q('SELECT weekday, start_min, end_min FROM visit_hours WHERE property_id=? ORDER BY weekday, start_min', [id]);

visitsRouter.get('/owner/properties/:id/visit-hours', owner, ah(async (req, res) => {
  const p = await own(Number(req.params.id), req.user!);
  res.json(await readHours(p.id));
}));

const min = z.coerce.number().int().min(6 * 60).max(22 * 60).multipleOf(SLOT_MIN);
visitsRouter.put('/owner/properties/:id/visit-hours', owner, ah(async (req, res) => {
  const { hours } = z.object({
    hours: z.array(z.object({ weekday: z.coerce.number().int().min(0).max(6), start_min: min, end_min: min })
      .refine(h => h.end_min > h.start_min, 'la hora final debe ser posterior a la inicial')).max(42),
  }).parse(req.body);
  const p = await own(Number(req.params.id), req.user!);
  const rows = mergeHours(hours);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('SELECT id FROM properties WHERE id=? FOR UPDATE', [p.id]);
    await conn.query('DELETE FROM visit_hours WHERE property_id=?', [p.id]);
    if (rows.length) await conn.query('INSERT INTO visit_hours (property_id, weekday, start_min, end_min) VALUES ?', [rows.map(h => [p.id, h.weekday, h.start_min, h.end_min])]);
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
  res.json(await readHours(p.id));
}));
