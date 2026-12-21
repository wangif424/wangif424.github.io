#!/usr/bin/env bash
# 在服务器上搭建「国内可直访」的博客主站：
#   1. 拉取 GitHub 仓库源码
#   2. 用 Node 构建静态站到 /var/www/blog
#   3. Caddy 托管静态站，/api/* 反代到本机 blog-api
#   4. 安装重建脚本与定时任务（控制面板写库后由后端即时触发）
set -euo pipefail

SITE=/opt/blog-site
WEB=/var/www/blog
REPO=https://github.com/wangif424/wangif424.github.io.git

export DEBIAN_FRONTEND=noninteractive
if ! command -v npm >/dev/null 2>&1; then
  echo '>> 安装 npm'
  apt-get update -qq
  apt-get install -y -qq npm
fi
node -v && npm -v

if [ ! -d "$SITE/.git" ]; then
  echo '>> 克隆仓库'
  rm -rf "$SITE"
  git clone --depth 50 "$REPO" "$SITE"
else
  echo '>> 更新仓库'
  git -C "$SITE" fetch --depth 50 origin main
  git -C "$SITE" reset --hard origin/main
fi

cd "$SITE"
echo '>> 安装依赖并构建'
npm ci --omit=dev --no-audit --no-fund >/dev/null
node scripts/build.mjs

