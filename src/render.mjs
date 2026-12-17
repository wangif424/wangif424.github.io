// 页面模板：纯字符串拼接，无模板引擎依赖

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

export function tagSlug(tag) {
  return String(tag)
    .trim()
    .toLowerCase()
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'tag';
}

const FAVICON = '/assets/favicon.png';

function safeJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function absoluteUrl(config, path) {
  try {
    return new URL((config.basePath || '') + path, config.siteUrl).toString();
  } catch {
    return path;
  }
}

function page({ config, title, description, canonicalPath, body, scripts = [], bodyClass = '' }) {
  const base = config.basePath || '';
  const fullTitle = title ? title + ' · ' + config.siteName : config.siteName;
  const desc = description || config.siteDescription || '';
  const canonical = config.siteUrl && config.siteUrl.startsWith('http') ? absoluteUrl(config, canonicalPath) : '';
  const clientConfig = {
    siteName: config.siteName,
    basePath: base,
    apiBase: config.apiBase || '',
    comment: config.comment || {}
  };
  const year = new Date().getFullYear();
  const canonicalTag = canonical ? '<link rel="canonical" href="' + escapeHtml(canonical) + '">' : '';
  const ogUrlTag = canonical ? '<meta property="og:url" content="' + escapeHtml(canonical) + '">' : '';
  const scriptTags = scripts.map((s) => '<script type="module" src="' + base + s + '"></script>').join('\n');
  const footerNote = config.footerNote ? ' · ' + escapeHtml(config.footerNote) : '';

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(fullTitle)}</title>
<meta name="description" content="${escapeHtml(desc)}">
${canonicalTag}
<meta property="og:type" content="website">
<meta property="og:title" content="${escapeHtml(fullTitle)}">
<meta property="og:description" content="${escapeHtml(desc)}">
${ogUrlTag}
<link rel="alternate" type="application/rss+xml" title="${escapeHtml(config.siteName)}" href="${base}/rss.xml">
<link rel="icon" type="image/png" sizes="64x64" href="${base}/assets/favicon.png">
<link rel="icon" type="image/jpeg" sizes="32x32" href="${base}/assets/favicon-32.jpg">
<link rel="apple-touch-icon" href="${base}/assets/apple-touch-icon.png">
<link rel="stylesheet" href="${base}/assets/style.css">
</head>
<body class="${bodyClass}">
<a class="skip-link" href="#main">跳到正文</a>
<header class="site-header">
  <a class="brand" href="${base}/">${escapeHtml(config.siteName)}</a>
  <nav class="nav">
    <a href="${base}/">文章</a>
    <a href="${base}/tags/">标签</a>
    <a href="${base}/profile/">个人主页</a>
    <a href="${base}/rss.xml">RSS</a>
    <button class="theme-toggle" id="theme-toggle" type="button" aria-label="切换深浅色主题" title="切换深浅色主题">◐</button>
  </nav>
</header>
<main id="main">
${body}
</main>
<footer class="site-footer">
  <p>© ${year} ${escapeHtml(config.author || '')}${footerNote}</p>
  <p class="footer-links"><a href="${base}/rss.xml">RSS</a><span aria-hidden="true">·</span><a href="${base}/admin/">控制面板</a></p>
