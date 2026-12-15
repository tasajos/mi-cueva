#!/usr/bin/env bash
# Publica una nueva versión de Micueva en la rama "release" de GitHub.
# Uso (en tu PC, desde la carpeta del repo):   bash scripts/release.sh
# Luego, en la Terminal de cPanel:              ~/micueva-deploy.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [ -n "$(git status --porcelain)" ]; then
  echo "Hay cambios sin guardar (commit). Haz commit antes de publicar." >&2
  exit 1
fi

echo "==> Compilando frontend"
(cd frontend && npm ci --no-audit --no-fund && npm run build)
echo "==> Compilando backend"
(cd backend && npm ci --no-audit --no-fund && npm run build)

VERSION="$(date -u +%Y%m%d-%H%M)-$(git rev-parse --short HEAD)"
WT="$(mktemp -d)"
cleanup() { git worktree remove --force "$WT" 2>/dev/null || rm -rf "$WT"; }
trap cleanup EXIT

if git fetch -q origin release 2>/dev/null; then
  git worktree add -q -B release "$WT" origin/release
else
  git worktree add -q --orphan -b release "$WT"
fi

# Contenido de la app en el hosting (sin .env ni uploads: esos viven solo en el servidor)
find "$WT" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
mkdir -p "$WT/dist" "$WT/web"
cp backend/dist/server.js "$WT/dist/"
cp -r frontend/dist/. "$WT/web/"
cp -r database "$WT/database"
cp scripts/deploy-server.sh "$WT/deploy-server.sh"
cat > "$WT/package.json" <<JSON
{ "name": "micueva-app", "private": true, "main": "dist/server.js", "version": "$VERSION" }
JSON
echo "$VERSION" > "$WT/VERSION"

git -C "$WT" add -A
git -C "$WT" commit -q -m "Release $VERSION" || { echo "Sin cambios que publicar."; exit 0; }
git -C "$WT" push -q origin release
echo "==> Listo: versión $VERSION en la rama release."
echo "    Ahora en la Terminal de cPanel:  ~/micueva-deploy.sh"
