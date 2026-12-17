#!/usr/bin/env bash
# 拉取 GitHub 最新源码并重建静态站，发布到 /var/www/blog
set -euo pipefail
SITE=/opt/blog-site
WEB=/var/www/blog

cd "$SITE"
git fetch --depth 50 origin main
git reset --hard origin/main
npm ci --omit=dev --no-audit --no-fund >/dev/null
node scripts/build.mjs

rm -rf "$WEB.new"
cp -r dist "$WEB.new"
rm -rf "$WEB"/*
cp -r "$WEB.new/." "$WEB/"
rm -rf "$WEB.new"
echo "[$(date -Is)] 站点已重建"