</footer>
<script>window.BLOG_CONFIG = ${safeJson(clientConfig)};</script>
<script type="module" src="${base}/assets/background.js"></script>
<script type="module" src="${base}/assets/site.js"></script>
${scriptTags}
</body>
</html>`;
}

function tagLinks(post, base) {
  if (!post.tags.length) return '';
  const items = post.tags
    .map((t) => '<a class="tag" href="' + base + '/tags/' + encodeURIComponent(tagSlug(t)) + '/">#' + escapeHtml(t) + '</a>')
    .join('');
  return '<div class="tag-row">' + items + '</div>';
}

function postItem(post, base) {
  const badge = post.format === 'html' ? '<span class="badge">HTML</span>' : '';
  const summary = post.summary ? '<p class="post-item-summary">' + escapeHtml(post.summary) + '</p>' : '';
  return '<li class="post-item">' +
    '<div class="post-item-meta"><time datetime="' + escapeHtml(post.date) + '">' + escapeHtml(post.dateLabel) + '</time>' + badge + '</div>' +
    '<h2 class="post-item-title"><a href="' + base + post.url + '">' + escapeHtml(post.title) + '</a></h2>' +
    summary + tagLinks(post, base) +
    '</li>';
}

function pagination(base, pageNo, totalPages) {
  const link = (n) => (n === 1 ? base + '/' : base + '/page/' + n + '/');
  let html = '';
  if (pageNo > 1) html += '<a class="page-prev" href="' + link(pageNo - 1) + '">← 上一页</a>';
  html += '<span class="page-info">第 ' + pageNo + ' / ' + totalPages + ' 页</span>';
  if (pageNo < totalPages) html += '<a class="page-next" href="' + link(pageNo + 1) + '">下一页 →</a>';
  return html;
}

export function renderHome({ config, posts, page: pageNo, totalPages, totalPosts }) {
  const base = config.basePath || '';
  const list = posts.length
    ? '<ul class="post-list" id="post-list">\n' + posts.map((p) => postItem(p, base)).join('\n') + '\n</ul>'
    : '<p class="empty">还没有文章。到 <a href="' + base + '/admin/">控制面板</a> 发布第一篇吧。</p>';
  const search = totalPosts > 0
    ? '<div class="search"><input type="search" id="search" placeholder="搜索标题、摘要或标签…" aria-label="搜索文章" autocomplete="off"></div>' +
      '<p class="search-info" id="search-info" hidden></p>'
    : '';
  const pager = totalPages > 1 ? pagination(base, pageNo, totalPages) : '';

  const body = '<section class="hero">' +
    '<h1>' + escapeHtml(config.siteName) + '</h1>' +
    '<p>' + escapeHtml(config.siteDescription || '') + '</p>' +
    '</section>' +
    search + list +
    '<nav class="pagination" id="pagination">' + pager + '</nav>';

  return page({
    config,
    title: pageNo > 1 ? '第 ' + pageNo + ' 页' : '',
    canonicalPath: pageNo > 1 ? '/page/' + pageNo + '/' : '/',
    body
  });
}

function commentsSection(post, config) {
  const nameMax = (config.comment && config.comment.nameMaxLength) || 20;
  const max = (config.comment && config.comment.maxLength) || 500;
  return '<section class="comments" id="comments" data-post="' + escapeHtml(post.slug) + '" data-name-max="' + nameMax + '" data-max="' + max + '">' +
    '<h2>评论 <span class="comment-count" id="comment-count"></span></h2>' +
    '<div class="notice" id="comment-status" hidden></div>' +
    '<form class="comment-form" id="comment-form" autocomplete="off">' +
      '<div class="field">' +
        '<label for="comment-author">昵称</label>' +
        '<div class="name-row">' +
          '<input type="text" id="comment-author" name="author" maxlength="' + nameMax + '" required>' +
          '<button type="button" class="btn ghost" id="comment-reroll">换一个</button>' +
        '</div>' +
      '</div>' +
      '<div class="field">' +
        '<label for="comment-content">评论内容</label>' +
        '<textarea id="comment-content" name="content" rows="4" maxlength="' + max + '" required placeholder="说点什么…"></textarea>' +
      '</div>' +
      '<input type="text" class="hp" id="comment-hp" name="website" tabindex="-1" aria-hidden="true">' +
      '<div class="form-foot">' +
        '<span class="counter" id="comment-counter">0/' + max + '</span>' +
        '<button type="submit" class="btn" id="comment-submit">发表评论</button>' +
      '</div>' +
    '</form>' +
    '<ul class="comment-list" id="comment-list"></ul>' +
  '</section>';
}

function postNavLink(p, label, base) {
  if (!p) return '<span></span>';
  return '<a class="post-nav-link" href="' + base + p.url + '">' +
    '<span class="post-nav-label">' + label + '</span>' +
    '<span class="post-nav-title">' + escapeHtml(p.title) + '</span>' +
    '</a>';
}

export function renderPost({ config, post, prev, next }) {
  const base = config.basePath || '';
  const toc = post.toc && post.toc.length >= 3
    ? '<nav class="toc" aria-label="目录"><h2>目录</h2><ul>' +
        post.toc.map((i) => '<li class="toc-l' + i.depth + '"><a href="#' + escapeHtml(i.id) + '">' + escapeHtml(i.text) + '</a></li>').join('') +
      '</ul></nav>'
    : '';

  const content = post.format === 'html'
    ? '<iframe class="html-post" id="html-post" title="' + escapeHtml(post.title) + '" sandbox="allow-scripts allow-forms allow-popups" srcdoc="' + escapeHtml(post.html) + '"></iframe>' +
      '<p class="html-post-note">这是一篇 HTML 文章，在隔离的沙盒 iframe 中渲染，其中的脚本无法访问博客本身的数据。</p>'
    : '<div class="prose">' + post.html + '</div>';

  const body = '<div class="post-layout">' +
    '<article class="post">' +
      '<header class="post-header">' +
        '<h1>' + escapeHtml(post.title) + '</h1>' +
        '<div class="post-meta">' +
          '<time datetime="' + escapeHtml(post.date) + '">' + escapeHtml(post.dateLabel) + '</time>' +
          '<span aria-hidden="true">·</span>' +
          '<span>阅读约 ' + post.readingMinutes + ' 分钟</span>' +
          '<span aria-hidden="true">·</span>' +
          '<span class="badge">' + (post.format === 'html' ? 'HTML' : 'Markdown') + '</span>' +
        '</div>' +
        tagLinks(post, base) +
      '</header>' +
      content +
      '<footer class="post-footer">' +
        '<nav class="post-nav">' + postNavLink(prev, '← 上一篇', base) + postNavLink(next, '下一篇 →', base) + '</nav>' +
      '</footer>' +
    '</article>' +
    toc +
  '</div>' +
  commentsSection(post, config);

  return page({
    config,
    title: post.title,
    description: post.summary,
    canonicalPath: post.url,
    body,
    scripts: ['/assets/comments.js']
  });
}

export function renderTagsIndex({ config, tags }) {
  const base = config.basePath || '';
  const cloud = tags.length
    ? '<ul class="tag-cloud">' + tags.map((t) =>
        '<li><a class="tag big" href="' + base + '/tags/' + encodeURIComponent(t.slug) + '/">#' + escapeHtml(t.name) +
        '<span class="tag-count">' + t.posts.length + '</span></a></li>').join('') + '</ul>'
    : '<p class="empty">文章还没有打标签。</p>';
  const body = '<section class="hero"><h1>标签</h1><p>共 ' + tags.length + ' 个标签</p></section>' + cloud;
  return page({ config, title: '标签', canonicalPath: '/tags/', body });
}

export function renderTag({ config, tag }) {
  const base = config.basePath || '';
  const body = '<section class="hero">' +
    '<h1>#' + escapeHtml(tag.name) + '</h1>' +
    '<p>共 ' + tag.posts.length + ' 篇文章 · <a href="' + base + '/tags/">查看全部标签</a></p>' +
    '</section>' +
    '<ul class="post-list">' + tag.posts.map((p) => postItem(p, base)).join('\n') + '</ul>';
  return page({ config, title: '#' + tag.name, canonicalPath: '/tags/' + tag.slug + '/', body });
}

export function renderProfile({ config, profile }) {
  const content = profile.format === 'html'
    ? '<iframe class="html-post" id="html-post" title="' + escapeHtml(profile.title) + '" sandbox="allow-scripts allow-forms allow-popups" srcdoc="' + escapeHtml(profile.html) + '"></iframe>' +
      '<p class="html-post-note">个人主页的 HTML 内容在隔离的沙盒 iframe 中渲染，其中的脚本无法访问博客本身的数据。</p>'
    : '<div class="prose">' + profile.html + '</div>';

  const updated = profile.updated
    ? '<span aria-hidden="true">·</span><time datetime="' + escapeHtml(profile.updated) + '">更新于 ' + escapeHtml(profile.updated) + '</time>'
    : '';

  const body = '<div class="post-layout">' +
    '<article class="post">' +
      '<header class="post-header">' +
        '<h1>' + escapeHtml(profile.title) + '</h1>' +
        '<div class="post-meta"><span>' + escapeHtml(config.author || '') + '</span>' + updated + '</div>' +
      '</header>' +
      content +
    '</article>' +
  '</div>';

  return page({
    config,
    title: profile.title,
    description: profile.summary || config.siteDescription,
    canonicalPath: '/profile/',
    body
  });
}

export function renderAdmin({ config, profile }) {
  const base = config.basePath || '';
  const profileData = profile || { format: 'md', title: '个人主页', content: '' };
  const body = `<script>window.BLOG_PROFILE = ${safeJson({ format: profileData.format, title: profileData.title, content: profileData.content })};</script>
