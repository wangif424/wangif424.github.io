# 个人博客

静态博客（GitHub Pages）+ 零依赖 Node 后端（自己的服务器）。

- 文章支持 Markdown 与 HTML 两种格式
- 评论区免登录，填个昵称就能留言，后端按 IP 限流
- 控制面板用 RSA 私钥签名鉴权：发布文章（本地文件或文本框）、删除文章、编辑个人主页、管理评论
- 后端只负责评论存储、限流、签名校验和把文章提交到 GitHub 仓库；页面由 GitHub Actions 构建后发布到 GitHub Pages

## 目录结构

```
posts/            文章源文件，文件名即链接标识（如 hello-world.md）
pages/            个人主页源文件（profile.md 或 profile.html），已排除在 git 之外，由控制面板直接写入仓库
src/              页面模板与前端静态资源
scripts/          构建、本地预览、密钥生成
server/           后端（Node 内置模块，无第三方依赖）
deploy/           服务器安装脚本、Caddy 配置、GitHub 发布脚本
tests/            后端自测、线上冒烟测试、本地联调
site.config.json  站点信息与后端地址
```

## 本地开发

```bash
npm install
npm run dev        # 构建并预览 http://127.0.0.1:4173/
```

联调控制面板与评论（后端 + 假 GitHub）：

```bash
node scripts/keygen.mjs          # 生成 keys/private.pem 与 keys/public.pem
node tests/local-stack.mjs       # 后端 http://127.0.0.1:8787
BLOG_API_BASE=http://127.0.0.1:8787 npm run build
npm run serve
```

后端自测：`node tests/api.test.mjs`；线上冒烟测试：`node tests/prod-smoke.mjs https://你的后端地址`。

## 文章格式

文件放在 `posts/`，文件名只能用小写字母、数字、连字符和下划线。

```markdown
---
title: 标题
date: 2026-12-17
tags: [技术, 随笔]
summary: 可选，不写会自动截取正文开头
draft: false
---

正文
```

- `.md`：构建时渲染成 HTML，带代码高亮与目录（三个以上小标题时显示）
- `.html`：放进沙盒 iframe（`allow-scripts allow-forms allow-popups`），脚本可运行但访问不到博客数据

## 控制面板

打开 `/admin/`：

1. 载入 RSA 私钥（本地文件或粘贴文本）。私钥只在浏览器内存里使用，不上传。
2. 发布文章：填标题，链接标识自动生成；内容可以选本地文件，也可以切到「文本框输入」。预览后点「签名并发布」。
3. 文章管理与评论管理同样需要签名。

签名规范串：`nonce + 方法 + 路径 + 请求体 SHA-256`，算法 RSA-SHA256（RSASSA-PKCS1-v1_5）。挑战值 2 分钟有效、只能用一次。

私钥丢了就重新生成一对：`node scripts/keygen.mjs`，再把新的 `public.pem` 传到服务器 `/opt/blog-api/public.pem` 并重启 `blog-api`。

## 后端部署

```bash
# 服务器上（root）
bash deploy/install.sh
```

脚本做的事：安装 Node 与 Caddy，创建 `blogapi` 用户与 `/opt/blog-api`，注册 systemd 服务 `blog-api`，在 Apache 里加一行 ACME 验证转发，放行 443，配置 Caddy 反向代理并自动申请证书。

- 后端只监听 `127.0.0.1:8787`，由 Caddy 终止 TLS 后转发
- 没有域名时用 Let's Encrypt 的 IP 证书（6 天有效期，Caddy 自动续期），需要 80 端口的 HTTP-01 验证，所以由 Apache 把 `/.well-known/acme-challenge/` 转发给 Caddy 的 8788 端口
- 有了域名后，把 `deploy/Caddyfile` 里的站点地址改成域名即可，不再需要 Apache 转发

配置在 `/opt/blog-api/.env`（权限 600），字段说明见 `server/.env.example`。评论存在 `/opt/blog-api/data/comments.json`，只保存 IP 的加盐哈希。

常用命令：

```bash
systemctl status blog-api
journalctl -u blog-api -f
systemctl reload caddy
```

## 评论限流

默认同一个 IP：30 秒内只能发 1 条，10 分钟内最多 5 条；昵称 20 字以内，内容 500 字以内。另有蜜罐字段和每分钟 120 次的全局上限。参数在 `.env` 里调整。

## GitHub Pages

推送到 `main` 分支后，GitHub Actions 执行 `npm ci && npm run build`，把 `dist/` 发布到 Pages。仓库名必须是 `<用户名>.github.io`，Pages 的来源选 GitHub Actions。
