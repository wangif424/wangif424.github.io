#!/usr/bin/env bash
# 拉取 GitHub 最新源码并重建静态站，发布到 /var/www/blog
# 由 cron 定时触发，或由 blog-api 在写库后即时触发；用 flock 串行化，避免并发重建互相踩 git/npm
set -euo pipefail
SITE=/opt/blog-site
WEB=/var/www/blog
LOG=/var/log/blog-rebuild.log

mkdir -p /var/lock
exec 9>/var/lock/blog-rebuild.lock
if ! flock -n 9; then
  echo "[$(date -Is)] 已有重建任务在执行，本次跳过" >> "$LOG"
  exit 0
fi
exec >>"$LOG" 2>&1
echo "[$(date -Is)] 开始重建"

cd "$SITE"
git fetch --depth 50 origin main
git reset --hard origin/main
npm ci --omit=dev --no-audit --no-fund >/dev/null || npm install --omit=dev --no-audit --no-fund >/dev/null
node scripts/build.mjs

rm -rf "$WEB.new"
cp -r dist "$WEB.new"
rm -rf "$WEB"/*
cp -r "$WEB.new/." "$WEB/"
rm -rf "$WEB.new"
echo "[$(date -Is)] 站点已重建"
