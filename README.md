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

## Publicar cambios (un solo comando)
Una sola vez: copiar `.deploy.env.example` a `.deploy.env` y poner en `SSH_USER` el usuario de cPanel. Git ignora ese archivo.

Con los cambios ya en commit en `main`, desde PowerShell:

| Comando | Qué hace |
|---|---|
| `.\scripts\deploy.cmd` | Publica en producción |
| `.\scripts\deploy.cmd traer-db` | Copia la base de producción a la PC (reemplaza la local y guarda antes una copia en `backups/`) |
| `.\scripts\deploy.cmd backup` | Guarda una copia de la base en el servidor |
| `.\scripts\deploy.cmd rollback` | Vuelve al código anterior (no toca la base) |

En Git Bash es igual con `bash scripts/deploy.sh`. Publicar hace esto:
1. Sube `main`, reinstala paquetes de Node solo si cambió algún `package-lock.json`, compila y sube el paquete a la rama `release`.
2. En el servidor guarda una copia de la base en `~/micueva-backups` (conserva 10) y la versión anterior del código.
3. Instala los archivos (conserva `.env` y `uploads/`), aplica los cambios de base pendientes y reinicia.
4. Comprueba en `/api/health` que responda la versión nueva. Si falla la migración o la app da error, repone el código anterior.

El servidor no necesita `npm install`: los paquetes van dentro de `dist/server.js`.
Los cambios de tablas existentes van en `database/migrations/` (ver su README).

También se puede hacer en dos pasos: `bash scripts/release.sh` en la PC y `~/micueva-deploy.sh` en la Terminal de cPanel.

Instalar el script en el hosting a mano (opcional, `deploy` ya lo hace):
`curl -fsSL https://raw.githubusercontent.com/tasajos/mi-cueva/main/scripts/deploy-server.sh -o ~/micueva-deploy.sh && chmod +x ~/micueva-deploy.sh`

## Producción (Spaceship / cPanel), instalación inicial
1. cPanel › Setup Node.js App: Node 22, raíz `micueva-app`, dominio `micueva.chakuy.online`, archivo de inicio `dist/server.js`.
2. Crear `~/micueva-app/.env` (chmod 600) con: `NODE_ENV=production`, `DB_HOST=localhost`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_SECRET` (largo y aleatorio),
   `WEB_DIR=/home/<usuario>/micueva-app/web`, `UPLOADS_DIR=/home/<usuario>/micueva-app/uploads`, `UPLOADS_URL=/uploads`,
   `COOKIE_SECURE=true`, `TEAM_WHATSAPP` (número del equipo Chakuy con código de país; vacío = WhatsApp deja elegir el contacto).
3. Fotos en Google Drive (opcional; sin esto se guardan en `uploads/`): en `.env` poner
   `GOOGLE_SERVICE_ACCOUNT_KEY_FILE=credenciales/drive.json` (ruta relativa a `~/micueva-app`, chmod 600, no va a git) y
   `GOOGLE_DRIVE_FOLDER_ID=<id de la carpeta micueva en la unidad compartida>`. La cuenta de servicio debe ser "Gestor de contenido" de la unidad.
4. Correr `~/micueva-deploy.sh` (crea las tablas y catálogos). Superadmin: `node dist/server.js create-admin correo "Nombre"` dentro de `~/micueva-app`.

Para quitar los anuncios de ejemplo: `DELETE FROM properties WHERE title LIKE '[Demo]%';`
