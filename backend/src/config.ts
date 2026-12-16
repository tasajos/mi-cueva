import path from 'node:path';
import fs from 'node:fs';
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

export const config = {
  port: Number(process.env.PORT || 4000),
  db: {
    host: req('DB_HOST', 'localhost'),
    port: Number(process.env.DB_PORT || 3306),
    user: req('DB_USER', 'micueva'),
    password: req('DB_PASSWORD', ''),
    database: req('DB_NAME', 'micueva'),
  },
  jwtSecret: req('JWT_SECRET', 'dev-secret-cambiar'),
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