<section class="admin">
  <h1>控制面板</h1>
  <p class="admin-hint">发布文章、删除文章和管理评论都需要 RSA 私钥签名验证。私钥只在你的浏览器内存中使用，不会上传到任何服务器。</p>

  <div class="card">
    <h2><span class="step">1</span>载入私钥</h2>
    <div class="tabs" data-tabs="key">
      <button type="button" class="tab active" data-tab="file">本地文件</button>
      <button type="button" class="tab" data-tab="text">粘贴文本</button>
    </div>
    <div class="tab-panel active" data-panel="file">
      <input type="file" id="key-file" accept=".pem,.key,.txt,text/plain">
      <p class="hint">选择以 <code>-----BEGIN PRIVATE KEY-----</code> 开头的 PEM 私钥文件。</p>
    </div>
    <div class="tab-panel" data-panel="text">
      <textarea id="key-text" rows="6" spellcheck="false" placeholder="-----BEGIN PRIVATE KEY-----&#10;...&#10;-----END PRIVATE KEY-----"></textarea>
      <button type="button" class="btn" id="key-load-text">载入私钥</button>
    </div>
    <div class="notice" id="key-status" hidden></div>
    <details class="pubkey-box" id="pubkey-box" hidden>
      <summary>对应的公钥（部署后端时配置）</summary>
      <pre id="pubkey-text"></pre>
      <button type="button" class="btn ghost" id="pubkey-copy">复制公钥</button>
    </details>
  </div>

  <div class="card">
    <h2><span class="step">2</span>发布文章</h2>
    <form id="post-form" autocomplete="off">
      <div class="grid-2">
        <div class="field">
          <label for="post-title">标题 *</label>
          <input type="text" id="post-title" required maxlength="120">
        </div>
        <div class="field">
          <label for="post-slug">链接标识 * <span class="hint-inline">小写字母、数字、连字符</span></label>
          <input type="text" id="post-slug" required pattern="[a-z0-9][a-z0-9-_]*" maxlength="60">
        </div>
      </div>
      <div class="grid-3">
        <div class="field">
          <label for="post-date">日期</label>
          <input type="date" id="post-date">
        </div>
        <div class="field">
          <label for="post-format">格式</label>
          <select id="post-format">
            <option value="md">Markdown</option>
            <option value="html">HTML</option>
          </select>
        </div>
        <div class="field">
          <label for="post-tags">标签 <span class="hint-inline">逗号分隔</span></label>
          <input type="text" id="post-tags" placeholder="技术, 随笔">
        </div>
      </div>
      <div class="field">
        <label for="post-summary">摘要 <span class="hint-inline">可留空，自动截取</span></label>
        <input type="text" id="post-summary" maxlength="200">
      </div>

      <div class="field">
        <label>内容来源</label>
        <div class="tabs" data-tabs="content">
          <button type="button" class="tab active" data-tab="file">本地文件</button>
          <button type="button" class="tab" data-tab="text">文本框输入</button>
        </div>
        <div class="tab-panel active" data-panel="file">
          <label class="dropzone" id="dropzone">
            <input type="file" id="content-file" accept=".md,.markdown,.html,.htm,.txt,text/markdown,text/html,text/plain">
            <span id="dropzone-text">点击选择或拖入 .md / .html / .txt 文件</span>
          </label>
        </div>
        <div class="tab-panel" data-panel="text">
          <textarea id="post-content" rows="16" spellcheck="false" placeholder="# 标题&#10;&#10;在这里输入 Markdown 或 HTML 内容…"></textarea>
        </div>
      </div>

      <div class="form-foot">
        <span class="counter" id="post-counter"></span>
        <div class="btn-group">
          <button type="button" class="btn ghost" id="post-preview-btn">预览</button>
          <button type="submit" class="btn" id="post-submit">签名并发布</button>
        </div>
      </div>
      <div class="notice" id="post-status" hidden></div>
    </form>
    <div class="preview" id="post-preview" hidden></div>
  </div>

  <div class="card">
    <h2><span class="step">3</span>个人主页</h2>
    <p class="hint">这里的内容会显示在 <a href="${base}/profile/">/profile/</a> 页面，保存同样需要私钥签名。</p>
    <form id="profile-form" autocomplete="off">
      <div class="grid-2">
        <div class="field">
          <label for="profile-title">页面标题</label>
          <input type="text" id="profile-title" maxlength="120" value="个人主页">
        </div>
        <div class="field">
          <label for="profile-format">格式</label>
          <select id="profile-format">
            <option value="md">Markdown</option>
            <option value="html">HTML</option>
          </select>
        </div>
      </div>
      <div class="field">
        <label>内容来源</label>
        <div class="tabs" data-tabs="profile-content">
          <button type="button" class="tab active" data-tab="text">文本框输入</button>
          <button type="button" class="tab" data-tab="file">本地文件</button>
        </div>
        <div class="tab-panel active" data-panel="text">
          <textarea id="profile-content" rows="14" spellcheck="false" placeholder="介绍一下自己…"></textarea>
        </div>
        <div class="tab-panel" data-panel="file">
          <label class="dropzone" id="profile-dropzone">
            <input type="file" id="profile-file" accept=".md,.markdown,.html,.htm,.txt,text/markdown,text/html,text/plain">
            <span id="profile-dropzone-text">点击选择或拖入 .md / .html / .txt 文件</span>
          </label>
        </div>
      </div>
      <div class="form-foot">
        <span class="counter" id="profile-counter"></span>
        <div class="btn-group">
          <button type="button" class="btn ghost" id="profile-preview-btn">预览</button>
          <button type="submit" class="btn" id="profile-submit">签名并保存</button>
        </div>
      </div>
      <div class="notice" id="profile-status" hidden></div>
    </form>
    <div class="preview" id="profile-preview" hidden></div>
  </div>

  <div class="card">
    <h2>文章管理</h2>
    <div class="admin-list" id="post-admin-list"><p class="hint">加载中…</p></div>
  </div>

  <div class="card">
    <h2>评论管理</h2>
    <p class="hint">评论存储在后端服务器，管理操作同样需要私钥签名。</p>
    <button type="button" class="btn ghost" id="load-comments">加载最新评论</button>
    <div class="admin-list" id="comment-admin-list"></div>
  </div>
