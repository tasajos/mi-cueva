import 'dotenv/config';
import path from 'node:path';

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
  teamWhatsapp: (process.env.TEAM_WHATSAPP || '').replace(/\D/g, ''),
  corsOrigin: process.env.CORS_ORIGIN || '',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
};
