// Uso: npm run create-admin -- correo@dominio.com "Nombre" [contraseña]
// Si no se da contraseña, se genera una fuerte y se muestra una sola vez.
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pool, q, exec } from '../db';

async function main() {
  const [email, name = 'Superadministrador', given] = process.argv.slice(2);
  if (!email) { console.error('Falta el correo'); process.exit(1); }
  const password = given || crypto.randomBytes(18).toString('base64url');
  const hash = await bcrypt.hash(password, 12);
  const [u] = await q('SELECT id FROM users WHERE email=?', [email.toLowerCase()]);
  if (u) await exec("UPDATE users SET role='admin', status='active', password_hash=?, full_name=? WHERE id=?", [hash, name, u.id]);
  else await exec("INSERT INTO users (role, full_name, email, password_hash) VALUES ('admin',?,?,?)", [name, email.toLowerCase(), hash]);
  console.log(`Superadmin listo: ${email}`);
  if (!given) console.log(`Contraseña: ${password}`);
  await pool.end();

}
main().catch(e => { console.error(e); process.exit(1); });
