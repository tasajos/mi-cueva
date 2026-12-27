// Fotos de inmuebles guardadas en Google Drive (/api/media/<id>) o en la carpeta uploads del servidor.
import fs from 'node:fs';
import path from 'node:path';
import { driveActivo, borrarDeDrive } from './drive';
import { config } from './config';
import { q, exec } from './db';
import { cancelUpcoming } from './visits';

export function removeFile(url: string) {
  const m = /^\/api\/media\/([\w-]+)$/.exec(url);
  if (m) { if (driveActivo()) borrarDeDrive(m[1]).catch(e => console.error('Drive: no se pudo borrar', m[1], e?.message)); return; }
  fs.promises.unlink(path.join(config.uploadsDir, path.basename(url))).catch(() => {});
}

/** Borra el inmueble (las filas relacionadas caen en cascada) y después sus archivos. Devuelve false si no existía. */
export async function deleteProperty(id: number, by: 'owner' | 'team' = 'team') {
  await cancelUpcoming('property_id', id, by, 'El anuncio se eliminó.');
  const photos = await q('SELECT url FROM property_photos WHERE property_id=?', [id]);
  const r = await exec('DELETE FROM properties WHERE id=?', [id]);
  if (!r.affectedRows) return false;
  photos.forEach((ph: any) => removeFile(ph.url));
  return true;
}
