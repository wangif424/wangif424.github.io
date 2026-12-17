#!/usr/bin/env node
// 博客后端：免登录评论（带限流）+ RSA 签名校验的发布 / 删除接口。
// 零依赖，只用 Node 内置模块，Node 18 及以上可运行。
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function loadDotEnv(file) {
  let raw;
  try {
    raw = await readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return;
    // systemd 的 EnvironmentFile 已经注入变量，读不到不算错误
    console.warn('[warn] 无法读取 ' + file + '：' + err.message + '（仅使用进程环境变量）');
    return;
  }
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    let value = match[2];
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1).replace(/\\n/g, '\n');
    } else if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1);
    }
    if (process.env[match[1]] === undefined) process.env[match[1]] = value;
  }
}

await loadDotEnv(path.join(__dirname, '.env'));

function env(name, fallback = '') {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value;
}

function envInt(name, fallback) {
  const n = Number(env(name, ''));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function envBool(name, fallback = false) {
  const value = env(name, '').toLowerCase();
  return value ? ['1', 'true', 'yes', 'on'].includes(value) : fallback;
}

async function resolvePublicKeyPem() {
  const inline = env('RSA_PUBLIC_KEY', '');
  if (inline) return inline.replace(/\\n/g, '\n');
  const file = env('RSA_PUBLIC_KEY_FILE', '');
  if (file) return readFile(path.resolve(__dirname, file), 'utf8');
  return '';
}

const CONFIG = {
  host: env('HOST', '127.0.0.1'),
  port: envInt('PORT', 8787),
  allowedOrigins: env('ALLOWED_ORIGINS', '').split(',').map((s) => s.trim()).filter(Boolean),
  trustProxy: envBool('TRUST_PROXY', false),
  ipSalt: env('IP_SALT', ''),
  dataFile: path.resolve(__dirname, env('DATA_FILE', 'data/comments.json')),
  github: {
    api: env('GITHUB_API', 'https://api.github.com').replace(/\/+$/, ''),
    token: env('GITHUB_TOKEN', ''),
    owner: env('GITHUB_OWNER', ''),
    repo: env('GITHUB_REPO', ''),
    branch: env('GITHUB_BRANCH', 'main'),
    postsDir: env('POSTS_DIR', 'posts'),
    profileDir: env('PROFILE_DIR', 'pages'),
    announcementFile: env('ANNOUNCEMENT_FILE', 'pages/announcement.md'),
    linksFile: env('LINKS_FILE', 'pages/links.json')
  },
  limits: {
    cooldownSeconds: envInt('COMMENT_COOLDOWN_SECONDS', 30),
    maxPerWindow: envInt('COMMENT_MAX_PER_WINDOW', 5),
    windowSeconds: envInt('COMMENT_WINDOW_SECONDS', 600),
    maxLength: envInt('COMMENT_MAX_LENGTH', 500),
    nameMaxLength: envInt('COMMENT_NAME_MAX_LENGTH', 20),
    maxBodyBytes: envInt('MAX_BODY_BYTES', 4 * 1024 * 1024)
  }
};

if (!CONFIG.ipSalt) {
  CONFIG.ipSalt = crypto.randomBytes(16).toString('hex');
  console.warn('[warn] 未设置 IP_SALT，已随机生成；重启后限流计数会重置');
}

let publicKey = null;
try {
  const pem = await resolvePublicKeyPem();
  if (pem) publicKey = crypto.createPublicKey(pem);
} catch (err) {
  console.error('[fatal] 无法解析 RSA 公钥：' + err.message);
  process.exit(1);
}

const store = new Store(CONFIG.dataFile);
await store.load();

const POST_RE = /^[a-z0-9][a-z0-9-_]{0,59}$/;
const NONCE_TTL_MS = 120000;

const commentBuckets = new Map();
const generalBuckets = new Map();
const challengeBuckets = new Map();
const nonces = new Map();

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

// 滑动窗口限流。commit 为 false 时只检查不计数
function takeSlot(map, key, now, options, commit) {
  const list = (map.get(key) || []).filter((t) => now - t < options.windowMs);
  if (list.length && options.cooldownMs) {
    const sinceLast = now - list[list.length - 1];
    if (sinceLast < options.cooldownMs) {
      return { ok: false, retryAfter: Math.ceil((options.cooldownMs - sinceLast) / 1000) };
    }
  }
  if (list.length >= options.max) {
    return { ok: false, retryAfter: Math.ceil((options.windowMs - (now - list[0])) / 1000) };
  }
  if (commit) {
    list.push(now);
    map.set(key, list);
  } else if (list.length) {
    map.set(key, list);
  }
  return { ok: true };
}

setInterval(() => {
  const now = Date.now();
  for (const map of [commentBuckets, generalBuckets, challengeBuckets]) {
    for (const [key, list] of map) {
      const kept = list.filter((t) => now - t < 3600000);
      if (kept.length) map.set(key, kept);
      else map.delete(key);
    }
  }
  for (const [nonce, expiresAt] of nonces) {
    if (expiresAt < now) nonces.delete(nonce);
  }
}, 300000).unref();

function normalizeIp(ip) {
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

function clientIp(req) {
  if (CONFIG.trustProxy) {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return normalizeIp(forwarded.split(',')[0].trim());
    }
  }
  return normalizeIp(req.socket.remoteAddress || '');
}

// ---------- 站点重建钩子 ----------
// 后端把内容写进 GitHub 之后，触发服务器上的脚本拉取最新代码并重新构建静态站，
// 这样国内直连的服务器站点能立刻反映控制面板的改动。
const REBUILD_SCRIPT = env('REBUILD_SCRIPT', '/usr/local/bin/blog-rebuild');
let rebuildTimer = null;
function scheduleRebuild() {
  if (!REBUILD_SCRIPT) return;
  if (rebuildTimer) return;
  rebuildTimer = setTimeout(() => {
    rebuildTimer = null;
    try {
      // 用 setsid 让脚本彻底脱离当前会话，避免受父进程信号或会话回收影响
      const child = spawn('/usr/bin/setsid', [REBUILD_SCRIPT], { detached: true, stdio: 'ignore' });
      // 脚本不存在时 spawn 会异步抛错，必须监听，否则进程会因未处理事件退出
      child.on('error', (err) => console.error('[rebuild] 触发失败：' + err.message));
      child.unref();
      console.log('[rebuild] 已触发站点重建：' + REBUILD_SCRIPT);
    } catch (err) {
      console.error('[rebuild] 触发失败：' + err.message);
    }
  }, 2000);
  if (typeof rebuildTimer.unref === 'function') rebuildTimer.unref();
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin) return {};
  if (!CONFIG.allowedOrigins.includes('*') && !CONFIG.allowedOrigins.includes(origin)) return null;
  return {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Nonce, X-Signature',
    'Access-Control-Max-Age': '600'
  };
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders
  });
  res.end(body);
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(httpError(413, '请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function cleanText(value, max, label) {
  const text = String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim();
  if (!text) throw httpError(400, label + '不能为空');
  if ([...text].length > max) throw httpError(400, label + '不能超过 ' + max + ' 个字符');
  return text;
}

function publicComment(c) {
  return { id: c.id, author: c.author, content: c.content, createdAt: c.createdAt };
}

function createNonce() {
  const nonce = crypto.randomBytes(24).toString('hex');
  nonces.set(nonce, Date.now() + NONCE_TTL_MS);
  return nonce;
}

// 校验签名：规范串 = nonce + 方法 + 路径（含查询串）+ 请求体 SHA-256
function authenticate(req, body) {
  if (!publicKey) throw httpError(503, '后端未配置 RSA 公钥，管理接口不可用');
  const nonce = String(req.headers['x-nonce'] || '');
  const signature = String(req.headers['x-signature'] || '');
  if (!nonce || !signature) throw httpError(401, '缺少签名');
  const expiresAt = nonces.get(nonce);
  nonces.delete(nonce);
  if (!expiresAt || expiresAt < Date.now()) throw httpError(401, '挑战值无效或已过期，请重试');
  const canonical = [nonce, req.method, req.url, sha256Hex(body)].join('\n');
  let ok = false;
  try {
    ok = crypto.verify('RSA-SHA256', Buffer.from(canonical, 'utf8'), publicKey, Buffer.from(signature, 'base64'));
  } catch {
    ok = false;
  }
  if (!ok) throw httpError(401, '签名验证失败');
}

function ensureGithub() {
  const g = CONFIG.github;
  if (!g.token || !g.owner || !g.repo) throw httpError(503, '后端未配置 GitHub 仓库信息，发布接口不可用');
}

async function github(method, urlPath, body) {
  const res = await fetch(CONFIG.github.api + urlPath, {
    method,
    headers: {
      Authorization: 'Bearer ' + CONFIG.github.token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'personal-blog-api',
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  return { status: res.status, data };
}

function repoPath(file) {
  return '/repos/' + CONFIG.github.owner + '/' + CONFIG.github.repo + '/contents/' + file;
}

async function getFileSha(file) {
  const r = await github('GET', repoPath(file) + '?ref=' + encodeURIComponent(CONFIG.github.branch));
  if (r.status === 200 && r.data && r.data.sha) return r.data.sha;
  if (r.status === 404) return null;
  throw httpError(502, 'GitHub 读取失败：' + (r.data.message || r.status));
}

function buildFrontmatter(post) {
  const lines = ['---', 'title: ' + JSON.stringify(post.title), 'date: ' + post.date];
  if (post.tags.length) lines.push('tags: [' + post.tags.map((t) => JSON.stringify(t)).join(', ') + ']');
  if (post.summary) lines.push('summary: ' + JSON.stringify(post.summary));
  lines.push('---', '');
  return lines.join('\n');
}

function validatePost(data) {
  if (!data || typeof data !== 'object') throw httpError(400, '请求体不合法');
  const slug = String(data.slug || '').trim();
  if (!POST_RE.test(slug)) throw httpError(400, '链接标识只能包含小写字母、数字、连字符和下划线');
  const title = String(data.title || '').trim();
  if (!title || [...title].length > 120) throw httpError(400, '标题不能为空且不超过 120 个字符');
  const format = data.format === 'html' ? 'html' : data.format === 'md' || data.format === 'markdown' ? 'md' : '';
  if (!format) throw httpError(400, '格式只能是 md 或 html');
  const content = String(data.content || '');
  if (!content.trim()) throw httpError(400, '内容不能为空');
  if (Buffer.byteLength(content, 'utf8') > 2 * 1024 * 1024) throw httpError(400, '内容超过 2MB');
  if (content.includes('\u0000')) throw httpError(400, '内容包含非法字符');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(data.date || '')) ? String(data.date) : new Date().toISOString().slice(0, 10);
  const tags = Array.isArray(data.tags) ? data.tags.map((t) => String(t).trim()).filter(Boolean) : [];
  if (tags.length > 10 || tags.some((t) => [...t].length > 30)) throw httpError(400, '标签最多 10 个，每个不超过 30 个字符');
  const summary = String(data.summary || '').trim().slice(0, 200);
  return { slug, title, format, content, date, tags, summary };
}

async function githubUpsertPost(post) {
  const ext = post.format === 'html' ? 'html' : 'md';
  const file = CONFIG.github.postsDir + '/' + post.slug + '.' + ext;
  const otherFile = CONFIG.github.postsDir + '/' + post.slug + (ext === 'html' ? '.md' : '.html');
  const fileContent = buildFrontmatter(post) + post.content.replace(/\r\n/g, '\n').replace(/\s+$/, '') + '\n';
  const sha = await getFileSha(file);
  const r = await github('PUT', repoPath(file), {
    message: (sha ? 'update' : 'post') + ': ' + post.title,
    content: Buffer.from(fileContent, 'utf8').toString('base64'),
    branch: CONFIG.github.branch,
    ...(sha ? { sha } : {})
  });
  if (r.status !== 200 && r.status !== 201) {
    throw httpError(502, 'GitHub 写入失败：' + (r.data.message || r.status));
  }
  const otherSha = await getFileSha(otherFile);
  if (otherSha) {
    await github('DELETE', repoPath(otherFile), {
      message: 'chore: remove ' + otherFile,
      sha: otherSha,
      branch: CONFIG.github.branch
    });
  }
  scheduleRebuild();
  return { file, commitUrl: r.data.commit && r.data.commit.html_url };
}

function validateProfile(data) {
  if (!data || typeof data !== 'object') throw httpError(400, '请求体不合法');
  const title = String(data.title || '').trim() || '个人主页';
  if ([...title].length > 120) throw httpError(400, '标题不能超过 120 个字符');
  const format = data.format === 'html' ? 'html' : data.format === 'md' || data.format === 'markdown' ? 'md' : '';
  if (!format) throw httpError(400, '格式只能是 md 或 html');
  const content = String(data.content || '');
  if (!content.trim()) throw httpError(400, '内容不能为空');
  if (Buffer.byteLength(content, 'utf8') > 2 * 1024 * 1024) throw httpError(400, '内容超过 2MB');
  if (content.includes('\u0000')) throw httpError(400, '内容包含非法字符');
  return { title, format, content };
}

async function githubUpsertFile(file, otherFile, message, fileContent) {
  const sha = await getFileSha(file);
  const r = await github('PUT', repoPath(file), {
    message,
    content: Buffer.from(fileContent, 'utf8').toString('base64'),
    branch: CONFIG.github.branch,
    ...(sha ? { sha } : {})
  });
  if (r.status !== 200 && r.status !== 201) {
    throw httpError(502, 'GitHub 写入失败：' + (r.data.message || r.status));
  }
  const otherSha = await getFileSha(otherFile);
  if (otherSha) {
    await github('DELETE', repoPath(otherFile), {
      message: 'chore: remove ' + otherFile,
      sha: otherSha,
      branch: CONFIG.github.branch
    });
  }
  scheduleRebuild();
  return { file, commitUrl: r.data.commit && r.data.commit.html_url };
}

async function saveProfile(req, res, cors) {
  const raw = await readBody(req, CONFIG.limits.maxBodyBytes);
  authenticate(req, raw);
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw httpError(400, '请求体不是合法 JSON');
  }
  const profile = validateProfile(data);
  ensureGithub();
  const ext = profile.format === 'html' ? 'html' : 'md';
  const file = CONFIG.github.profileDir + '/profile.' + ext;
  const otherFile = CONFIG.github.profileDir + '/profile.' + (ext === 'html' ? 'md' : 'html');
  const frontmatter = [
    '---',
    'title: ' + JSON.stringify(profile.title),
    'updated: ' + new Date().toISOString().slice(0, 10),
    '---',
    ''
  ].join('\n');
  const fileContent = frontmatter + profile.content.replace(/\r\n/g, '\n').replace(/\s+$/, '') + '\n';
  const result = await githubUpsertFile(file, otherFile, 'profile: ' + profile.title, fileContent);
  sendJson(res, 200, { ok: true, ...result }, cors);
  return 200;
}

function validateAnnouncement(data) {
  const content = String(data.content || '');
  if (!content.trim()) throw httpError(400, '公告内容不能为空');
  if (Buffer.byteLength(content, 'utf8') > 64 * 1024) throw httpError(400, '公告内容超过 64KB');
  if (content.includes('\u0000')) throw httpError(400, '内容包含非法字符');
  return { content };
}

function validateLinks(data) {
  const raw = Array.isArray(data.links) ? data.links : [];
  if (raw.length > 50) throw httpError(400, '链接最多 50 个');
  const links = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') throw httpError(400, '链接格式不合法');
    const label = String(item.label || '').trim();
    const url = String(item.url || '').trim();
    if (!label) continue;
    if ([...label].length > 30) throw httpError(400, '链接名称不能超过 30 个字符');
    if (!url) throw httpError(400, '链接「' + label + '」缺少地址');
    if (Buffer.byteLength(url, 'utf8') > 1024) throw httpError(400, '链接地址过长');
    if (url.includes('\u0000')) throw httpError(400, '链接地址包含非法字符');
    // 只允许 http/https 或站内绝对路径，避免 javascript: 之类的协议
    if (!/^https?:\/\//i.test(url) && !url.startsWith('/')) {
      throw httpError(400, '链接地址只能以 http://、https:// 或 / 开头');
    }
    // group 区分用途：follow = Follow Me（社交/订阅），friends = 友链
    const group = item.group === 'friends' ? 'friends' : 'follow';
    links.push({ label, url, group });
  }
  return { links };
}

async function saveAnnouncement(req, res, cors) {
  const raw = await readBody(req, 256 * 1024);
  authenticate(req, raw);
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw httpError(400, '请求体不是合法 JSON');
  }
  const ann = validateAnnouncement(data);
  ensureGithub();
  const file = CONFIG.github.announcementFile;
  const frontmatter = ['---', 'title: "公告"', '---', ''].join('\n');
  const fileContent = frontmatter + ann.content.replace(/\r\n/g, '\n').replace(/\s+$/, '') + '\n';
  const result = await githubUpsertFile(file, file.replace(/\.md$/, '.html'), 'announcement: 更新公告', fileContent);
  sendJson(res, 200, { ok: true, ...result }, cors);
  return 200;
}

