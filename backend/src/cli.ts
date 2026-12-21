// Tareas de mantenimiento sin exponer contraseñas en la línea de comandos.
//   node dist/server.js migrate [--demo]          crea tablas + catálogos (+ anuncios de ejemplo)
//   node dist/server.js drive-test                prueba subir/leer/borrar en la carpeta de Drive
//   node dist/server.js create-admin correo "Nombre"   genera contraseña fuerte y la muestra una vez
//   node dist/server.js set-admin-hash correo "Nombre" '<hash bcrypt>'
//   node dist/server.js expire-listings           pausa los anuncios sin confirmar hace 45 días (cron diario de cPanel)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import mysql from 'mysql2/promise';
import { config } from './config';
import { pool, q, exec } from './db';
import { refreshTransitLines } from './routes/common';

/** Días sin confirmar tras los que un anuncio queda "por confirmar" y luego se pausa solo. */
export const CONFIRM_DAYS = 30, EXPIRE_DAYS = 45;

async function upsertAdmin(email: string, name: string, hash: string) {
  const [u] = await q('SELECT id FROM users WHERE email=?', [email.toLowerCase()]);
  // Contraseña nueva: se cierran las sesiones abiertas con la anterior
  if (u) await exec("UPDATE users SET role='admin', status='active', password_hash=?, full_name=?, session_version=session_version+1 WHERE id=?", [hash, name, u.id]);
  else await exec("INSERT INTO users (role, full_name, email, password_hash) VALUES ('admin',?,?,?)", [name, email.toLowerCase(), hash]);
}

/** Crea tablas y catálogos y aplica las migraciones pendientes. La usan `migrate` y el arranque en desarrollo. */
export async function migrateDb(demo = false) {
  // dist/../database en el hosting · src/../../database con tsx en la PC · ./database según desde dónde se ejecute
  const dir = [path.join(__dirname, '..', 'database'), path.join(__dirname, '..', '..', 'database'), path.join(process.cwd(), 'database')]
    .find(d => fs.existsSync(path.join(d, 'schema.sql')));
  if (!dir) throw new Error('No encuentro la carpeta database/');
  const conn = await mysql.createConnection({ ...config.db, multipleStatements: true, charset: 'utf8mb4' });
  await conn.query(fs.readFileSync(path.join(dir, 'schema.sql'), 'utf8'));
  // Cambios sobre tablas ya existentes (se pueden correr varias veces)
  await conn.query("ALTER TABLE users MODIFY role ENUM('student','owner','specialist','admin') NOT NULL DEFAULT 'student'");
  const [[{ n }]]: any = await conn.query('SELECT COUNT(*) AS n FROM amenities');
  if (!n) await conn.query(fs.readFileSync(path.join(dir, 'seeds.sql'), 'utf8'));
  // Cambios versionados: cada archivo de database/migrations se aplica una sola vez, en orden
  await conn.query('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(190) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
  const migDir = path.join(dir, 'migrations');
  const files = fs.existsSync(migDir) ? fs.readdirSync(migDir).filter(f => f.endsWith('.sql')).sort() : [];
  const [applied]: any = await conn.query('SELECT name FROM schema_migrations');
  const done = new Set(applied.map((r: any) => r.name));
  const pending = files.filter(f => !done.has(f));
  for (const f of pending) {
    try {
      await conn.query(fs.readFileSync(path.join(migDir, f), 'utf8'));
    } catch (e: any) {
      throw new Error(`Falló la migración ${f}: ${e.message}`);
    }
    await conn.query('INSERT INTO schema_migrations (name) VALUES (?)', [f]);
    console.log(`Migración aplicada: ${f}`);
  }
  if (!pending.length) console.log('Sin migraciones pendientes.');
  if (demo) {
    const [[{ d }]]: any = await conn.query("SELECT COUNT(*) AS d FROM properties WHERE title LIKE '[Demo]%'");
    if (!d) await conn.query(fs.readFileSync(path.join(dir, 'demo.sql'), 'utf8'));
  }
  // Líneas de transporte cerca de cada inmueble (cambian si se actualizan los datos de trufis)
  const nt = await refreshTransitLines();
  if (nt) console.log(`Transporte cercano recalculado en ${nt} inmuebles.`);
  const [t]: any = await conn.query('SHOW TABLES');
  console.log(`Base de datos lista (${t.length} tablas).`);
  await conn.end();
}

export async function runCli(args: string[]): Promise<boolean> {
  const [cmd, ...rest] = args;
  if (cmd === 'drive-test') {
    const { driveActivo, subirADrive, bajarDeDrive, borrarDeDrive } = await import('./drive');
    if (!driveActivo()) throw new Error('Drive no configurado (GOOGLE_SERVICE_ACCOUNT_KEY_FILE y GOOGLE_DRIVE_FOLDER_ID).');
    const id = await subirADrive(Buffer.from('micueva drive ok'), 'prueba-micueva.txt', 'text/plain');
    const f = await bajarDeDrive(id);
    await borrarDeDrive(id);
    console.log(`Drive OK: subida, lectura (${f.data.length} bytes) y papelera funcionan.`);
    return true;
  }
  if (cmd === 'admin-info') {
    const rows = await q("SELECT id, email, LEFT(password_hash, 7) AS h, status FROM users WHERE role='admin'");
    rows.forEach((r: any) => console.log(r.id, r.email, r.status, r.h === '$2b$10$' || r.h === '$2a$10$' ? 'cambiada desde el perfil' : 'la asignada al crearla'));
    return true;
  }
  if (cmd === 'migrate') {
    await migrateDb(rest.includes('--demo'));
  } else if (cmd === 'create-admin' || cmd === 'set-admin-hash') {
    const [email, name = 'Superadministrador', hashArg] = rest;
    if (!email) throw new Error('Falta el correo');
    const password = cmd === 'create-admin' ? crypto.randomBytes(18).toString('base64url') : '';
    const hash = cmd === 'create-admin' ? await bcrypt.hash(password, 12) : hashArg;
    if (!hash?.startsWith('$2')) throw new Error('Hash bcrypt inválido');
    await upsertAdmin(email, name, hash);
    console.log(`Superadmin listo: ${email}`);
    if (password) console.log(`Contraseña: ${password}`);
  } else if (cmd === 'expire-listings') {
    // Publicados que el propietario no confirmó en 45 días: se pausan. Al volver a publicar se confirman.
    const r = await exec(`UPDATE properties SET status='paused' WHERE status='published' AND last_confirmed_at < NOW() - INTERVAL ${EXPIRE_DAYS} DAY`);
    const [s] = await q(`SELECT COUNT(*) AS n FROM properties WHERE status='published' AND last_confirmed_at < NOW() - INTERVAL ${CONFIRM_DAYS} DAY`);
    console.log(`Anuncios pausados por falta de confirmación: ${r.affectedRows}. Por confirmar (más de ${CONFIRM_DAYS} días): ${Number(s.n)}.`);
  } else return false;
  await pool.end();
  return true;
}