echo '>> 发布到 $WEB'
mkdir -p "$WEB"
rm -rf "$WEB".new
cp -r dist "$WEB".new
rm -rf "$WEB"/*
cp -r "$WEB".new/. "$WEB"/
rm -rf "$WEB".new

echo '>> 安装重建脚本'
cat > /usr/local/bin/blog-rebuild <<'EOS'
# 拉取 GitHub 最新源码并重建静态站，发布到 /var/www/blog
# 由 cron 定时触发，或由 blog-api 在写库后即时触发；flock 串行化 + 超时保护，避免卡死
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
EOSsr/bin/env bash
# 在服务器上搭建「国内可直访」的博客主站：
#   1. 拉取 GitHub 仓库源码
#   2. 用 Node 构建静态站到 /var/www/blog
#   3. Caddy 托管静态站，/api/* 反代到本机 blog-api
#   4. 安装重建脚本与定时任务（控制面板写库后由后端即时触发）
set -euo pipefail

SITE=/opt/blog-site
WEB=/var/www/blog
REPO=https://github.com/wangif424/wangif424.github.io.git

export DEBIAN_FRONTEND=noninteractive
if ! command -v npm >/dev/null 2>&1; then
  echo '>> 安装 npm'
  apt-get update -qq
  apt-get install -y -qq npm
fi
node -v && npm -v

if [ ! -d "$SITE/.git" ]; then
  echo '>> 克隆仓库'
  rm -rf "$SITE"
  git clone --depth 50 "$REPO" "$SITE"
else
  echo '>> 更新仓库'
  git -C "$SITE" fetch --depth 50 origin main
  git -C "$SITE" reset --hard origin/main
fi

cd "$SITE"
echo '>> 安装依赖并构建'
npm ci --omit=dev --no-audit --no-fund >/dev/null
node scripts/build.mjs

echo '>> 发布到 $WEB'
mkdir -p "$WEB"
rm -rf "$WEB".new
cp -r dist "$WEB".new
rm -rf "$WEB"/*
cp -r "$WEB".new/. "$WEB"/
rm -rf "$WEB".new

echo '>> 安装重建脚本'
cat > /usr/local/bin/blog-rebuild <<'EOS'
# 拉取 GitHub 最新源码并重建静态站，发布到 /var/www/blog
# 由 cron 定时触发，或由 blog-api 在写库后即时触发；flock 串行化 + 超时保护，避免卡死
set -euo pipefail
SITE=/opt/blog-site
WEB=/var/www/blog
LOG=/opt/blog-api/data/rebuild.log
PRIMARY_DOMAIN="${BLOG_PRIMARY_DOMAIN:-blog.wangif424.top}"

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
EOSsr/bin/env bash
# 在服务器上搭建「国内可直访」的博客主站：
#   1. 拉取 GitHub 仓库源码
#   2. 用 Node 构建静态站到 /var/www/blog
#   3. Caddy 托管静态站，/api/* 反代到本机 blog-api
#   4. 安装重建脚本与定时任务（控制面板写库后由后端即时触发）
set -euo pipefail

SITE=/opt/blog-site
WEB=/var/www/blog
REPO=https://github.com/wangif424/wangif424.github.io.git

export DEBIAN_FRONTEND=noninteractive
if ! command -v npm >/dev/null 2>&1; then
  echo '>> 安装 npm'
  apt-get update -qq
  apt-get install -y -qq npm
fi
node -v && npm -v

if [ ! -d "$SITE/.git" ]; then
  echo '>> 克隆仓库'
  rm -rf "$SITE"
  git clone --depth 50 "$REPO" "$SITE"
else
  echo '>> 更新仓库'
  git -C "$SITE" fetch --depth 50 origin main
  git -C "$SITE" reset --hard origin/main
fi

cd "$SITE"
echo '>> 安装依赖并构建'
npm ci --omit=dev --no-audit --no-fund >/dev/null
node scripts/build.mjs

echo '>> 发布到 $WEB'
mkdir -p "$WEB"
rm -rf "$WEB".new
cp -r dist "$WEB".new
rm -rf "$WEB"/*
cp -r "$WEB".new/. "$WEB"/
rm -rf "$WEB".new

echo '>> 安装重建脚本'
cat > /usr/local/bin/blog-rebuild <<'EOS'
# 拉取 GitHub 最新源码并重建静态站，发布到 /var/www/blog
# 由 cron 定时触发，或由 blog-api 在写库后即时触发；flock 串行化 + 超时保护，避免卡死
set -euo pipefail
SITE=/opt/blog-site
WEB=/var/www/blog
LOG=/opt/blog-api/data/rebuild.log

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
timeout 900 npm ci --omit=dev --no-audit --no-fund --prefer-offline >/dev/null || timeout 900 npm install --omit=dev --no-audit --no-fund >/dev/null
timeout 300 node scripts/build.mjs

# 暂存目录放在仓库内，避免 /var/www 不可写导致失败
rm -rf "$SITE/.web-new"
cp -r dist "$SITE/.web-new"
rm -rf "$WEB"/*
cp -r "$SITE/.web-new/." "$WEB"/
rm -rf "$SITE/.web-new"
echo "[$(date -Is)] 站点已重建"
EOSsr/bin/env bash
# 在服务器上搭建「国内可直访」的博客主站：
#   1. 拉取 GitHub 仓库源码
#   2. 用 Node 构建静态站到 /var/www/blog
#   3. Caddy 托管静态站，/api/* 反代到本机 blog-api
#   4. 安装重建脚本与定时任务（控制面板写库后由后端即时触发）
set -euo pipefail

SITE=/opt/blog-site
WEB=/var/www/blog
REPO=https://github.com/wangif424/wangif424.github.io.git

export DEBIAN_FRONTEND=noninteractive
if ! command -v npm >/dev/null 2>&1; then
  echo '>> 安装 npm'
  apt-get update -qq
  apt-get install -y -qq npm
fi
node -v && npm -v

if [ ! -d "$SITE/.git" ]; then
  echo '>> 克隆仓库'
  rm -rf "$SITE"
  git clone --depth 50 "$REPO" "$SITE"
else
  echo '>> 更新仓库'
  git -C "$SITE" fetch --depth 50 origin main
  git -C "$SITE" reset --hard origin/main
fi

cd "$SITE"
echo '>> 安装依赖并构建'
npm ci --omit=dev --no-audit --no-fund >/dev/null
node scripts/build.mjs

echo '>> 发布到 $WEB'
mkdir -p "$WEB"
rm -rf "$WEB".new
cp -r dist "$WEB".new
rm -rf "$WEB"/*
cp -r "$WEB".new/. "$WEB"/
rm -rf "$WEB".new

echo '>> 安装重建脚本'
cat > /usr/local/bin/blog-rebuild <<'EOS'
# 拉取 GitHub 最新源码并重建静态站，发布到 /var/www/blog
# 由 cron 定时触发，或由 blog-api 在写库后即时触发；flock 串行化 + 超时保护，避免卡死
set -euo pipefail
SITE=/opt/blog-site
WEB=/var/www/blog
LOG=/opt/blog-api/data/rebuild.log

exec >>"$LOG" 2>&1
echo "[$(date -Is)] 重建触发（用户 $(id -un)，pid $$）"

# 统一 HOME，避免 git / npm 写到不可写的家目录（cron 与 blog-api 触发时用户不同）
export HOME="${BLOG_REBUILD_HOME:-/tmp/blog-rebuild-home}"
mkdir -p "$HOME" 2>/dev/null || true
export npm_config_cache="$HOME/.npm"
chmod 777 "$HOME" 2>/dev/null || true

mkdir -p /var/lock 2>/dev/null || true
exec 9>/var/lock/blog-rebuild.lock || true
if ! flock -n 9; then
  echo "[$(date -Is)] 已有重建任务在执行，本次跳过"
  exit 0
fi

cd "$SITE"
git config --global --add safe.directory "$SITE" >/dev/null 2>&1 || true
timeout 300 git fetch --depth 50 origin main
timeout 300 git reset --hard origin/main
timeout 900 npm ci --omit=dev --no-audit --no-fund --prefer-offline >/dev/null || timeout 900 npm install --omit=dev --no-audit --no-fund >/dev/null
timeout 300 node scripts/build.mjs

# 暂存目录放在仓库内，避免 /var/www 不可写导致失败
rm -rf "$SITE/.web-new"
cp -r dist "$SITE/.web-new"
rm -rf "$WEB"/*
cp -r "$SITE/.web-new/." "$WEB"/
rm -rf "$SITE/.web-new"
echo "[$(date -Is)] 站点已重建"
EOSsr/bin/env bash
# 在服务器上搭建「国内可直访」的博客主站：
#   1. 拉取 GitHub 仓库源码
#   2. 用 Node 构建静态站到 /var/www/blog
#   3. Caddy 托管静态站，/api/* 反代到本机 blog-api
#   4. 安装重建脚本与定时任务（控制面板写库后由后端即时触发）
set -euo pipefail

SITE=/opt/blog-site
WEB=/var/www/blog
REPO=https://github.com/wangif424/wangif424.github.io.git

export DEBIAN_FRONTEND=noninteractive
if ! command -v npm >/dev/null 2>&1; then
  echo '>> 安装 npm'
  apt-get update -qq
  apt-get install -y -qq npm
fi
node -v && npm -v

if [ ! -d "$SITE/.git" ]; then
  echo '>> 克隆仓库'
  rm -rf "$SITE"
  git clone --depth 50 "$REPO" "$SITE"
else
  echo '>> 更新仓库'
  git -C "$SITE" fetch --depth 50 origin main
  git -C "$SITE" reset --hard origin/main
fi

cd "$SITE"
echo '>> 安装依赖并构建'
npm ci --omit=dev --no-audit --no-fund >/dev/null
node scripts/build.mjs

echo '>> 发布到 $WEB'
mkdir -p "$WEB"
rm -rf "$WEB".new
cp -r dist "$WEB".new
rm -rf "$WEB"/*
cp -r "$WEB".new/. "$WEB"/
rm -rf "$WEB".new

echo '>> 安装重建脚本'
cat > /usr/local/bin/blog-rebuild <<'EOS'
# 拉取 GitHub 最新源码并重建静态站，发布到 /var/www/blog
# 由 cron 定时触发，或由 blog-api 在写库后即时触发；用 flock 串行化，避免并发重建互相踩 git/npm
set -euo pipefail
SITE=/opt/blog-site
WEB=/var/www/blog
LOG=/opt/blog-api/data/rebuild.log

# 统一 HOME，避免 git / npm 写到不可写的家目录（cron 与 blog-api 触发时用户不同）
export HOME="${BLOG_REBUILD_HOME:-/tmp/blog-rebuild-home}"
mkdir -p "$HOME"
export npm_config_cache="$HOME/.npm"

mkdir -p /var/lock
exec 9>/var/lock/blog-rebuild.lock
if ! flock -n 9; then
  echo "[$(date -Is)] 已有重建任务在执行，本次跳过" >> "$LOG"
  exit 0
fi
exec >>"$LOG" 2>&1
echo "[$(date -Is)] 开始重建（用户 $(id -un)）"

cd "$SITE"
git config --global --add safe.directory "$SITE" >/dev/null 2>&1 || true
git fetch --depth 50 origin main
git reset --hard origin/main
npm ci --omit=dev --no-audit --no-fund >/dev/null || npm install --omit=dev --no-audit --no-fund >/dev/null
node scripts/build.mjs

# 暂存目录放在仓库内，避免 /var/www 不可写导致失败
rm -rf "$SITE/.web-new"
cp -r dist "$SITE/.web-new"
rm -rf "$WEB"/*
cp -r "$SITE/.web-new/." "$WEB"/
rm -rf "$SITE/.web-new"
echo "[$(date -Is)] 站点已重建"
EOSsr/bin/env bash
# 在服务器上搭建「国内可直访」的博客主站：
#   1. 拉取 GitHub 仓库源码
#   2. 用 Node 构建静态站到 /var/www/blog
#   3. Caddy 托管静态站，/api/* 反代到本机 blog-api
#   4. 安装重建脚本与定时任务（控制面板写库后由后端即时触发）
set -euo pipefail

SITE=/opt/blog-site
WEB=/var/www/blog
REPO=https://github.com/wangif424/wangif424.github.io.git

export DEBIAN_FRONTEND=noninteractive
if ! command -v npm >/dev/null 2>&1; then
  echo '>> 安装 npm'
  apt-get update -qq
  apt-get install -y -qq npm
fi
node -v && npm -v

if [ ! -d "$SITE/.git" ]; then
  echo '>> 克隆仓库'
  rm -rf "$SITE"
  git clone --depth 50 "$REPO" "$SITE"
else
  echo '>> 更新仓库'
  git -C "$SITE" fetch --depth 50 origin main
  git -C "$SITE" reset --hard origin/main
fi

cd "$SITE"
echo '>> 安装依赖并构建'
npm ci --omit=dev --no-audit --no-fund >/dev/null
node scripts/build.mjs

echo '>> 发布到 $WEB'
mkdir -p "$WEB"
rm -rf "$WEB".new
cp -r dist "$WEB".new
rm -rf "$WEB"/*
cp -r "$WEB".new/. "$WEB"/
rm -rf "$WEB".new

echo '>> 安装重建脚本'
cat > /usr/local/bin/blog-rebuild <<'EOS'
# 拉取 GitHub 最新源码并重建静态站，发布到 /var/www/blog
# 由 cron 定时触发，或由 blog-api 在写库后即时触发；用 flock 串行化，避免并发重建互相踩 git/npm
set -euo pipefail
SITE=/opt/blog-site
WEB=/var/www/blog
LOG=/opt/blog-api/data/rebuild.log

# 统一 HOME，避免 git / npm 写到不可写的家目录（cron 与 blog-api 触发时用户不同）
export HOME="${BLOG_REBUILD_HOME:-/tmp/blog-rebuild-home}"
mkdir -p "$HOME"
export npm_config_cache="$HOME/.npm"

mkdir -p /var/lock
exec 9>/var/lock/blog-rebuild.lock
if ! flock -n 9; then
  echo "[$(date -Is)] 已有重建任务在执行，本次跳过" >> "$LOG"
  exit 0
fi
exec >>"$LOG" 2>&1
echo "[$(date -Is)] 开始重建（用户 $(id -un)）"

cd "$SITE"
git config --global --add safe.directory "$SITE" >/dev/null 2>&1 || true
git fetch --depth 50 origin main
git reset --hard origin/main
npm ci --omit=dev --no-audit --no-fund >/dev/null || npm install --omit=dev --no-audit --no-fund >/dev/null
node scripts/build.mjs

rm -rf "$WEB.new"
cp -r dist "$WEB.new"
rm -rf "$WEB"/*
cp -r "$WEB.new/." "$WEB"/
rm -rf "$WEB.new"
echo "[$(date -Is)] 站点已重建"
EOSsr/bin/env bash
# 在服务器上搭建「国内可直访」的博客主站：
#   1. 拉取 GitHub 仓库源码
#   2. 用 Node 构建静态站到 /var/www/blog
#   3. Caddy 托管静态站，/api/* 反代到本机 blog-api
#   4. 安装重建脚本与定时任务（控制面板写库后由后端即时触发）
set -euo pipefail

SITE=/opt/blog-site
WEB=/var/www/blog
REPO=https://github.com/wangif424/wangif424.github.io.git

export DEBIAN_FRONTEND=noninteractive
if ! command -v npm >/dev/null 2>&1; then
  echo '>> 安装 npm'
  apt-get update -qq
  apt-get install -y -qq npm
fi
node -v && npm -v

if [ ! -d "$SITE/.git" ]; then
  echo '>> 克隆仓库'
  rm -rf "$SITE"
  git clone --depth 50 "$REPO" "$SITE"
else
  echo '>> 更新仓库'
  git -C "$SITE" fetch --depth 50 origin main
  git -C "$SITE" reset --hard origin/main
fi

cd "$SITE"
echo '>> 安装依赖并构建'
npm ci --omit=dev --no-audit --no-fund >/dev/null
node scripts/build.mjs

echo '>> 发布到 $WEB'
mkdir -p "$WEB"
rm -rf "$WEB".new
cp -r dist "$WEB".new
rm -rf "$WEB"/*
cp -r "$WEB".new/. "$WEB"/
rm -rf "$WEB".new

echo '>> 安装重建脚本'
cat > /usr/local/bin/blog-rebuild <<'EOS'
# 拉取 GitHub 最新源码并重建静态站，发布到 /var/www/blog
# 由 cron 定时触发，或由 blog-api 在写库后即时触发；用 flock 串行化，避免并发重建互相踩 git/npm
set -euo pipefail
SITE=/opt/blog-site
WEB=/var/www/blog
LOG=/opt/blog-api/data/rebuild.log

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
echo "[$(date -Is)] 站点已重建"EOSchmod +x /usr/local/bin/blog-rebuild

echo '>> 安装定时重建（每 10 分钟兜底）'
cat > /etc/cron.d/blog-rebuild <<'EOC'
*/10 * * * * root /usr/local/bin/blog-rebuild >> /var/log/blog-rebuild.log 2>&1
EOC
chmod 644 /etc/cron.d/blog-rebuild

