// 线上验证：侧边栏渲染 + 控制面板保存公告与链接
// 用法：node tests/prod-sidebar.mjs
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

async function signed(method, p, payload) {
  const chRes = await fetch(BASE + '/api/auth/challenge', { headers: { Origin: ORIGIN } });
  const ch = await chRes.json();
  const body = payload === undefined ? '' : JSON.stringify(payload);
  const canonical = [ch.nonce, method, p, sha256Hex(body)].join('\n');
  const signature = crypto.sign('RSA-SHA256', Buffer.from(canonical, 'utf8'), privateKey).toString('base64');
  return fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'X-Nonce': ch.nonce, 'X-Signature': signature },
    body: method === 'GET' || method === 'HEAD' ? undefined : body
  });
}

// 网络偶尔不稳，统一加重试
async function fetchRetry(url, options, tries) {
  const n = tries || 4;
  let lastErr = null;
  for (let i = 0; i < n; i++) {
    try {
      const r = await fetch(url, options);
      return r;
    } catch (err) {
      lastErr = err;
      await sleep(3000);
    }
  }
  throw lastErr;
}

async function repoFile(file) {
  const r = await fetchRetry('https://api.github.com/repos/' + REPO + '/contents/' + file + '?ref=main&t=' + Date.now(), {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'blog-e2e' }
  });
  if (r.status !== 200) return { status: r.status, text: '' };
  const j = await r.json();
  return { status: 200, text: Buffer.from(j.content, 'base64').toString('utf8') };
}

const MARK = '联调公告' + Date.now();

// 先记住线上真实内容，测试结束后原样还原（避免覆盖用户自己的链接与分组）
const originalAnn = (await repoFile('pages/announcement.md')).text;
const originalLinks = JSON.parse((await repoFile('pages/links.json')).text);

console.log('\n[1] 线上侧边栏渲染');
const home = await (await fetchRetry(ORIGIN + '/')).text();
check('首页有侧边栏', home.includes('class="sidebar"'));
check('侧边栏有头像', home.includes('sb-avatar'));
check('侧边栏有每日一言', home.includes('sb-quote'));
check('侧边栏有最新文章', home.includes('sb-post-list'));
check('侧边栏有标签', home.includes('sb-tags'));
check('侧边栏有归档', home.includes('sb-archives'));
check('侧边栏有统计', home.includes('sb-stats'));
check('侧边栏有链接', home.includes('sb-links'));
check('文章页有返回主页按钮', (await (await fetchRetry(ORIGIN + '/posts/icpc-2026-sy/')).text()).includes('header-home'));

const archiveHtml = await (await fetchRetry(ORIGIN + '/archive/')).text();
check('归档页可访问且不是 404 页', archiveHtml.includes('archive-group') && !archiveHtml.includes('404'), archiveHtml.slice(0, 120));
check('归档页有年月分组标题', archiveHtml.includes('archive-month'));
check('归档页有年月跳转导航', archiveHtml.includes('archive-nav'));
const archiveHref = (home.match(/href="([^"]*\/archive\/[^"]*)"/) || [])[1];
check('侧边栏归档链接指向归档页', !!archiveHref && (await (await fetchRetry(ORIGIN + archiveHref)).text()).includes('archive-group'), String(archiveHref));
check('顶栏有归档入口', home.includes('href="/archive/"'));

console.log('\n[2] 控制面板保存公告');
const annRes = await signed('POST', '/api/admin/announcement', { content: MARK });
const annBody = await annRes.json();
check('保存公告返回 200', annRes.status === 200 && annBody.ok === true, JSON.stringify(annBody));
const annFile = await repoFile('pages/announcement.md');
check('仓库 pages/announcement.md 含新内容', annFile.text.includes(MARK), annFile.text.slice(0, 100));

console.log('\n[3] 控制面板保存链接');
const linksRes = await signed('POST', '/api/admin/links', { links: [{ label: '联调链接', url: 'https://example.com' }] });
const linksBody = await linksRes.json();
check('保存链接返回 200', linksRes.status === 200 && linksBody.ok === true, JSON.stringify(linksBody));
const linksFile = await repoFile('pages/links.json');
check('仓库 pages/links.json 含新链接', linksFile.text.includes('联调链接'), linksFile.text.slice(0, 100));

console.log('\n[4] 站点更新（最多 4 分钟）');
let siteOk = false;
for (let i = 0; i < 24; i++) {
  await sleep(10000);
  const h = await (await fetchRetry(ORIGIN + '/')).text();
  if (h.includes(MARK)) { siteOk = true; break; }
}
check('线上侧边栏显示新公告', siteOk);

console.log('\n[5] 还原');
const restoreAnn = await signed('POST', '/api/admin/announcement', { content: originalAnn });
check('还原公告返回 200', restoreAnn.status === 200);
const restoreLinks = await signed('POST', '/api/admin/links', { links: originalLinks });
check('还原链接返回 200', restoreLinks.status === 200);
const afterRestore = await repoFile('pages/links.json');
check('还原后链接内容与测试前一致', afterRestore.text.trim() === JSON.stringify(originalLinks, null, 2).trim(), afterRestore.text.slice(0, 160));

console.log('\n结果: ' + pass + ' 项通过, ' + fail + ' 项失败');
process.exit(fail ? 1 : 0);