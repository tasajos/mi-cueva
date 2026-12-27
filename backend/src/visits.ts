// Agenda de visitas: el propietario define un horario semanal por inmueble y el estudiante reserva un turno de 30 minutos.
// Todas las horas son de Bolivia (UTC-4, sin horario de verano) y viajan como texto 'AAAA-MM-DDTHH:MM', sin zona horaria:
// ni el servidor (en EE. UU.) ni el navegador deben convertirlas.
import { q, exec } from './db';

export const SLOT_MIN = 30, HORIZON_DAYS = 14, NOTICE_HOURS = 3;
/** Hora actual de Bolivia en SQL, comparable con visits.starts_at. */
export const NOW_BO = '(UTC_TIMESTAMP() - INTERVAL 4 HOUR)';
export const AT_SQL = "DATE_FORMAT(v.starts_at, '%Y-%m-%dT%H:%i')";

export interface Hours { weekday: number; start_min: number; end_min: number }

/** Une los rangos que se tocan o se superponen en un mismo día. */
export function mergeHours(hs: Hours[]): Hours[] {
  const out: Hours[] = [];
  for (const h of [...hs].sort((a, b) => a.weekday - b.weekday || a.start_min - b.start_min)) {
    const last = out[out.length - 1];
    if (last && last.weekday === h.weekday && h.start_min <= last.end_min) last.end_min = Math.max(last.end_min, h.end_min);
    else out.push({ ...h });
  }
  return out;
}

/** Turnos posibles desde ahora (con aviso mínimo) hasta HORIZON_DAYS días, sin los ocupados. */
export function slotsFrom(hours: Hours[], busy: Set<string>, now = Date.now()): string[] {
  // Se trabaja con la hora de Bolivia como si fuera UTC: así Date no aplica ninguna conversión
  const bo = now - 4 * 3600e3, min = bo + NOTICE_HOURS * 3600e3;
  const day0 = Math.floor(bo / 86400e3) * 86400e3;
  const out: string[] = [];
  for (let d = 0; d < HORIZON_DAYS; d++) {
    const day = day0 + d * 86400e3, wd = new Date(day).getUTCDay();
    for (const h of hours) {
      if (h.weekday !== wd) continue;
      for (let m = h.start_min; m + SLOT_MIN <= h.end_min; m += SLOT_MIN) {
        const t = day + m * 60e3, s = new Date(t).toISOString().slice(0, 16);
        if (t >= min && !busy.has(s)) out.push(s);
      }
    }
  }
  return out.sort();
}

type Run = (sql: string, params: any[]) => Promise<any[]>;
/** Turnos libres de un inmueble. Un propietario con varios inmuebles no recibe dos visitas a la misma hora. */
export async function freeSlots(propertyId: number, ownerId: number, run: Run = q): Promise<string[]> {
  const hours = await run('SELECT weekday, start_min, end_min FROM visit_hours WHERE property_id=? ORDER BY weekday, start_min', [propertyId]);
  if (!hours.length) return [];
  const busy = await run(`SELECT ${AT_SQL} AS at FROM visits v WHERE v.owner_id=? AND v.status='booked' AND v.starts_at >= ${NOW_BO}`, [ownerId]);
  return slotsFrom(hours as Hours[], new Set(busy.map((b: any) => b.at)));
}

/** Cancela las visitas pendientes de un inmueble, de un propietario o de un estudiante, y las deja como novedad para la otra parte. */
export async function cancelUpcoming(col: 'property_id' | 'owner_id' | 'student_id', id: number, by: 'owner' | 'team', reason: string) {
  const r = await exec(`UPDATE visits SET status='cancelled', cancelled_by=?, cancel_reason=?, seen_by_student=0, seen_by_owner=?
    WHERE ${col}=? AND status='booked' AND starts_at > ${NOW_BO}`, [by, reason, by === 'owner' ? 1 : 0, id]);
  return r.affectedRows;
}
