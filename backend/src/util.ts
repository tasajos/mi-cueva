import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { z, ZodError } from 'zod';

export const ah = (fn: (req: Request, res: Response, next: NextFunction) => Promise<any>): RequestHandler =>
  (req, res, next) => { fn(req, res, next).catch(next); };

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: 'Revisa los datos: ' + err.issues.map(i => `${i.path.join('.') || 'dato'}: ${i.message}`).join('; ') });
  }
  if (err?.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'La foto pesa demasiado (máximo 5 MB).' });
  // Más archivos que el cupo que le queda al inmueble (ver photoGate en owner.ts)
  if (err?.code === 'LIMIT_UNEXPECTED_FILE' || err?.code === 'LIMIT_FILE_COUNT') return res.status(400).json({ error: 'Máximo 10 fotos por inmueble.' });
  console.error(err);
  res.status(err.status || 500).json({ error: err.expose ? err.message : 'Error interno. Intenta de nuevo.' });
}

export class HttpError extends Error { expose = true; constructor(public status: number, msg: string) { super(msg); } }

/** Desplaza un punto entre ~100 y ~200 m en una dirección aleatoria (privacidad del propietario). */
export function fuzz(lat: number, lng: number) {
  const d = 100 + Math.random() * 100;
  const a = Math.random() * 2 * Math.PI;
  const dLat = (d * Math.cos(a)) / 111320;
  const dLng = (d * Math.sin(a)) / (111320 * Math.cos((lat * Math.PI) / 180));
  return { lat: +(lat + dLat).toFixed(6), lng: +(lng + dLng).toFixed(6) };
}

export const digits = (s: string) => s.replace(/\D/g, '');

/** WhatsApp con código de país: solo dígitos, de 8 a 15 (E.164). La columna es VARCHAR(20). */
const waDigits = z.string().min(8, 'el WhatsApp debe tener al menos 8 dígitos, con código de país (591…)').max(15, 'el WhatsApp tiene demasiados dígitos');
export const waSchema = z.string().max(40).transform(digits).pipe(waDigits);
/** Igual que waSchema, pero vacío o null se guarda como null. */
export const waOptional = z.string().max(40).nullish().transform(v => digits(v || '') || null).pipe(waDigits.nullable());

/** Distancia que se muestra al público: en tramos de 50 m (nunca 0). */
export const roundDist = (m: number) => Math.max(50, Math.round(m / 50) * 50);

/**
 * Límite de intentos en memoria (Passenger corre un solo proceso). Cuenta el intento antes de hacer el trabajo caro,
 * así las solicitudes simultáneas también suman. Las entradas vencidas se purgan solas y hay un tope de claves.
 */
export class RateLimiter {
  private m = new Map<string, { n: number; until: number }>();
  constructor(private max: number, private windowMs: number, private maxKeys = 20000) {
    setInterval(() => this.purge(), 5 * 60 * 1000).unref();
  }
  /** Suma un intento. Devuelve false si la clave ya superó el límite. */
  hit(key: string) {
    const now = Date.now();
    let a = this.m.get(key);
    if (!a || a.until <= now) {
      if (this.m.size >= this.maxKeys) this.purge(true);
      a = { n: 0, until: now + this.windowMs };
      this.m.set(key, a);
    }
    a.n++;
    return a.n <= this.max;
  }
  /** Descuenta un intento (p. ej. un ingreso correcto no debe contar contra la IP). */
  undo(key: string) { const a = this.m.get(key); if (a && a.n > 0) a.n--; }
  reset(key: string) { this.m.delete(key); }
  private purge(force = false) {
    const now = Date.now();
    for (const [k, a] of this.m) if (a.until <= now) this.m.delete(k);
    // Si sigue lleno, descarta las más antiguas (el Map conserva el orden de inserción)
    if (force) for (const k of this.m.keys()) { if (this.m.size < this.maxKeys) break; this.m.delete(k); }
  }
}