async function saveLinks(req, res, cors) {
  const raw = await readBody(req, 256 * 1024);
  authenticate(req, raw);
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw httpError(400, '请求体不是合法 JSON');
  }
  const parsed = validateLinks(data);
  ensureGithub();
  const file = CONFIG.github.linksFile;
  const fileContent = JSON.stringify(parsed.links, null, 2) + '\n';
  const result = await githubUpsertFile(file, file.replace(/\.json$/, '.txt'), 'links: 更新侧边栏链接', fileContent);
  sendJson(res, 200, { ok: true, ...result }, cors);
  return 200;
}

// ---------- 路由 ----------

function listComments(req, res, url, cors) {
  const post = url.searchParams.get('post') || '';
  if (!POST_RE.test(post)) throw httpError(400, '参数 post 不合法');
  const comments = store.listByPost(post, 200).map(publicComment);
  sendJson(res, 200, { ok: true, comments }, cors);
  return 200;
}

async function createComment(req, res, cors, ip, now) {
  const raw = await readBody(req, 64 * 1024);
  let data;
  try {
    data = JSON.parse(raw || '{}');
  } catch {
    throw httpError(400, '请求体不是合法 JSON');
  }

  // 蜜罐字段：机器人填了就假装成功
  if (typeof data.website === 'string' && data.website.trim() !== '') {
    sendJson(res, 200, { ok: true, comment: { id: 0, author: '访客', content: '', createdAt: now } }, cors);
    return 200;
  }

  const post = typeof data.post === 'string' ? data.post.trim() : '';
  if (!POST_RE.test(post)) throw httpError(400, '参数 post 不合法');
  const author = cleanText(data.author, CONFIG.limits.nameMaxLength, '昵称');
  const content = cleanText(data.content, CONFIG.limits.maxLength, '评论内容');

  const options = {
    windowMs: CONFIG.limits.windowSeconds * 1000,
    max: CONFIG.limits.maxPerWindow,
    cooldownMs: CONFIG.limits.cooldownSeconds * 1000
  };
  const key = sha256Hex(CONFIG.ipSalt + '|' + ip);
  const check = takeSlot(commentBuckets, key, now, options, false);
  if (!check.ok) {
    sendJson(res, 429, { ok: false, error: '评论太频繁，请稍后再试', retryAfter: check.retryAfter }, cors);
    return 429;
  }

  const comment = await store.add({ post, author, content, ipHash: key, createdAt: now });
  takeSlot(commentBuckets, key, now, options, true);
  sendJson(res, 201, { ok: true, comment: publicComment(comment) }, cors);
  return 201;
}

