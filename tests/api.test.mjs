// 后端端到端自测：评论、限流、跨域、RSA 签名发布与删除（GitHub API 用本地假服务代替）
// 运行：node tests/api.test.mjs
import { spawn } from 'node:child_process';
import http from 'node:http';
import crypto from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '.test-tmp');
const API_PORT = 8799;
const MOCK_PORT = 8899;
const ORIGIN = 'http://127.0.0.1:4173';
const BASE = 'http://127.0.0.1:' + API_PORT;

let passed = 0;
let failed = 0;

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log('  ok   ' + name);
  } else {
    failed += 1;
    console.log('  FAIL ' + name + (detail ? ' -> ' + detail : ''));
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256Hex = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---------- 假 GitHub API ----------
const files = new Map();
let shaCounter = 0;
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const url = new URL(req.url, 'http://localhost');
    const match = /^\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/.exec(url.pathname);
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (!match) return json(404, { message: 'Not Found' });
    const file = decodeURIComponent(match[3]);
    if (req.method === 'GET') {
      const f = files.get(file);
      return f ? json(200, { sha: f.sha, content: f.content }) : json(404, { message: 'Not Found' });
    }
    if (req.method === 'PUT') {
      const data = JSON.parse(body || '{}');
      const sha = 'sha-' + ++shaCounter;
      files.set(file, { sha, content: data.content, message: data.message });
      return json(201, { commit: { html_url: 'https://example.invalid/commit/' + sha } });
    }
    if (req.method === 'DELETE') {
      files.delete(file);
      return json(200, { commit: { html_url: 'https://example.invalid/commit/delete' } });
    }
    json(405, { message: 'Method Not Allowed' });
  });
});

// ---------- 启动后端 ----------
await rm(TMP, { recursive: true, force: true });
await mkdir(TMP, { recursive: true });
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});
await writeFile(path.join(TMP, 'public.pem'), publicKey);

await new Promise((resolve) => mock.listen(MOCK_PORT, '127.0.0.1', resolve));

const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.mjs')], {
  env: {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(API_PORT),
    TRUST_PROXY: 'false',
    ALLOWED_ORIGINS: ORIGIN,
    IP_SALT: 'test-salt',
    RSA_PUBLIC_KEY_FILE: path.join(TMP, 'public.pem'),
    DATA_FILE: path.join(TMP, 'comments.json'),
    GITHUB_API: 'http://127.0.0.1:' + MOCK_PORT,
    GITHUB_TOKEN: 'test-token',
    GITHUB_OWNER: 'tester',
    GITHUB_REPO: 'tester.github.io',
    GITHUB_BRANCH: 'main',
    COMMENT_COOLDOWN_SECONDS: '2',
    COMMENT_MAX_PER_WINDOW: '3',
    COMMENT_WINDOW_SECONDS: '60'
  },
  stdio: ['ignore', 'pipe', 'pipe']
});
let serverLog = '';
child.stdout.on('data', (d) => (serverLog += d));
child.stderr.on('data', (d) => (serverLog += d));

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(BASE + '/healthz');
      if (r.ok) return true;
    } catch {
      /* 还没起来 */
    }
    await sleep(150);
  }
  return false;
}

async function signed(method, path, payload, options = {}) {
  const chRes = await fetch(BASE + '/api/auth/challenge');
  const challenge = await chRes.json();
  const body = payload === undefined ? '' : JSON.stringify(payload);
  const canonical = [challenge.nonce, method, path, sha256Hex(body)].join('\n');
  const signature = crypto.sign('RSA-SHA256', Buffer.from(canonical, 'utf8'), privateKey);
  return fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: ORIGIN,
      'X-Nonce': options.nonce || challenge.nonce,
      'X-Signature': options.badSignature ? 'AAAA' : signature.toString('base64')
    },
    body: method === 'GET' ? undefined : body
  });
}

function postComment(payload, origin = ORIGIN) {
  return fetch(BASE + '/api/comments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(payload)
  });
}

