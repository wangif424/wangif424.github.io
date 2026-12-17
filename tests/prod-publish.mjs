// 线上端到端验证：签名发布 -> 仓库出现 -> 站点出现 -> 删除；评论 -> 管理端删除
// 用法：node tests/prod-publish.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.BLOG_API_BASE || 'https://blog.wangif424.top';
const ORIGIN = process.env.BLOG_ORIGIN || 'https://blog.wangif424.top';
const REPO = process.env.BLOG_REPO || 'wangif424/wangif424.github.io';
const SLUG = 'e2e-check';

const privateKey = fs.readFileSync(path.join(root, 'keys', 'private.pem'), 'utf8');
const sha256Hex = (s) => crypto.createHash('sha256').update(s).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0;
let fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('  [通过] ' + name); }
  else { fail++; console.log('  [失败] ' + name + (extra ? ' — ' + extra : '')); }
}

async function signed(method, urlPath, payload) {
  const chRes = await fetch(BASE + '/api/auth/challenge', { headers: { Origin: ORIGIN } });
  const ch = await chRes.json();
  const body = payload === undefined ? '' : JSON.stringify(payload);
  const canonical = [ch.nonce, method, urlPath, sha256Hex(body)].join('\n');
  const signature = crypto.sign('RSA-SHA256', Buffer.from(canonical, 'utf8'), privateKey).toString('base64');
  return fetch(BASE + urlPath, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'X-Nonce': ch.nonce, 'X-Signature': signature },
    body: method === 'GET' || method === 'HEAD' ? undefined : body
  });
}

async function repoFileStatus(file) {
  const r = await fetch('https://api.github.com/repos/' + REPO + '/contents/' + file + '?ref=main&t=' + Date.now(), {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'blog-e2e' }
  });
  return r.status;
}

async function waitForStatus(url, want, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'blog-e2e' } });
      if (r.status === want) return true;
    } catch {}
    await sleep(10000);
  }
  return false;
}

const pageUrl = ORIGIN + '/posts/' + SLUG + '/';

console.log('\n[0] 清理上次残留');
const preRes = await signed('GET', '/api/admin/comments?limit=100');
if (preRes.status === 200) {
  const preBody = await preRes.json();
  const leftovers = preBody.comments.filter((c) => c.author === '联调访客');
  for (const c of leftovers) {
    await signed('DELETE', '/api/admin/comments/' + c.id);
    console.log('  已删除残留评论 ' + c.id);
  }
  if (!leftovers.length) console.log('  没有残留评论');
}
if ((await repoFileStatus('posts/' + SLUG + '.md')) === 200) {
  await signed('DELETE', '/api/admin/posts/' + SLUG);
  console.log('  已删除残留文章，等待站点构建…');
  await waitForStatus(pageUrl, 404, 240000);
}

console.log('\n[1] 签名发布文章');
const payload = {
  slug: SLUG,
  title: '联调测试文章',
  date: '2026-12-17',
  format: 'md',
  tags: ['联调'],
  summary: '端到端验证用，验证完会删除。',
  content: '## 联调测试\n\n这是端到端验证自动发布的文章，验证完成后会被删除。'
};
const created = await signed('POST', '/api/admin/posts', payload);
const createdBody = await created.json();
check('签名发布返回 200', created.status === 200 && createdBody.ok === true, JSON.stringify(createdBody));
check('返回提交链接', typeof createdBody.commitUrl === 'string' && createdBody.commitUrl.indexOf('https://') === 0, String(createdBody.commitUrl));
console.log('  提交: ' + createdBody.commitUrl);

console.log('\n[2] 仓库与站点');
check('仓库里出现 posts/' + SLUG + '.md', (await repoFileStatus('posts/' + SLUG + '.md')) === 200);
console.log('  等待 GitHub Actions 重新构建（最多 4 分钟）…');
const appeared = await waitForStatus(pageUrl, 200, 240000);
check('站点上出现新文章页面', appeared, pageUrl);

console.log('\n[3] 评论');
const postSlug = process.env.BLOG_TEST_POST || 'icpc-2026-sy';
let cRes = null;
let cBody = {};
for (let i = 0; i < 8; i++) {
  cRes = await fetch(BASE + '/api/comments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ post: postSlug, author: '联调访客', content: '端到端验证评论，稍后删除。' })
  });
  cBody = await cRes.json();
  if (cRes.status !== 429) break;
  console.log('  评论冷却中，等待 15 秒后重试');
  await sleep(15000);
}
check('发表评论返回 201', cRes.status === 201 && cBody.ok === true, JSON.stringify(cBody));
const commentId = cBody.comment ? cBody.comment.id : null;
const listRes = await fetch(BASE + '/api/comments?post=' + postSlug, { headers: { Origin: ORIGIN } });
const listBody = await listRes.json();
check('评论出现在列表里', listBody.comments.some((c) => c.id === commentId));

console.log('\n[4] 管理端删除评论');
const allRes = await signed('GET', '/api/admin/comments?limit=100');
const allBody = await allRes.json();
check('管理端能列出评论', allRes.status === 200 && allBody.ok === true, JSON.stringify(allBody).slice(0, 200));
const delComment = await signed('DELETE', '/api/admin/comments/' + commentId);
check('删除评论返回 200', delComment.status === 200);
const afterRes = await fetch(BASE + '/api/comments?post=' + postSlug, { headers: { Origin: ORIGIN } });
const afterBody = await afterRes.json();
check('删除后列表里没有它', !afterBody.comments.some((c) => c.id === commentId));

console.log('\n[5] 删除测试文章');
const delPost = await signed('DELETE', '/api/admin/posts/' + SLUG);
const delBody = await delPost.json();
check('删除文章返回 200', delPost.status === 200 && delBody.ok === true, JSON.stringify(delBody));
check('仓库里已经没有 posts/' + SLUG + '.md', (await repoFileStatus('posts/' + SLUG + '.md')) === 404);
console.log('  等待站点重新构建后页面消失（最多 4 分钟）…');
const gone = await waitForStatus(pageUrl, 404, 240000);
check('站点上测试文章页面已消失', gone, pageUrl);

console.log('\n结果: ' + pass + ' 项通过, ' + fail + ' 项失败');
process.exit(fail ? 1 : 0);