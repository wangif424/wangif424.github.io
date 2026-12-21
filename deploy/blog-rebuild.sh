#!/usr/bin/env bash
# 拉取 GitHub 最新源码并重建静态站，发布到 /var/www/blog
# 由 cron 定时触发，或由 blog-api 在写库后即时触发；flock 串行化 + 超时保护，避免卡死
# 日志写在 /opt/blog-api/data 下：systemd 沙箱只放行了该目录与站点目录
set -euo pipefail
SITE=/opt/blog-site
WEB=/var/www/blog
LOG=/opt/blog-api/data/rebuild.log
PRIMARY_DOMAIN="${BLOG_PRIMARY_DOMAIN:-blog.wangif424.top}"
# 接口地址固定走 IP：域名可能被墙，走 IP 才能保证后台与评论始终可用
API_BASE_OVERRIDE="${BLOG_API_BASE_OVERRIDE:-https://8.210.112.191}"

exec >>"$LOG" 2>&1
echo "[$(date -Is)] 重建触发（用户 $(id -un)，pid $$）"

# 统一 HOME，避免 git / npm 写到不可写的家目录（cron 与 blog-api 触发时用户不同）
export HOME="${BLOG_REBUILD_HOME:-/tmp/blog-rebuild-home}"
mkdir -p "$HOME" 2>/dev/null || true
export npm_config_cache="$HOME/.npm"
chmod 777 "$HOME" 2>/dev/null || true

# 锁文件放在仓库副本里（cron 与 blog-api 都以 blogapi 身份运行，可写）
if exec 9>"$SITE/.rebuild.lock" 2>/dev/null; then
  if ! flock -n 9; then
    echo "[$(date -Is)] 已有重建任务在执行，本次跳过"
    exit 0
  fi
else
  echo "[$(date -Is)] 锁文件不可用，本次不串行化执行"
fi

cd "$SITE"
git config --global --add safe.directory "$SITE" >/dev/null 2>&1 || true
timeout 300 git fetch --depth 50 origin main
timeout 300 git reset --hard origin/main

# 服务器侧域名校正：主站固定为 blog.wangif424.top，旧域名已弃用
if [ -f "$SITE/site.config.json" ]; then
  sed -i "s|https://wangif424\\.top|https://$PRIMARY_DOMAIN|g" "$SITE/site.config.json"
  sed -i "s|\"apiBase\": \"[^\"]*\"|\"apiBase\": \"$API_BASE_OVERRIDE\"|" "$SITE/site.config.json"
fi

timeout 900 npm ci --omit=dev --no-audit --no-fund --prefer-offline >/dev/null || timeout 900 npm install --omit=dev --no-audit --no-fund >/dev/null
timeout 300 node scripts/build.mjs

# 暂存目录放在仓库内，避免 /var/www 不可写导致失败
rm -rf "$SITE/.web-new"
cp -r dist "$SITE/.web-new"
rm -rf "$WEB"/*
cp -r "$SITE/.web-new/." "$WEB"/
rm -rf "$SITE/.web-new"
echo "[$(date -Is)] 站点已重建"
