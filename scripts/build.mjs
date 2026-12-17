#!/usr/bin/env node
// 静态站点生成器：读取 posts/ 下的 Markdown / HTML 文章，输出 dist/
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import matter from 'gray-matter';
import { Marked } from 'marked';
import hljs from 'highlight.js';
import {
  escapeHtml,
  renderHome,
  renderPost,
  renderTagsIndex,
  renderTag,
  renderAdmin,
  renderProfile,
  render404,
  renderRss,
  renderSitemap,
  tagSlug
} from '../src/render.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const POSTS_DIR = path.join(ROOT, 'posts');
const PAGES_DIR = path.join(ROOT, 'pages');
const STATIC_DIR = path.join(ROOT, 'src', 'static');
const SLUG_RE = /^[a-z0-9][a-z0-9-_]*$/;

function createMarked(toc) {
  const seen = new Set();
  const slugify = (text) => {
    let base = String(text)
      .replace(/<[^>]+>/g, '')
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
    if (!base) base = 'section';
    let id = base;
    let n = 2;
    while (seen.has(id)) id = base + '-' + n++;
    seen.add(id);
    return id;
  };
  return new Marked({
    gfm: true,
    renderer: {
      heading(token) {
        const inner = this.parser.parseInline(token.tokens);
        const id = slugify(token.text);
        if (token.depth === 2 || token.depth === 3) {
          toc.push({ id, depth: token.depth, text: token.text });
        }
        return '<h' + token.depth + ' id="' + id + '">' + inner + '</h' + token.depth + '>\n';
      },
      code(token) {
        const lang = String(token.lang || '').trim().split(/\s+/)[0];
        const valid = lang && hljs.getLanguage(lang) ? lang : null;
        const html = valid
          ? hljs.highlight(token.text, { language: valid, ignoreIllegals: true }).value
          : escapeHtml(token.text);
        const cls = valid ? 'hljs language-' + valid : 'hljs';
        return '<pre class="code-block"><code class="' + cls + '">' + html + '</code></pre>\n';
      }
    }
  });
}

function readingMinutes(text) {
  const plain = String(text).replace(/```[\s\S]*?```/g, '').replace(/<[^>]+>/g, '');
  const cjk = (plain.match(/[\u4e00-\u9fff]/g) || []).length;
  const words = (plain.replace(/[\u4e00-\u9fff]/g, ' ').match(/[A-Za-z0-9_]+/g) || []).length;
  return Math.max(1, Math.round((cjk + words) / 400));
}