echo '>> 更新 Caddy 配置'
cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak.$(date +%s)
cat > /etc/caddy/Caddyfile <<'EOC'
{
	default_sni 8.210.112.191
	http_port 8788
	auto_https disable_redirects
}

https://8.210.112.191 {
	tls {
		issuer acme {
			profile shortlived
			disable_tlsalpn_challenge
		}
	}
	root * /var/www/blog
	encode zstd gzip
	handle /api/* {
		reverse_proxy 127.0.0.1:8787
	}
	handle {
		try_files {path} {path}/ {path}/index.html /404.html
		file_server
	}
}

# 旧域名 wangif424.top 与 www.wangif424.top 已弃用，不再提供任何站点
blog.wangif424.top {
	root * /var/www/blog
	encode zstd gzip
	handle /api/* {
		reverse_proxy 127.0.0.1:8787
	}
	handle {
		try_files {path} {path}/ {path}/index.html /404.html
		file_server
	}
}
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy || systemctl restart caddy

echo '>> 放行 IP 站点的跨域来源'
if grep -q '^ALLOWED_ORIGINS=' /opt/blog-api/.env; then
  sed -i 's|^ALLOWED_ORIGINS=.*|ALLOWED_ORIGINS=https://wangif424.github.io,https://8.210.112.191|' /opt/blog-api/.env
else
  printf 'ALLOWED_ORIGINS=https://wangif424.github.io,https://8.210.112.191\n' >> /opt/blog-api/.env
fi
grep '^ALLOWED_ORIGINS=' /opt/blog-api/.env
systemctl restart blog-api
sleep 2

echo '>> 状态'
systemctl is-active caddy
systemctl is-active blog-api
ls /var/www/blog | head
