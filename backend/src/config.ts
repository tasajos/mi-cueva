import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import dotenv from 'dotenv';

// Carga .env junto a la app (dist/../.env) o desde el directorio actual
for (const f of [path.join(__dirname, '..', '.env'), path.join(process.cwd(), '.env')]) {
  if (fs.existsSync(f)) { dotenv.config({ path: f, quiet: true } as any); break; }
}

const req = (k: string, def?: string) => {
  const v = process.env[k] ?? def;
  if (v === undefined) throw new Error(`Falta la variable de entorno ${k}`);
  return v;
};

const isProd = process.env.NODE_ENV === 'production';

// Secreto de los JWT: en producción es obligatorio y fuerte. Con uno conocido se pueden falsificar sesiones de admin.
// Generar uno: openssl rand -base64 48
const WEAK_SECRETS = ['dev-secret-cambiar', 'una-cadena-larga-y-aleatoria'];
function jwtSecret(): { secret: string; problem: string } {
  const v = (process.env.JWT_SECRET || '').trim();
  const problem = !v ? 'Falta JWT_SECRET'
    : WEAK_SECRETS.includes(v) ? 'JWT_SECRET tiene el valor de ejemplo'
    : v.length < 32 ? 'JWT_SECRET mide menos de 32 caracteres' : '';
  if (!problem) return { secret: v, problem: '' };
  if (isProd) return { secret: '', problem };
  // Desarrollo: secreto aleatorio por proceso (las sesiones se pierden al reiniciar la API)
  console.warn(`Aviso: ${problem}. Uso un secreto aleatorio temporal; en producción la API no arrancaría. Genera uno con: openssl rand -base64 48`);
  return { secret: crypto.randomBytes(48).toString('base64'), problem: '' };
}
const jwt = jwtSecret();

export const config = {
  isProd,
  port: Number(process.env.PORT || 4000),
  db: {
    host: req('DB_HOST', 'localhost'),
    port: Number(process.env.DB_PORT || 3306),
    user: req('DB_USER', 'micueva'),
    password: req('DB_PASSWORD', ''),
    database: req('DB_NAME', 'micueva'),
  },
  jwtSecret: jwt.secret,
  /** Si no está vacío, la API no debe arrancar (producción sin un JWT_SECRET válido). */
  jwtProblem: jwt.problem,
  uploadsDir: path.resolve(process.env.UPLOADS_DIR || './uploads'),
  webDir: process.env.WEB_DIR ? path.resolve(process.env.WEB_DIR) : '',
  uploadsUrl: (process.env.UPLOADS_URL || '/uploads').replace(/\/$/, ''),
  mediaFallback: (process.env.MEDIA_FALLBACK_URL || '').replace(/\/$/, ''),
  teamWhatsapp: (process.env.TEAM_WHATSAPP || '').replace(/\D/g, ''),
  corsOrigin: process.env.CORS_ORIGIN || '',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  drive: {
    keyFile: process.env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE ? path.resolve(path.join(__dirname, '..'), process.env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE) : '',
    folderId: (process.env.GOOGLE_DRIVE_FOLDER_ID || '').replace(/^.*folders\//, '').replace(/[?#].*$/, ''),
  },
};