function summarize(content, max = 140) {
  const plain = String(content)
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[#>*_`~-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > max ? plain.slice(0, max) + '…' : plain;
}

function normalizeDate(value, fallback) {
  if (!value) return fallback;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? fallback : d;
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function dateLabel(d) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

// HTML 文章放进沙盒 iframe，这里补一段脚本让 iframe 把内容高度告诉父页面
function wrapHtmlPost(content, postId) {
  const resizeScript =
    '<script>(function(){var id=' + JSON.stringify(postId) +
    ';function send(){try{parent.postMessage({type:"blog-html-resize",id:id,h:Math.max(document.documentElement.scrollHeight,document.body?document.body.scrollHeight:0)},"*")}catch(e){}}' +
    'window.addEventListener("load",send);try{new ResizeObserver(send).observe(document.documentElement)}catch(e){}setTimeout(send,400)})();<\/script>';
  if (/<html[\s>]/i.test(content)) {
    if (/<\/body>/i.test(content)) return content.replace(/<\/body>/i, resizeScript + '</body>');
    return content + resizeScript;
  }
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>html{font-family:system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;line-height:1.75;color:#1f2328;margin:0;padding:20px}' +
    'body{max-width:720px;margin:0 auto}img{max-width:100%;height:auto}pre{overflow:auto;background:#f6f5f1;padding:12px;border-radius:8px}</style>' +
    '</head><body>' + content + resizeScript + '</body></html>';
}

async function loadPosts() {
  let entries = [];
  try {
    entries = await fs.readdir(POSTS_DIR, { withFileTypes: true });
  } catch {
    return [];
  }
  const posts = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!['.md', '.markdown', '.html', '.htm'].includes(ext)) continue;
    const file = entry.name;
    const slug = path.basename(file, path.extname(file));
    if (!SLUG_RE.test(slug)) {
      console.warn('[warn] 文件名只能包含小写字母、数字、连字符和下划线，已跳过: ' + file);
      continue;
    }
    const fullPath = path.join(POSTS_DIR, file);
    const raw = await fs.readFile(fullPath, 'utf8');
    const format = ext === '.html' || ext === '.htm' ? 'html' : 'md';
    let data = {};
    let content = raw;
    try {
      const parsed = matter(raw);
      data = parsed.data || {};
      content = parsed.content;
    } catch (err) {
      console.warn('[warn] frontmatter 解析失败，按无 frontmatter 处理: ' + file + ' (' + err.message + ')');
    }
    if (data.draft === true || data.draft === 'true') continue;

    const stat = await fs.stat(fullPath);
    const date = normalizeDate(data.date, stat.mtime);
    const tags = Array.isArray(data.tags)
      ? data.tags.map((t) => String(t).trim()).filter(Boolean)
      : typeof data.tags === 'string' && data.tags.trim()
        ? data.tags.split(',').map((t) => t.trim()).filter(Boolean)
        : [];
    const title = data.title ? String(data.title).trim() : slug;
    const summary = data.summary ? String(data.summary).trim() : summarize(content);
    const label = dateLabel(date);

    posts.push({
      slug,
      file,
      format,
      title,
      tags,
      summary,
      content,
      date: label,
      dateLabel: label,
      timestamp: date.getTime(),
      readingMinutes: readingMinutes(content),
      url: '/posts/' + slug + '/'
    });
  }
  posts.sort((a, b) => b.timestamp - a.timestamp || a.slug.localeCompare(b.slug));
  return posts;
}

async function loadProfile() {
  for (const [name, format] of [['profile.md', 'md'], ['profile.html', 'html']]) {
    const full = path.join(PAGES_DIR, name);
    let raw;
    try {
      raw = await fs.readFile(full, 'utf8');
    } catch {
      continue;
    }
    let data = {};
    let content = raw;
    try {
      const parsed = matter(raw);
      data = parsed.data || {};
      content = parsed.content;
    } catch (err) {
      console.warn('[warn] 个人主页 frontmatter 解析失败，按无 frontmatter 处理: ' + err.message);
    }
    const stat = await fs.stat(full);
    return {
      format,
      title: data.title ? String(data.title).trim() : '个人主页',
      summary: data.summary ? String(data.summary).trim() : '',
      content,
      updated: dateLabel(normalizeDate(data.updated || data.date, stat.mtime))
    };
  }
  return {
    format: 'md',
    title: '个人主页',
    summary: '',
    content: '还没有填写个人主页。可以在控制面板里写点什么。',
    updated: ''
  };
}

async function writeDist(relPath, content) {
  const target = path.join(DIST, relPath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}

async function copyDir(from, to) {
  await fs.mkdir(to, { recursive: true });
  const entries = await fs.readdir(from, { withFileTypes: true });
  for (const entry of entries) {
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) await copyDir(src, dest);
    else await fs.copyFile(src, dest);
  }
}

async function main() {
  const config = JSON.parse(await fs.readFile(path.join(ROOT, 'site.config.json'), 'utf8'));
  // 本地联调时可用环境变量临时覆盖后端地址
  if (process.env.BLOG_API_BASE) config.apiBase = process.env.BLOG_API_BASE;
  const base = config.basePath || '';
  const perPage = Math.max(1, Number(config.postsPerPage) || 10);

  await fs.rm(DIST, { recursive: true, force: true });
  await fs.mkdir(DIST, { recursive: true });

  const posts = await loadPosts();
  for (const post of posts) {
    if (post.format === 'md') {
      const toc = [];
      post.html = createMarked(toc).parse(post.content);
      post.toc = toc;
    } else {
      post.html = wrapHtmlPost(post.content, post.slug);
      post.toc = [];
    }
  }

  // 首页与分页
  const totalPages = Math.max(1, Math.ceil(posts.length / perPage));
  for (let pageNo = 1; pageNo <= totalPages; pageNo++) {
    const slice = posts.slice((pageNo - 1) * perPage, pageNo * perPage);
    const html = renderHome({ config, posts: slice, page: pageNo, totalPages, totalPosts: posts.length });
    await writeDist(pageNo === 1 ? 'index.html' : 'page/' + pageNo + '/index.html', html);
  }

  // 文章页
  for (let i = 0; i < posts.length; i++) {
    const post = posts[i];
    const prev = posts[i + 1] || null;
    const next = posts[i - 1] || null;
    await writeDist('posts/' + post.slug + '/index.html', renderPost({ config, post, prev, next }));
  }

  // 标签页
  const tagMap = new Map();
  for (const post of posts) {
    for (const tag of post.tags) {
      const key = tagSlug(tag);
      if (!tagMap.has(key)) tagMap.set(key, { name: tag, posts: [] });
      tagMap.get(key).posts.push(post);
    }
  }
  const tagList = [...tagMap.entries()].map(([slug, value]) => ({ slug, name: value.name, posts: value.posts }));
  tagList.sort((a, b) => b.posts.length - a.posts.length || a.name.localeCompare(b.name));
  await writeDist('tags/index.html', renderTagsIndex({ config, tags: tagList }));
  for (const tag of tagList) {
    await writeDist('tags/' + tag.slug + '/index.html', renderTag({ config, tag }));
  }

  // 个人主页
  const profile = await loadProfile();
  if (profile.format === 'md') {
    profile.html = createMarked([]).parse(profile.content);
  } else {
    profile.html = wrapHtmlPost(profile.content, 'profile');
  }
  await writeDist('profile/index.html', renderProfile({ config, profile }));

  // 控制面板、订阅、索引
  await writeDist('admin/index.html', renderAdmin({ config, profile }));
  await writeDist('rss.xml', renderRss({ config, posts }));
  await writeDist('sitemap.xml', renderSitemap({ config, posts, tagList }));
  await writeDist('404.html', render404({ config }));
  await writeDist('.nojekyll', '');

  // 文章清单：搜索与控制面板使用
  const manifest = {
    generatedAt: new Date().toISOString(),
    posts: posts.map((p) => ({
      slug: p.slug,
      title: p.title,
      date: p.date,
      format: p.format,
      tags: p.tags,
      summary: p.summary,
      url: base + p.url
    }))
  };
  await writeDist('posts.json', JSON.stringify(manifest, null, 2));

  // 静态资源与控制面板预览用的 marked
  await copyDir(STATIC_DIR, DIST);
  await fs.mkdir(path.join(DIST, 'assets', 'vendor'), { recursive: true });
  await fs.copyFile(
    path.join(ROOT, 'node_modules', 'marked', 'lib', 'marked.esm.js'),
    path.join(DIST, 'assets', 'vendor', 'marked.esm.js')
  );

  console.log('[build] 共 ' + posts.length + ' 篇文章，' + tagList.length + ' 个标签，输出到 dist/');
}

main().catch((err) => {
  console.error('[build] 失败:', err);
  process.exit(1);
});
