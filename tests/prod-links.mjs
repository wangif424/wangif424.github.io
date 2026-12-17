// 线上验证：侧边栏链接分组（follow / friends）能否被后端保存并还原
// 用法：node tests/prod-links.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.BLOG_API_BASE || 'https://blog.wangif424.top';
const ORIGIN = process.env.BLOG_ORIGIN || 'https://blog.wangif424.top';
const REPO = process.env.BLOG_REPO || 'wangif424/wangif424.github.io';
const FILE = 'pages/links.json';

const privateKey = fs.readFileSync(path.join(root, 'keys', 'private.pem'), 'utf8');
const sha256Hex = (s) => crypto.createHash('sha256').update(s).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0;
let fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('  [通过] ' + name); }
  else { fail++; console.log('  [失败] ' + name + (extra ? ' — ' + extra : '')); }
}

async function fetchRetry(url, options) {
  let lastErr;
  for (let i = 0; i < 4; i += 1) {
    try {
      const res = await fetch(url, options);
      if (res.status !== 502 && res.status !== 503 && res.status !== 504) return res;
      lastErr = new Error('HTTP ' + res.status);
    } catch (err) { lastErr = err; }
    await sleep(1500);
  }
  throw lastErr;
}

async function signed(method, urlPath, payload) {
  const chRes = await fetchRetry(BASE + '/api/auth/challenge', { headers: { Origin: ORIGIN } });
  const ch = await chRes.json();
  const body = payload === undefined ? '' : JSON.stringify(payload);
  const canonical = [ch.nonce, method, urlPath, sha256Hex(body)].join('\n');
  const signature = crypto.sign('RSA-SHA256', Buffer.from(canonical, 'utf8'), privateKey).toString('base64');
  return fetchRetry(BASE + urlPath, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'X-Nonce': ch.nonce, 'X-Signature': signature },
    body: method === 'GET' || method === 'HEAD' ? undefined : body
  });
}

async function readRemoteLinks() {
  const r = await fetchRetry('https://api.github.com/repos/' + REPO + '/contents/' + FILE + '?ref=main&t=' + Date.now(), {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'blog-e2e' }
  });
  if (!r.ok) return null;
  const j = await r.json();
  return JSON.parse(Buffer.from(j.content.replace(/\n/g, ''), 'base64').toString('utf8'));
}

async function waitLinks(predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const list = await readRemoteLinks();
    if (list && predicate(list)) return list;
    if (Date.now() > deadline) return list;
    await sleep(3000);
  }
}

console.log('[线上] 侧边栏链接分组 round-trip');
const original = await readRemoteLinks();
check('能读取线上 links.json', Array.isArray(original), original ? '' : '读取失败');
if (!Array.isArray(original)) {
  console.log('结果: ' + pass + ' 通过, ' + fail + ' 失败');
  process.exit(1);
}

const withFriends = original
  .map((l) => ({ label: l.label, url: l.url, group: 'follow' }))
  .concat([{ label: '分组测试友链', url: 'https://example.com/group-test', group: 'friends' }]);

const save1 = await signed('POST', '/api/admin/links', { links: withFriends });
check('签名保存带分组的链接返回 200', save1.status === 200, 'HTTP ' + save1.status);

const after = await waitLinks((l) => l.some((x) => x.group === 'friends'), 60000);
check('远端文件保留 friends 分组', Array.isArray(after) && after.some((x) => x.group === 'friends'), JSON.stringify(after));
check('远端文件保留 follow 分组', Array.isArray(after) && after.some((x) => x.group === 'follow'));

const restore = original.map((l) => ({ label: l.label, url: l.url, group: 'follow' }));
const save2 = await signed('POST', '/api/admin/links', { links: restore });
check('还原保存返回 200', save2.status === 200, 'HTTP ' + save2.status);

const restored = await waitLinks((l) => !l.some((x) => x.group === 'friends'), 60000);
check('已移除测试友链', Array.isArray(restored) && !restored.some((x) => x.group === 'friends'), JSON.stringify(restored));
check('原链接条目未丢失', Array.isArray(restored) && original.every((o) => restored.some((x) => x.label === o.label && x.url === o.url)), JSON.stringify(restored));

console.log('结果: ' + pass + ' 通过, ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
