import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import { config } from './config';
import { loadUser } from './auth';
import { errorHandler } from './util';
import { publicRouter } from './routes/public';
import { authRouter } from './routes/auth';
import { ownerRouter } from './routes/owner';
import { studentRouter } from './routes/student';
import { adminRouter } from './routes/admin';
import { visitsRouter } from './routes/visits';

export function createApp() {
  const app = express();
  app.use(config.uploadsUrl, express.static(config.uploadsDir, { maxAge: '7d' }));
  // Desarrollo: las fotos que no están en esta PC se piden a producción
  if (config.mediaFallback) {
    app.get(/^\/uploads\/([\w-]+\.\w+)$/, (req, res) => res.redirect(`${config.mediaFallback}/uploads/${req.params[0]}`));
  }
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  if (config.corsOrigin) {
    app.use((req, res, next) => {
      res.setHeader('Access-Control-Allow-Origin', config.corsOrigin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      if (req.method === 'OPTIONS') return res.sendStatus(204);
      next();
    });
  }
  app.use(loadUser);
  const api = express.Router();
  api.use(publicRouter, authRouter, visitsRouter, ownerRouter, studentRouter, adminRouter);
  // La API responde en /api/... y también en /... (Passenger puede montar la app en /api y quitar o no el prefijo)
  app.use('/api', api);
  // Frontend compilado (React). Si WEB_DIR existe, Node sirve también el sitio y las rutas del SPA.
  const web = config.webDir;
  if (web && fs.existsSync(path.join(web, 'index.html'))) {
    app.use(express.static(web, { index: false, maxAge: '1h', setHeaders: (res, f) => { if (/assets[\\/]/.test(f)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); } }));
    app.get(/^\/(?!api\/).*/, (req, res, next) => req.accepts('html') ? res.sendFile(path.join(web, 'index.html')) : next());
  } else {
    app.use('/', api);
  }
  app.use((_req, res) => res.status(404).json({ error: 'Ruta no encontrada.' }));
  app.use(errorHandler);
  return app;
}
