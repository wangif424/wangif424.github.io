echo start
# 博客后端安装脚本（在服务器上以 root 运行）
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

echo '== 1. 安装 Node.js 与 Caddy =='
apt-get update -y
apt-get install -y nodejs ca-certificates curl gnupg debian-keyring debian-archive-keyring

if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

if ! command -v node >/dev/null 2>&1; then
  ln -sf /usr/bin/nodejs /usr/local/bin/node
fi
echo "node: $(node --version)"
echo "caddy: $(caddy version)"

echo '== 2. 后端目录与账号 =='
id -u blogapi >/dev/null 2>&1 || useradd --system --home /opt/blog-api --shell /usr/sbin/nologin blogapi
install -d -m 755 /opt/blog-api
install -d -o blogapi -g blogapi -m 750 /opt/blog-api/data
chown root:root /opt/blog-api/index.mjs /opt/blog-api/store.mjs
chmod 644 /opt/blog-api/index.mjs /opt/blog-api/store.mjs
chown root:blogapi /opt/blog-api/public.pem
chmod 640 /opt/blog-api/public.pem
chown root:root /opt/blog-api/.env
chmod 600 /opt/blog-api/.env

echo '== 3. systemd 服务 =='
install -m 644 /opt/blog-api/blog-api.service /etc/systemd/system/blog-api.service
systemctl daemon-reload
systemctl enable --now blog-api

echo '== 4. Apache 转发 ACME 验证路径（先于 Caddy 启动）=='
VHOST=/etc/apache2/sites-available/treehole.conf
if ! grep -q 'acme-challenge' "$VHOST"; then
  cp -a "$VHOST" "$VHOST.bak.$(date +%Y%m%d%H%M%S)"
  sed -i 's#^[[:space:]]*ProxyPass / http://127.0.0.1:8000/#    ProxyPass /.well-known/acme-challenge/ http://127.0.0.1:8788/.well-known/acme-challenge/\n    ProxyPass / http://127.0.0.1:8000/#' "$VHOST"
  apache2ctl configtest
  systemctl reload apache2
  echo '已添加 ACME 验证转发规则'
else
  echo 'ACME 验证转发规则已存在'
fi

echo '== 5. 防火墙 =='
ufw status | grep -q '443/tcp' || ufw allow 443/tcp

echo '== 6. Caddy（HTTPS 反向代理 + 自动证书）=='
install -m 644 /opt/blog-api/Caddyfile /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile
systemctl enable --now caddy
systemctl reload caddy

echo '== 7. 状态检查 =='
systemctl is-active blog-api caddy apache2
curl -sS -m 5 http://127.0.0.1:8787/healthz; echo
curl -sS -m 90 -o /dev/null -w 'https 状态: %{http_code}\n' https://8.210.112.191/healthz || echo 'https 首次握手可能仍在签发证书，稍后重试'
echo '--- caddy 日志 ---'
journalctl -u caddy --no-pager -n 25 || true