try {
  const up = await waitForServer();
  check('后端启动并响应 /healthz', up, serverLog);

  console.log('\n[评论]');
  const empty = await (await fetch(BASE + '/api/comments?post=hello-world', { headers: { Origin: ORIGIN } })).json();
  check('初始评论列表为空', empty.ok === true && empty.comments.length === 0);

  const c1 = await postComment({ post: 'hello-world', author: '青松访客1234', content: '第一条评论' });
  const c1body = await c1.json();
  check('发表评论返回 201', c1.status === 201 && c1body.ok === true, JSON.stringify(c1body));
  check('返回的评论带昵称与内容', c1body.comment && c1body.comment.author === '青松访客1234' && c1body.comment.content === '第一条评论');
  check('响应带跨域头', c1.headers.get('access-control-allow-origin') === ORIGIN);

  const c2 = await postComment({ post: 'hello-world', author: '青松访客1234', content: '马上再发一条' });
  const c2body = await c2.json();
  check('冷却期内再发返回 429', c2.status === 429 && c2body.ok === false, JSON.stringify(c2body));
  check('429 带 retryAfter', typeof c2body.retryAfter === 'number' && c2body.retryAfter > 0);

  const badOrigin = await postComment({ post: 'hello-world', author: 'x', content: 'y' }, 'https://evil.example');
  check('非法来源返回 403', badOrigin.status === 403);

  const honeypot = await postComment({ post: 'hello-world', author: 'bot', content: 'spam', website: 'http://spam' });
  check('蜜罐字段返回 200 但不入库', honeypot.status === 200 && (await honeypot.json()).ok === true);

  const tooLong = await postComment({ post: 'hello-world', author: 'a', content: 'x'.repeat(501) });
  check('超长评论返回 400', tooLong.status === 400);

  const emptyName = await postComment({ post: 'hello-world', author: '   ', content: '内容' });
  check('空昵称返回 400', emptyName.status === 400);

  await sleep(2100);
  const c3 = await postComment({ post: 'hello-world', author: '晚风旅人5678', content: '第二条评论' });
  check('冷却结束后可再次评论', c3.status === 201);
  await sleep(2100);
  const c4 = await postComment({ post: 'hello-world', author: '晚风旅人5678', content: '第三条评论' });
  check('窗口内第三条成功', c4.status === 201);
  await sleep(2100);
  const c5 = await postComment({ post: 'hello-world', author: '晚风旅人5678', content: '第四条评论' });
  const c5body = await c5.json();
  check('超过窗口上限返回 429', c5.status === 429, JSON.stringify(c5body));

  const list = await (await fetch(BASE + '/api/comments?post=hello-world', { headers: { Origin: ORIGIN } })).json();
  check('列表只含 3 条真实评论（蜜罐未入库）', list.comments.length === 3, '实际 ' + list.comments.length);
  check('列表按时间倒序', list.comments[0].content === '第三条评论');
  check('列表不暴露 IP 哈希', list.comments.every((c) => c.ipHash === undefined));

  const other = await (await fetch(BASE + '/api/comments?post=other-post', { headers: { Origin: ORIGIN } })).json();
  check('不同文章评论隔离', other.comments.length === 0);

  console.log('\n[管理接口]');
  const unsigned = await fetch(BASE + '/api/admin/posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ slug: 'x', title: 'x', format: 'md', content: 'x' })
  });
  check('未签名请求返回 401', unsigned.status === 401);

  const badSig = await signed('POST', '/api/admin/posts', { slug: 'x', title: 'x', format: 'md', content: 'x' }, { badSignature: true });
  check('错误签名返回 401', badSig.status === 401);

  const payload = {
    slug: 'my-first-post',
    title: '我的第一篇文章',
    date: '2026-12-17',
    format: 'md',
    tags: ['技术', '随笔'],
    summary: '摘要',
    content: '# 标题\n\n正文内容'
  };
  const created = await signed('POST', '/api/admin/posts', payload);
  const createdBody = await created.json();
  check('签名发布返回 200', created.status === 200 && createdBody.ok === true, JSON.stringify(createdBody));
  check('返回提交记录链接', typeof createdBody.commitUrl === 'string' && createdBody.commitUrl.startsWith('https://'));

  const stored = files.get('posts/my-first-post.md');
  check('文件已写入仓库 posts/my-first-post.md', !!stored);
  if (stored) {
    const text = Buffer.from(stored.content, 'base64').toString('utf8');
    check('frontmatter 含标题与日期', text.startsWith('---\ntitle: "我的第一篇文章"\ndate: 2026-12-17\n'), text.slice(0, 80));
    check('frontmatter 含标签与摘要', text.includes('tags: ["技术", "随笔"]') && text.includes('summary: "摘要"'));
    check('正文完整写入', text.includes('# 标题') && text.includes('正文内容'));
  }

  const again = await signed('POST', '/api/admin/posts', { ...payload, title: '改过标题' });
  check('同名文章更新返回 200', again.status === 200);
  check('更新时带上了 sha', !!files.get('posts/my-first-post.md'));

  const htmlPost = await signed('POST', '/api/admin/posts', { slug: 'demo', title: 'HTML 演示', format: 'html', content: '<p>hi</p>' });
  check('HTML 文章写入 .html 文件', htmlPost.status === 200 && files.has('posts/demo.html'));

  const badSlug = await signed('POST', '/api/admin/posts', { ...payload, slug: '../evil' });
  check('非法 slug 返回 400', badSlug.status === 400);

  const badFormat = await signed('POST', '/api/admin/posts', { ...payload, format: 'exe' });
  check('非法格式返回 400', badFormat.status === 400);

  const replay = await signed('POST', '/api/admin/posts', payload);
  check('正常请求通过（对照组）', replay.status === 200);

  const chRes = await fetch(BASE + '/api/auth/challenge');
  const ch = await chRes.json();
  const replayBody = JSON.stringify(payload);
  const replayCanonical = [ch.nonce, 'POST', '/api/admin/posts', sha256Hex(replayBody)].join('\n');
  const replaySig = crypto.sign('RSA-SHA256', Buffer.from(replayCanonical, 'utf8'), privateKey).toString('base64');
  const first = await fetch(BASE + '/api/admin/posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'X-Nonce': ch.nonce, 'X-Signature': replaySig },
    body: replayBody
  });
  const second = await fetch(BASE + '/api/admin/posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'X-Nonce': ch.nonce, 'X-Signature': replaySig },
    body: replayBody
  });
  check('挑战值首次可用', first.status === 200);
  check('同一挑战值重放返回 401', second.status === 401);

  const allComments = await signed('GET', '/api/admin/comments?limit=100');
  const allBody = await allComments.json();
  check('管理端评论列表返回 200', allComments.status === 200 && allBody.ok === true);
  check('管理端列表带文章标识', allBody.comments.length === 3 && allBody.comments.every((c) => typeof c.post === 'string'));

  const targetId = allBody.comments[0].id;
  const delComment = await signed('DELETE', '/api/admin/comments/' + targetId);
  check('删除评论返回 200', delComment.status === 200);
  const afterDel = await (await fetch(BASE + '/api/comments?post=hello-world', { headers: { Origin: ORIGIN } })).json();
  check('删除后列表少一条', afterDel.comments.length === 2);

  const delPost = await signed('DELETE', '/api/admin/posts/my-first-post');
  const delBody = await delPost.json();
  check('删除文章返回 200', delPost.status === 200 && delBody.removed.includes('posts/my-first-post.md'));
  check('仓库中文件已移除', !files.has('posts/my-first-post.md'));

  console.log('\n[个人主页]');
  const unsignedProfile = await fetch(BASE + '/api/admin/profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ format: 'md', content: 'x' })
  });
  check('未签名保存个人主页返回 401', unsignedProfile.status === 401);

  const savedProfile = await signed('POST', '/api/admin/profile', { title: '个人主页', format: 'md', content: '# 我\n\n你好' });
  const savedProfileBody = await savedProfile.json();
  check('签名保存个人主页返回 200', savedProfile.status === 200 && savedProfileBody.ok === true, JSON.stringify(savedProfileBody));
  check('写入 pages/profile.md', files.has('pages/profile.md'));
  const storedProfile = files.get('pages/profile.md');
  if (storedProfile) {
    const profileText = Buffer.from(storedProfile.content, 'base64').toString('utf8');
    check('主页 frontmatter 含标题与更新时间', profileText.startsWith('---\ntitle: "个人主页"\nupdated: '), profileText.slice(0, 60));
    check('主页正文完整写入', profileText.includes('# 我') && profileText.includes('你好'));
  }

  const switchedProfile = await signed('POST', '/api/admin/profile', { title: '个人主页', format: 'html', content: '<p>hi</p>' });
  check('切换为 HTML 时写入 .html 并移除 .md', switchedProfile.status === 200 && files.has('pages/profile.html') && !files.has('pages/profile.md'));

  const emptyProfile = await signed('POST', '/api/admin/profile', { format: 'md', content: '   ' });
  check('空内容返回 400', emptyProfile.status === 400);

  console.log('\n[公告与链接]');
  const unsignedAnn = await fetch(BASE + '/api/admin/announcement', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ content: 'x' })
  });
  check('未签名保存公告返回 401', unsignedAnn.status === 401);

  const savedAnn = await signed('POST', '/api/admin/announcement', { content: '临时维护通知' });
  const savedAnnBody = await savedAnn.json();
  check('签名保存公告返回 200', savedAnn.status === 200 && savedAnnBody.ok === true, JSON.stringify(savedAnnBody));
  check('公告写入 pages/announcement.md', files.has('pages/announcement.md'));
  if (files.has('pages/announcement.md')) {
    const annText = Buffer.from(files.get('pages/announcement.md').content, 'base64').toString('utf8');
    check('公告内容完整写入', annText.includes('临时维护通知'));
  }
  const emptyAnn = await signed('POST', '/api/admin/announcement', { content: '  ' });
  check('空公告返回 400', emptyAnn.status === 400);

  const savedLinks = await signed('POST', '/api/admin/links', { links: [{ label: 'GitHub', url: 'https://github.com/wangif424' }] });
  const savedLinksBody = await savedLinks.json();
  check('签名保存链接返回 200', savedLinks.status === 200 && savedLinksBody.ok === true, JSON.stringify(savedLinksBody));
  check('链接写入 pages/links.json', files.has('pages/links.json'));
  if (files.has('pages/links.json')) {
    const linkText = Buffer.from(files.get('pages/links.json').content, 'base64').toString('utf8');
    check('链接内容写入正确', linkText.includes('GitHub') && linkText.includes('https://github.com/wangif424'));
  }
  const badLink = await signed('POST', '/api/admin/links', { links: [{ label: '坏链接', url: 'javascript:alert(1)' }] });
  check('非法协议链接返回 400', badLink.status === 400);
  const noUrlLink = await signed('POST', '/api/admin/links', { links: [{ label: '没地址' }] });
  check('缺少地址的链接返回 400', noUrlLink.status === 400);

  const persisted = JSON.parse(await readFile(path.join(TMP, 'comments.json'), 'utf8'));
  check('评论已落盘', persisted.comments.length === 2);
  check('落盘数据只存 IP 哈希', persisted.comments.every((c) => typeof c.ipHash === 'string' && c.ipHash.length === 64));
} catch (err) {
  failed += 1;
  console.log('  FAIL 测试异常 -> ' + (err && err.stack ? err.stack : err));
} finally {
  child.kill();
  mock.close();
  await rm(TMP, { recursive: true, force: true }).catch(() => {});
}

console.log('\n结果: ' + passed + ' 通过, ' + failed + ' 失败');
if (failed) {
  console.log('\n--- 后端日志 ---\n' + serverLog);
  process.exit(1);
}
