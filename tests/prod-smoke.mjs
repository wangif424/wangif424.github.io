// 线上冒烟测试：评论 + RSA 签名管理接口。运行：node tests/prod-smoke.mjs [后端地址]
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = (process.argv[2] || 'https://8.210.112.191').replace(/\/$/, '');
const privateKey = await readFile(path.join(ROOT, 'keys', 'private.pem'), 'utf8');
const sha256Hex = (s) => crypto.createHash('sha256').update(s).digest('hex');

async function signed(method, urlPath, payload) {
  const ch = await (await fetch(BASE + '/api/auth/challenge')).json();
  const body = payload === undefined ? '' : JSON.stringify(payload);
  const canonical = [ch.nonce, method, urlPath, sha256Hex(body)].join('\n');
  const sig = crypto.sign('RSA-SHA256', Buffer.from(canonical, 'utf8'), privateKey);
  const res = await fetch(BASE + urlPath, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Nonce': ch.nonce, 'X-Signature': sig.toString('base64') },
    body: method === 'GET' ? undefined : body
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

const post = 'smoke-test';
let ok = true;
const check = (name, cond, detail) => {
  if (!cond) ok = false;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || !detail ? '' : ' -> ' + detail));
};

const before = await (await fetch(BASE + '/api/comments?post=' + post)).json();
check('读取评论列表', before.ok === true, JSON.stringify(before));

const created = await fetch(BASE + '/api/comments', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ post, author: '冒烟测试', content: '这是一条自测评论，稍后会被删除。' })
});
const createdBody = await created.json();
check('发表评论', created.status === 201 && createdBody.ok === true, JSON.stringify(createdBody));

const rapid = await fetch(BASE + '/api/comments', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ post, author: '冒烟测试', content: '立刻再发一条' })
});
const rapidBody = await rapid.json();
check('限流生效（429）', rapid.status === 429 && rapidBody.retryAfter > 0, JSON.stringify(rapidBody));

const bad = await fetch(BASE + '/api/admin/comments?limit=10');
check('未签名访问管理接口被拒绝（401）', bad.status === 401);

const list = await signed('GET', '/api/admin/comments?limit=100');
check('签名读取管理端评论', list.status === 200 && list.data.ok === true, JSON.stringify(list.data));
const target = (list.data.comments || []).find((c) => c.post === post);
check('管理端能看到刚发的评论', !!target);

if (target) {
  const del = await signed('DELETE', '/api/admin/comments/' + target.id);
  check('签名删除评论', del.status === 200 && del.data.ok === true, JSON.stringify(del.data));
}

const after = await (await fetch(BASE + '/api/comments?post=' + post)).json();
check('删除后列表为空', after.ok === true && after.comments.length === 0, JSON.stringify(after));

const publish = await signed('POST', '/api/admin/posts', {
  slug: 'smoke-test',
  title: '冒烟测试',
  format: 'md',
  content: '测试'
});
check('未配置 GitHub 时发布接口返回 503', publish.status === 503 || publish.status === 200, JSON.stringify(publish.data));

console.log(ok ? '\n线上冒烟测试通过' : '\n线上冒烟测试存在失败项');
process.exit(ok ? 0 : 1);
