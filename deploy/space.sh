#!/usr/bin/env bash
set -euo pipefail

out="${1:?usage: deploy/space.sh <space-repo-dir>}"
root="$(cd "$(dirname "$0")/.." && pwd)"

mkdir -p "$out/apps/api" "$out/apps/web"
rm -rf "$out/apps/api/src"

cp "$root/package.json" "$root/bun.lock" "$root/tsconfig.base.json" "$root/.dockerignore" "$out/"
cp "$root/apps/api/Dockerfile" "$out/Dockerfile"
cp "$root/apps/api/package.json" "$out/apps/api/"
cp "$root/apps/web/package.json" "$out/apps/web/"
cp -R "$root/apps/api/src" "$out/apps/api/src"

cat > "$out/README.md" <<'EOF'
---
title: ViralLens API
sdk: docker
app_port: 7860
pinned: false
---

API for ViralLens, chat with your documents. Source and docs: see the main repository.
EOF