</section>`;

  return page({ config, title: '控制面板', canonicalPath: '/admin/', body, scripts: ['/assets/admin.js'], bodyClass: 'admin-page' });
}

export function render404({ config }) {
  const base = config.basePath || '';
  const body = '<section class="hero"><h1>404</h1><p>页面不存在。<a href="' + base + '/">回到首页</a></p></section>';
  return page({ config, title: '404', canonicalPath: '/404.html', body });
}

export function renderRss({ config, posts }) {
  const items = posts.slice(0, 30).map((p) =>
    '    <item>\n' +
    '      <title>' + escapeHtml(p.title) + '</title>\n' +
    '      <link>' + escapeHtml(absoluteUrl(config, p.url)) + '</link>\n' +
    '      <guid isPermaLink="true">' + escapeHtml(absoluteUrl(config, p.url)) + '</guid>\n' +
    '      <pubDate>' + new Date(p.timestamp).toUTCString() + '</pubDate>\n' +
    '      <description>' + escapeHtml(p.summary) + '</description>\n' +
    '    </item>'
  ).join('\n');

  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<rss version="2.0">\n' +
    '  <channel>\n' +
    '    <title>' + escapeHtml(config.siteName) + '</title>\n' +
    '    <link>' + escapeHtml(absoluteUrl(config, '/')) + '</link>\n' +
    '    <description>' + escapeHtml(config.siteDescription || '') + '</description>\n' +
    '    <language>zh-CN</language>\n' +
    items + '\n' +
    '  </channel>\n' +
    '</rss>\n';
}

export function renderSitemap({ config, posts, tagList }) {
  const urls = [
    { path: '/', priority: '1.0' },
    { path: '/tags/', priority: '0.5' },
    { path: '/profile/', priority: '0.7' }
  ]
    .concat(posts.map((p) => ({ path: p.url, priority: '0.8', lastmod: p.date })))
    .concat(tagList.map((t) => ({ path: '/tags/' + t.slug + '/', priority: '0.4' })));

  const body = urls.map((u) =>
    '  <url>\n' +
    '    <loc>' + escapeHtml(absoluteUrl(config, u.path)) + '</loc>\n' +
    (u.lastmod ? '    <lastmod>' + u.lastmod + '</lastmod>\n' : '') +
    '    <priority>' + u.priority + '</priority>\n' +
    '  </url>'
  ).join('\n');

  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    body + '\n' +
    '</urlset>\n';
}
