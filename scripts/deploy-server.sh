#!/usr/bin/env bash
# Actualiza Micueva en el hosting con la última versión de la rama "release".
# Normalmente lo ejecuta scripts/deploy.sh desde la PC. También en la Terminal de cPanel:
#   ~/micueva-deploy.sh            -> instala la última versión
#   ~/micueva-deploy.sh rollback   -> vuelve al código anterior (no toca la base)
#   ~/micueva-deploy.sh backup     -> guarda una copia de la base en ~/micueva-backups
#   ~/micueva-deploy.sh dump       -> escribe la base en la salida estándar
# Instalación (una sola vez):
#   curl -fsSL https://raw.githubusercontent.com/tasajos/mi-cueva/main/scripts/deploy-server.sh -o ~/micueva-deploy.sh && chmod +x ~/micueva-deploy.sh
set -euo pipefail
REPO="tasajos/mi-cueva"
APP_NAME="micueva-app"
APP="$HOME/$APP_NAME"
BACKUPS="$HOME/micueva-backups"
KEEP_BACKUPS=10
SITE_URL="${SITE_URL:-https://micueva.chakuy.online}"
TMP=""

die() { echo "ERROR: $*" >&2; exit 1; }

find_node() {
  NODE="$HOME/nodevenv/$APP_NAME/22/bin/node"
  # Si en cPanel se cambió la versión de Node, usa la más nueva que haya
  [ -x "$NODE" ] || NODE="$(ls -d "$HOME/nodevenv/$APP_NAME"/*/bin/node 2>/dev/null | sort -V | tail -1 || true)"
  [ -n "$NODE" ] && [ -x "$NODE" ] || die "No encuentro Node en ~/nodevenv/$APP_NAME (cPanel > Setup Node.js App)."
}

restart() {
  cloudlinux-selector restart --json --interpreter nodejs --app-root "$APP_NAME" >/dev/null 2>&1 \
    || { mkdir -p "$APP/tmp"; touch "$APP/tmp/restart.txt"; }
}

# Copia completa de la base. Lee el acceso de .env sin mostrar la contraseña en la lista de procesos.
dump_db() {
  local bin db
  bin="$(command -v mariadb-dump || command -v mysqldump || true)"
  [ -n "$bin" ] || die "No encuentro mysqldump en el servidor."
  db="$(cd "$APP" && "$NODE" -e '
    const fs = require("fs");
    const e = { ...require("util").parseEnv(fs.readFileSync(".env", "utf8")), ...process.env };
    const v = s => "\"" + String(s).replace(/\\/g, "\\\\").replace(/"/g, "\\\"") + "\"";
    fs.writeFileSync(process.argv[1], ["[client]", "host=" + v(e.DB_HOST || "localhost"), "port=" + (e.DB_PORT || 3306),
      "user=" + v(e.DB_USER || "micueva"), "password=" + v(e.DB_PASSWORD || ""), ""].join("\n"), { mode: 0o600 });
    process.stdout.write(e.DB_NAME || "micueva");
  ' "$TMP/db.cnf")"
  "$bin" --defaults-extra-file="$TMP/db.cnf" --single-transaction --quick --no-tablespaces \
    --default-character-set=utf8mb4 "$db" </dev/null
}

backup_db() {
  (
    umask 077
    mkdir -p "$BACKUPS"
    f="$BACKUPS/db-$(date +%Y%m%d-%H%M%S).sql.gz"
    dump_db | gzip > "$f.tmp"
    mv "$f.tmp" "$f"
    echo "    Copia de la base: $f ($(du -h "$f" | cut -f1))"
  )
  # Conserva solo las últimas copias
  ls -1t "$BACKUPS"/db-*.sql.gz | tail -n +$((KEEP_BACKUPS + 1)) | while read -r old; do rm -f "$old"; done
}