function issueChallenge(req, res, cors, ip, now) {
  const limit = takeSlot(challengeBuckets, ip, now, { windowMs: 60000, max: 20, cooldownMs: 0 }, true);
  if (!limit.ok) {
    sendJson(res, 429, { ok: false, error: '请求过于频繁', retryAfter: limit.retryAfter }, cors);
    return 429;
  }
  sendJson(res, 200, { ok: true, nonce: createNonce(), expiresAt: now + NONCE_TTL_MS }, cors);
  return 200;
}

async function createPost(req, res, cors) {
  const raw = await readBody(req, CONFIG.limits.maxBodyBytes);
  authenticate(req, raw);
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw httpError(400, '请求体不是合法 JSON');
  }
  const post = validatePost(data);
  ensureGithub();
  const result = await githubUpsertPost(post);
  sendJson(res, 200, { ok: true, ...result }, cors);
  return 200;
}

async function deletePost(req, res, cors, slug) {
  const raw = await readBody(req, 1024);
  authenticate(req, raw);
  ensureGithub();
  const removed = [];
  for (const ext of ['md', 'html']) {
    const file = CONFIG.github.postsDir + '/' + slug + '.' + ext;
    const sha = await getFileSha(file);
    if (!sha) continue;
    const r = await github('DELETE', repoPath(file), {
      message: 'delete: ' + file,
      sha,
      branch: CONFIG.github.branch
    });
    if (r.status !== 200) throw httpError(502, 'GitHub 删除失败：' + (r.data.message || r.status));
    removed.push(file);
  }
  if (removed.length) scheduleRebuild();
  sendJson(res, 200, { ok: true, removed }, cors);
  return 200;
}

