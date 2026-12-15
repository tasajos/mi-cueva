# Micueva

Portal para que estudiantes encuentren cuartos y departamentos en alquiler cerca de su universidad.
React + Vite (frontend) · Node.js + Express + TypeScript (API) · MySQL/MariaDB.

## Estructura
- `frontend/` React + TypeScript + Leaflet (capas Calles OSM y Satélite Esri).
- `backend/` API Express (`/api/...`). En producción también sirve el frontend compilado (`WEB_DIR`) y las fotos (`/uploads`).
- `database/schema.sql` tablas · `seeds.sql` comodidades y universidades del piloto (Cochabamba) · `demo.sql` anuncios de ejemplo (opcional).

## Desarrollo local
```bash
# Base de datos
mysql -u root -e "CREATE DATABASE micueva CHARACTER SET utf8mb4"; mysql -u root micueva < database/schema.sql < database/seeds.sql
cd backend && cp .env.example .env   # completar DB_* y JWT_SECRET
npm install && npm run dev            # API en http://localhost:4000
cd ../frontend && npm install && npm run dev   # http://localhost:5173 (proxy a la API)
```
Crear superadmin: `cd backend && npm run build && node dist/create-admin.js correo@dominio "Nombre"` (genera y muestra una contraseña fuerte).

## Producción (Spaceship / cPanel)
1. `cd frontend && npm run build` y `cd backend && npm run build` (esbuild genera `dist/server.js` sin dependencias externas).
2. Subir a `~/micueva-app/`: `dist/server.js`, `dist/create-admin.js`, `package.json`, carpeta `web/` (= `frontend/dist`) y `uploads/`.
3. cPanel › Setup Node.js App: Node 22, raíz `micueva-app`, dominio `micueva.chakuy.online`, archivo de inicio `dist/server.js`.
4. Variables de entorno: `NODE_ENV=production`, `DB_HOST=localhost`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_SECRET` (largo y aleatorio),
   `WEB_DIR=/home/<usuario>/micueva-app/web`, `UPLOADS_DIR=/home/<usuario>/micueva-app/uploads`, `UPLOADS_URL=/uploads`,
   `COOKIE_SECURE=true`, `TEAM_WHATSAPP` (número del equipo Chakuy con código de país; vacío = WhatsApp deja elegir el contacto).
5. Importar `database/schema.sql` y `database/seeds.sql` (phpMyAdmin o `mysql`).

Para quitar los anuncios de ejemplo: `DELETE FROM properties WHERE title LIKE '[Demo]%';`
