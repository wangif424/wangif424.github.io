// 线上验证：从控制面板保存个人主页 -> 仓库更新 -> 站点更新
// 用法：node tests/prod-profile.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.BLOG_API_BASE || 'https://blog.wangif424.top';
const ORIGIN = process.env.BLOG_ORIGIN || 'https://blog.wangif424.top';
const REPO = process.env.BLOG_REPO || 'wangif424/wangif424.github.io';

const privateKey = fs.readFileSync(path.join(root, 'keys', 'private.pem'), 'utf8');
const sha256Hex = (s) => crypto.createHash('sha256').update(s).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0;
let fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('  [通过] ' + name); }
  else { fail++; console.log('  [失败] ' + name + (extra ? ' — ' + extra : '')); }
}

async function signed(method, path, payload) {
  const chRes = await fetch(BASE + '/api/auth/challenge', { headers: { Origin: ORIGIN } });
  const ch = await chRes.json();
  const body = payload === undefined ? '' : JSON.stringify(payload);
  const canonical = [ch.nonce, method, path, sha256Hex(body)].join('\n');
  const signature = crypto.sign('RSA-SHA256', Buffer.from(canonical, 'utf8'), privateKey).toString('base64');
  return fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'X-Nonce': ch.nonce, 'X-Signature': signature },
    body: method === 'GET' || method === 'HEAD' ? undefined : body
  });
}

async function repoFile(file) {
  const r = await fetch('https://api.github.com/repos/' + REPO + '/contents/' + file + '?ref=main&t=' + Date.now(), {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'blog-e2e' }
  });
  if (r.status !== 200) return { status: r.status, text: '' };
  const j = await r.json();
  return { status: 200, text: Buffer.from(j.content, 'base64').toString('utf8') };
}

async function waitForBody(url, needle, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'blog-e2e' } });
      if (r.status === 200) {
        const t = await r.text();
        if (t.includes(needle)) return true;
      }
    } catch {}
    await sleep(10000);
  }
  return false;
}

const MARK = '联调标记' + Date.now();

console.log('\n[1] 读取当前个人主页');
const before = await repoFile('pages/profile.md');
const beforeHtml = await repoFile('pages/profile.html');
const activeFile = before.status === 200 ? 'pages/profile.md' : beforeHtml.status === 200 ? 'pages/profile.html' : '';
check('仓库里存在个人主页文件', !!activeFile, activeFile || '都没有');

console.log('\n[2] 用签名保存新内容');
const payload = { title: '个人主页', format: 'md', content: '# 关于我\n\n' + MARK + '\n\n这是通过控制面板保存的联调内容。\n' };
const res = await signed('POST', '/api/admin/profile', payload);
const body = await res.json();
check('保存返回 200', res.status === 200 && body.ok === true, JSON.stringify(body));
check('返回提交链接', typeof body.commitUrl === 'string' && body.commitUrl.indexOf('https://') === 0, String(body.commitUrl));

console.log('\n[3] 仓库内容');
const after = await repoFile('pages/profile.md');
check('pages/profile.md 已写入', after.status === 200);
check('内容包含新标记', after.text.includes(MARK), after.text.slice(0, 120));
check('frontmatter 含标题', after.text.startsWith('---\ntitle: "个人主页"'), after.text.slice(0, 40));

console.log('\n[4] 站点更新（最多 4 分钟）');
const updated = await waitForBody(ORIGIN + '/profile/', MARK, 240000);
check('线上个人主页显示新内容', updated, ORIGIN + '/profile/');

console.log('\n[5] 还原原内容');
const restore = await signed('POST', '/api/admin/profile', {
  title: '个人主页',
  format: 'md',
  content: '你好，我是 wangif424。\n\n这里是个人主页，内容可以在控制面板的「个人主页」卡片里随时修改，支持 Markdown 或 HTML。\n'
});
check('还原返回 200', restore.status === 200);
const restored = await waitForBody(ORIGIN + '/profile/', '你好，我是 wangif424', 240000);
check('线上已还原', restored);

console.log('\n结果: ' + pass + ' 项通过, ' + fail + ' 项失败');
process.exit(fail ? 1 : 0);