restore_prev() {
  [ -d "$APP/.prev/dist" ] && [ -d "$APP/.prev/web" ] || die "No hay versión anterior guardada."
  local d
  for d in dist web database; do
    [ -d "$APP/.prev/$d" ] || continue
    rm -rf "${APP:?}/$d"; cp -a "$APP/.prev/$d" "$APP/"
  done
  for d in package.json VERSION; do
    if [ -f "$APP/.prev/$d" ]; then cp "$APP/.prev/$d" "$APP/$d"; fi
  done
}

rollback() {
  restore_prev
  restart
  echo "Rollback hecho. Versión: $(cat "$APP/VERSION" 2>/dev/null || echo '?')"
  echo "La base de datos no se cambió. Copias disponibles en $BACKUPS"
}

# 0 = responde la versión nueva · 1 = responde con error · 2 = sin respuesta o sigue la versión vieja
check_health() {
  local want="$1" code="" i
  for i in $(seq 1 12); do
    code="$(curl -s -m 10 -o "$TMP/health" -w '%{http_code}' "$SITE_URL/api/health" || true)"
    if [ "$code" = 200 ] && grep -qF "\"$want\"" "$TMP/health"; then return 0; fi
    sleep "${HEALTH_WAIT:-5}"
  done
  case "$code" in 5*) return 1 ;; *) return 2 ;; esac
}

deploy() {
  local src version rc d
  echo "==> Descargando la rama release de $REPO"
  curl -fsSL "https://codeload.github.com/$REPO/tar.gz/refs/heads/release" -o "$TMP/r.tgz"
  mkdir "$TMP/src"
  tar xzf "$TMP/r.tgz" -C "$TMP/src"
  src="$(find "$TMP/src" -mindepth 1 -maxdepth 1 -type d | head -1)"
  for d in dist/server.js web/index.html database/schema.sql package.json VERSION; do
    [ -f "$src/$d" ] || die "Paquete incompleto (falta $d), no se cambió nada."
  done
  version="$(tr -d '\r\n' < "$src/VERSION")"

  # Si la copia falla, se detiene aquí: todavía no se cambió nada
  echo "==> Guardando la base y la versión actual ($(cat "$APP/VERSION" 2>/dev/null || echo '?'))"
  backup_db
  rm -rf "$APP/.prev"; mkdir -p "$APP/.prev"
  for d in dist web database package.json VERSION; do
    if [ -e "$APP/$d" ]; then cp -a "$APP/$d" "$APP/.prev/"; fi
  done

  echo "==> Copiando la versión $version (se conservan .env y uploads)"
  rm -rf "$APP/dist" "$APP/web" "$APP/database"
  cp -a "$src/dist" "$src/web" "$src/database" "$APP/"
  cp "$src/package.json" "$src/VERSION" "$APP/"

  echo "==> Base de datos (solo cambios pendientes)"
  if ! (cd "$APP" && "$NODE" dist/server.js migrate </dev/null); then
    restore_prev
    die "Falló la migración. Se repuso el código anterior; revisa la base con la copia de arriba."
  fi

  echo "==> Reiniciando la app"
  restart
  rc=0; check_health "$version" || rc=$?
  if [ "$rc" = 1 ]; then
    restore_prev; restart
    die "La versión nueva responde con error. Se volvió al código anterior."
  elif [ "$rc" = 2 ]; then
    die "Los archivos están instalados, pero $SITE_URL no confirma la versión $version. Reinicia la app en cPanel o usa 'rollback'."
  fi

  # El propio script también se actualiza
  if [ -f "$src/deploy-server.sh" ]; then
    tr -d '\r' < "$src/deploy-server.sh" > "$HOME/micueva-deploy.sh.new"
    chmod +x "$HOME/micueva-deploy.sh.new"
    mv -f "$HOME/micueva-deploy.sh.new" "$HOME/micueva-deploy.sh"
  fi
  echo "==> Listo. Versión en línea: $version"
}

main() {
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  [ -d "$APP" ] || die "No existe $APP"
  find_node
  case "${1:-deploy}" in
    deploy) deploy ;;
    rollback) rollback ;;
    backup) backup_db ;;
    dump) dump_db ;;
    *) die "Opción desconocida: $1 (usa deploy, rollback, backup o dump)" ;;
  esac
}

main "$@"; exit
