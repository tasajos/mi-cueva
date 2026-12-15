#!/usr/bin/env bash
# Actualiza Micueva en el hosting con la última versión de la rama "release".
# Uso en la Terminal de cPanel:
#   ~/micueva-deploy.sh            -> instala la última versión
#   ~/micueva-deploy.sh rollback   -> vuelve a la versión anterior
# Instalación (una sola vez):
#   curl -fsSL https://raw.githubusercontent.com/tasajos/mi-cueva/main/scripts/deploy-server.sh -o ~/micueva-deploy.sh && chmod +x ~/micueva-deploy.sh
set -euo pipefail
REPO="tasajos/mi-cueva"
APP_NAME="micueva-app"
APP="$HOME/$APP_NAME"
NODE="$HOME/nodevenv/$APP_NAME/22/bin/node"

restart() {
  cloudlinux-selector restart --json --interpreter nodejs --app-root "$APP_NAME" >/dev/null 2>&1 \
    || { mkdir -p "$APP/tmp"; touch "$APP/tmp/restart.txt"; }
}

if [ "${1:-}" = "rollback" ]; then
  [ -d "$APP/.prev/dist" ] || { echo "No hay versión anterior guardada." >&2; exit 1; }
  rm -rf "$APP/dist" "$APP/web"
  cp -a "$APP/.prev/dist" "$APP/.prev/web" "$APP/"
  [ -f "$APP/.prev/VERSION" ] && cp "$APP/.prev/VERSION" "$APP/VERSION"
  restart
  echo "Rollback hecho. Versión: $(cat "$APP/VERSION" 2>/dev/null || echo '?')"
  exit 0
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
echo "==> Descargando la rama release de $REPO"
curl -fsSL "https://codeload.github.com/$REPO/tar.gz/refs/heads/release" -o "$TMP/r.tgz"
tar xzf "$TMP/r.tgz" -C "$TMP"
SRC="$(find "$TMP" -mindepth 1 -maxdepth 1 -type d | head -1)"
[ -f "$SRC/dist/server.js" ] && [ -f "$SRC/web/index.html" ] || { echo "Paquete incompleto, no se cambió nada." >&2; exit 1; }

echo "==> Guardando la versión actual en .prev"
rm -rf "$APP/.prev"; mkdir -p "$APP/.prev"
cp -a "$APP/dist" "$APP/web" "$APP/.prev/" 2>/dev/null || true
[ -f "$APP/VERSION" ] && cp "$APP/VERSION" "$APP/.prev/"

echo "==> Copiando archivos (se conservan .env y uploads)"
rm -rf "$APP/dist" "$APP/web" "$APP/database"
cp -a "$SRC/dist" "$SRC/web" "$SRC/database" "$APP/"
cp "$SRC/package.json" "$SRC/VERSION" "$APP/"
# El propio script también se actualiza
[ -f "$SRC/deploy-server.sh" ] && cp "$SRC/deploy-server.sh" "$HOME/micueva-deploy.sh.new" && chmod +x "$HOME/micueva-deploy.sh.new"

echo "==> Base de datos (migraciones)"
(cd "$APP" && "$NODE" dist/server.js migrate)

echo "==> Reiniciando la app"
restart
[ -f "$HOME/micueva-deploy.sh.new" ] && mv -f "$HOME/micueva-deploy.sh.new" "$HOME/micueva-deploy.sh"
echo "==> Listo. Versión en línea: $(cat "$APP/VERSION")"
