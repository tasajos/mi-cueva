#!/usr/bin/env bash
# Todo lo de producción desde tu PC. En PowerShell usa  .\scripts\deploy.cmd  con las mismas opciones.
#   bash scripts/deploy.sh             publica los cambios ya en commit (código, paquetes de Node y base)
#   bash scripts/deploy.sh traer-db    copia la base de producción a tu MySQL local (la local se reemplaza)
#   bash scripts/deploy.sh backup      guarda una copia de la base en el servidor
#   bash scripts/deploy.sh rollback    vuelve al código anterior en el servidor
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
die() { echo "ERROR: $*" >&2; exit 1; }

load_config() {
  [ -f .deploy.env ] || die "Falta .deploy.env. Cópialo de .deploy.env.example y completa SSH_USER."
  SSH_HOST=""; SSH_PORT=22; SSH_USER=""; SSH_KEY=""
  # shellcheck disable=SC1090
  source <(tr -d '\r' < .deploy.env)
  [ -n "$SSH_HOST" ] && [ -n "$SSH_USER" ] || die "Completa SSH_HOST y SSH_USER en .deploy.env (usuario de cPanel)."
  SSH=(ssh -p "$SSH_PORT" -o ConnectTimeout=20)
  if [ -n "$SSH_KEY" ]; then SSH+=(-i "$SSH_KEY" -o IdentitiesOnly=yes); fi
  SSH+=("$SSH_USER@$SSH_HOST")
}

# Ejecuta deploy-server.sh en el servidor sin instalar nada
remote() { tr -d '\r' < scripts/deploy-server.sh | "${SSH[@]}" "bash -s -- $1"; }

publicar() {
  [ "$(git branch --show-current)" = main ] || die "Publica desde la rama main."
  [ -z "$(git status --porcelain)" ] || die "Hay cambios sin commit. Haz commit antes de publicar."
  echo "==> Subiendo main a GitHub"
  git push origin main
  bash scripts/release.sh
  echo "==> Instalando en el servidor"
  remote deploy
}

traer_db() {
  local bin="" cnf db stamp prod local_copy ans
  for d in "" /c/xampp/mysql/bin/; do
    if command -v "${d}mysql" >/dev/null && command -v "${d}mysqldump" >/dev/null; then bin="$d"; break; fi
  done
  command -v "${bin}mysql" >/dev/null || [ -n "$bin" ] || die "No encuentro mysql (¿XAMPP instalado?)."

  TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
  cnf="$TMP/db.cnf"
  # Solo se permite reemplazar una base que esté en esta PC
  db="$(node -e '
    const fs = require("fs");
    const e = require("util").parseEnv(fs.readFileSync("backend/.env", "utf8"));
    const host = e.DB_HOST || "localhost";
    if (!["localhost", "127.0.0.1", "::1"].includes(host)) { console.error("backend/.env no apunta a una base local: " + host); process.exit(1); }
    if (!/^\w+$/.test(e.DB_NAME || "")) { console.error("DB_NAME no válido en backend/.env"); process.exit(1); }
    const v = s => "\"" + String(s).replace(/\\/g, "\\\\").replace(/"/g, "\\\"") + "\"";
    fs.writeFileSync(process.argv[1], ["[client]", "host=" + v(host), "port=" + (e.DB_PORT || 3306), "user=" + v(e.DB_USER), "password=" + v(e.DB_PASSWORD || ""), ""].join("\n"), { mode: 0o600 });
    process.stdout.write(e.DB_NAME);
  ' "$cnf")"
  local my=("${bin}mysql" "--defaults-extra-file=$cnf" --default-character-set=utf8mb4)
  "${my[@]}" -e "SELECT 1" >/dev/null || die "No puedo entrar a tu MySQL local. ¿Está encendido en XAMPP?"

  mkdir -p backups
  stamp="$(date +%Y%m%d-%H%M%S)"
  prod="backups/produccion-$stamp.sql"
  echo "==> Descargando la base de producción (solo lectura)"
  remote dump > "$prod"
  tail -n 3 "$prod" | grep -q "Dump completed" || die "La descarga quedó incompleta. Tu base local no se tocó."
  echo "    Guardada en $prod ($(du -h "$prod" | cut -f1))"

  if [ "${1:-}" != "--si" ]; then
    read -r -p "Se va a reemplazar tu base local '$db'. ¿Continuar? (s/N) " ans
    case "$ans" in s|S|si|sí|Si|Sí) ;; *) echo "Cancelado. La copia quedó en $prod"; return 0 ;; esac
  fi
  if [ -n "$("${my[@]}" -N -e "SHOW DATABASES LIKE '$db'")" ]; then
    local_copy="backups/local-$stamp.sql"
    "${bin}mysqldump" "--defaults-extra-file=$cnf" --single-transaction --default-character-set=utf8mb4 "$db" > "$local_copy"
    echo "    Tu base local anterior quedó en $local_copy"
  fi

  echo "==> Cargando en tu MySQL local"
  "${my[@]}" -e "DROP DATABASE IF EXISTS \`$db\`; CREATE DATABASE \`$db\` CHARACTER SET utf8mb4"
  # Ajustes para MariaDB de XAMPP, que es más antigua que la del hosting
  sed -E -e '1{/999999/d}' -e '/^(\/\*|\)|CREATE|  `)/s/utf8mb4_(uca1400|0900)_ai_ci/utf8mb4_unicode_ci/g' "$prod" | "${my[@]}" "$db" \
    || die "Falló la carga. Tu base anterior está en ${local_copy:-(no había)}"
  echo "==> Aplicando cambios de base que producción aún no tenga"
  node backend/node_modules/tsx/dist/cli.mjs backend/src/server.ts migrate
  echo "==> Listo: '$db' local tiene los datos de producción."
}

case "${1:-publicar}" in
  publicar) load_config; publicar ;;
  traer-db) load_config; traer_db "${2:-}" ;;
  backup|rollback) load_config; remote "$1" ;;
  *) die "Opción desconocida: $1 (usa publicar, traer-db, backup o rollback)" ;;
esac
