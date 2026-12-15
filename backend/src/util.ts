import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { ZodError } from 'zod';

export const ah = (fn: (req: Request, res: Response, next: NextFunction) => Promise<any>): RequestHandler =>
  (req, res, next) => { fn(req, res, next).catch(next); };

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: 'Revisa los datos: ' + err.issues.map(i => `${i.path.join('.') || 'dato'}: ${i.message}`).join('; ') });
  }
  if (err?.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'La foto pesa demasiado (máximo 5 MB).' });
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