async function listAllComments(req, res, url, cors) {
  const raw = await readBody(req, 1024);
  authenticate(req, raw);
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 100, 1), 500);
  const comments = store.listRecent(limit).map((c) => ({ ...publicComment(c), post: c.post }));
  sendJson(res, 200, { ok: true, comments }, cors);
  return 200;
}

async function deleteComment(req, res, cors, id) {
  const raw = await readBody(req, 1024);
  authenticate(req, raw);
  const removed = await store.remove(id);
  if (!removed) throw httpError(404, '评论不存在');
  sendJson(res, 200, { ok: true }, cors);
  return 200;
}

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const cors = corsHeaders(req);
  if (cors === null) {
    sendJson(res, 403, { ok: false, error: '来源不被允许' });
    return 403;
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    res.end();
    return 204;
  }

  const ip = clientIp(req);
  const now = Date.now();
  const general = takeSlot(generalBuckets, ip, now, { windowMs: 60000, max: 120, cooldownMs: 0 }, true);
  if (!general.ok) {
    sendJson(res, 429, { ok: false, error: '请求过于频繁', retryAfter: general.retryAfter }, cors);
    return 429;
  }

  if (pathname === '/healthz' && req.method === 'GET') {
    sendJson(res, 200, { ok: true, time: now }, cors);
    return 200;
  }
  if (pathname === '/api/comments' && req.method === 'GET') return listComments(req, res, url, cors);
  if (pathname === '/api/comments' && req.method === 'POST') return createComment(req, res, cors, ip, now);
  if (pathname === '/api/auth/challenge' && req.method === 'GET') return issueChallenge(req, res, cors, ip, now);

  const postMatch = /^\/api\/admin\/posts\/([a-z0-9][a-z0-9-_]{0,59})$/.exec(pathname);
  const commentMatch = /^\/api\/admin\/comments\/(\d+)$/.exec(pathname);
  if (pathname === '/api/admin/posts' && req.method === 'POST') return createPost(req, res, cors);
  if (pathname === '/api/admin/profile' && req.method === 'POST') return saveProfile(req, res, cors);
  if (pathname === '/api/admin/announcement' && req.method === 'POST') return saveAnnouncement(req, res, cors);
  if (pathname === '/api/admin/links' && req.method === 'POST') return saveLinks(req, res, cors);
  if (postMatch && req.method === 'DELETE') return deletePost(req, res, cors, postMatch[1]);
  if (pathname === '/api/admin/comments' && req.method === 'GET') return listAllComments(req, res, url, cors);
  if (commentMatch && req.method === 'DELETE') return deleteComment(req, res, cors, Number(commentMatch[1]));

  sendJson(res, 404, { ok: false, error: '接口不存在' }, cors);
  return 404;
}

const server = http.createServer(async (req, res) => {
  const start = Date.now();
  let status = 500;
  try {
    status = await route(req, res);
  } catch (err) {
    status = err.statusCode || 500;
    if (!res.headersSent) {
      sendJson(res, status, { ok: false, error: status >= 500 ? '服务器内部错误' : err.message });
    } else {
      res.end();
    }
    if (status >= 500) console.error('[error]', err);
  }
  console.log(new Date().toISOString() + ' ' + req.method + ' ' + req.url + ' ' + status + ' ' + (Date.now() - start) + 'ms');
});

server.listen(CONFIG.port, CONFIG.host, () => {
  console.log('[start] 博客后端监听 ' + CONFIG.host + ':' + CONFIG.port);
  console.log('[start] 允许来源: ' + (CONFIG.allowedOrigins.join(', ') || '(未设置)'));
  console.log('[start] RSA 公钥: ' + (publicKey ? '已配置' : '未配置') + '，GitHub 仓库: ' + (CONFIG.github.owner + '/' + CONFIG.github.repo || '未配置'));
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
