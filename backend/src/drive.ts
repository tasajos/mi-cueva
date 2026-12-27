import fs from 'node:fs';
import { Readable } from 'node:stream';
import { drive as crearDrive, auth } from '@googleapis/drive';
import { config } from './config';

// Fotos en Google Drive (unidad compartida) con una cuenta de servicio.
// La API las descarga y las sirve en /api/media/:id; nunca se comparten públicamente.
let cliente: ReturnType<typeof crearDrive> | null = null;

export const driveActivo = () => !!(config.drive.keyFile && config.drive.folderId);

function obtener() {
  if (cliente) return cliente;
  const clave = JSON.parse(fs.readFileSync(config.drive.keyFile, 'utf8'));
  const jwt = new auth.JWT({ email: clave.client_email, key: clave.private_key, scopes: ['https://www.googleapis.com/auth/drive'] });
  cliente = crearDrive({ version: 'v3', auth: jwt });
  return cliente;
}

export async function subirADrive(buffer: Buffer, name: string, mimeType: string): Promise<string> {
  const r = await obtener().files.create({
    requestBody: { name, parents: [config.drive.folderId] },
    media: { mimeType, body: Readable.from(buffer) },
    fields: 'id',
    supportsAllDrives: true,
  });
  return r.data.id!;
}

export async function bajarDeDrive(id: string): Promise<{ data: Buffer; type: string }> {
  const r = await obtener().files.get({ fileId: id, alt: 'media', supportsAllDrives: true }, { responseType: 'arraybuffer' });
  return { data: Buffer.from(r.data as ArrayBuffer), type: String((r.headers as any)['content-type'] || 'image/jpeg') };
}

// A la papelera (se puede recuperar 30 días)
export async function borrarDeDrive(id: string) {
  await obtener().files.update({ fileId: id, supportsAllDrives: true, requestBody: { trashed: true } });
}

// Caché en memoria de las fotos más vistas
const cache = new Map<string, { data: Buffer; type: string }>();
let bytes = 0;
const MAX = Number(process.env.MEDIA_CACHE_MB || 64) * 1024 * 1024;
// Descargas en curso: dos pedidos simultáneos de la misma foto comparten una sola descarga (y el contador de bytes no se duplica)
const inflight = new Map<string, Promise<{ data: Buffer; type: string }>>();
export async function fotoDrive(id: string) {
  const hit = cache.get(id);
  if (hit) { cache.delete(id); cache.set(id, hit); return hit; }
  let p = inflight.get(id);
  if (!p) {
    p = bajarDeDrive(id).then(f => {
      const old = cache.get(id);
      if (old) { cache.delete(id); bytes -= old.data.length; }
      cache.set(id, f); bytes += f.data.length;
      for (const [k, v] of cache) { if (bytes <= MAX) break; cache.delete(k); bytes -= v.data.length; }
      return f;
    }).finally(() => inflight.delete(id));
    inflight.set(id, p);
  }
  return p;
}
