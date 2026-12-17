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

function page({ config, title, description, canonicalPath, body, scripts = [], bodyClass = '', sidebar = null, stickyHeader = false }) {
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
<link rel="stylesheet" href="${base}/assets/katex/katex.min.css">
</head>
<body class="${bodyClass}${stickyHeader ? ' has-sticky-header' : ''}${sidebar ? ' has-sidebar' : ''}">
<a class="skip-link" href="#main">跳到正文</a>
<button type="button" class="sidebar-toggle" id="sidebar-toggle" aria-label="打开侧边栏" aria-expanded="false">☰</button>
<header class="site-header">
  <div class="header-inner">
    <a class="brand" href="${base}/">${escapeHtml(config.siteName)}</a>
    <nav class="nav">
      <a href="${base}/">文章</a>
      <a href="${base}/tags/">标签</a>
      <a href="${base}/archive/">归档</a>
      <a href="${base}/profile/">个人主页</a>
      <a href="${base}/rss.xml">RSS</a>
      <button class="theme-toggle" id="theme-toggle" type="button" aria-label="切换深浅色主题" title="切换深浅色主题">◐</button>
    </nav>
    ${stickyHeader ? '<a class="header-home" href="' + base + '/" title="返回主页">← 返回主页</a>' : ''}
  </div>
</header>
<div class="layout${sidebar ? ' has-sidebar' : ''}">
${sidebar ? renderSidebar(sidebar, config) : ''}
<div class="content">
<main id="main">
${body}
</main>
</div>
</div>
<div class="sidebar-backdrop" id="sidebar-backdrop" hidden></div>
<footer class="site-footer">
  <p>© ${year} ${escapeHtml(config.author || '')}${footerNote}</p>
  <p class="footer-links"><a href="${base}/rss.xml">RSS</a><span aria-hidden="true">·</span><a href="${base}/admin/">控制面板</a></p>
</footer>
<script>window.BLOG_CONFIG = ${safeJson(clientConfig)};</script>
<script type="module" src="${base}/assets/background.js"></script>
${sidebar ? '<script type="module" src="' + base + '/assets/quotes.js"></script>\n<script type="module" src="' + base + '/assets/sidebar.js"></script>' : ''}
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

// ---------- 侧边栏 ----------

function sidebarSection(title, inner, extraClass) {
  return '<section class="sb-section' + (extraClass ? ' ' + extraClass : '') + '">' +
    '<h2 class="sb-title">' + escapeHtml(title) + '</h2>' +
    inner +
  '</section>';
}

export function renderSidebar(sidebar, config) {
  const base = config.basePath || '';
  const s = sidebar || {};
  const meta = s.meta || {};

  // 头像 + 名字
  const avatar = s.avatar
    ? '<img class="sb-avatar" src="' + base + escapeHtml(s.avatar) + '" alt="' + escapeHtml(s.displayName || config.author || '') + '" width="72" height="72">'
    : '<div class="sb-avatar sb-avatar-fallback" aria-hidden="true"></div>';
  const identity = '<div class="sb-identity">' +
    '<a class="sb-avatar-link" href="' + base + escapeHtml(s.avatarLink || '/profile/') + '" title="前往个人主页">' + avatar + '</a>' +
    '<a class="sb-name" href="' + base + escapeHtml(s.avatarLink || '/profile/') + '">' + escapeHtml(s.displayName || config.author || '') + '</a>' +
    (s.bio ? '<p class="sb-bio">' + escapeHtml(s.bio) + '</p>' : '') +
  '</div>';

  // 公告
  const announcement = s.announcementHtml
    ? '<div class="sb-announcement"><p class="sb-announcement-label">公告</p><div class="sb-announcement-body prose">' + s.announcementHtml + '</div></div>'
    : '';

  // 最新文章
  const recent = (s.recentPosts || []).slice(0, 5).map((p) =>
    '<li class="sb-post"><a href="' + base + p.url + '">' + escapeHtml(p.title) + '</a>' +
    '<time datetime="' + escapeHtml(p.date) + '">' + escapeHtml(p.date) + '</time></li>'
  ).join('');
  const recentBlock = recent
    ? '<ul class="sb-post-list">' + recent + '</ul>'
    : '<p class="sb-empty">还没有文章</p>';

  // 每日一言
  const quote = '<div class="sb-quote" id="sb-quote" data-quote-target><p class="sb-quote-text">正在挑选今日一言…</p></div>';

  // 标签
  const tags = (s.tags || []).slice(0, 24).map((t) =>
    '<a class="sb-tag" href="' + base + '/tags/' + encodeURIComponent(t.slug) + '/">' + escapeHtml(t.name) +
    '<span class="sb-tag-count">' + t.count + '</span></a>'
  ).join('');
  const tagsBlock = tags
    ? '<div class="sb-tags">' + tags + '</div>'
    : '<p class="sb-empty">还没有标签</p>';

  // 归档时间线
  const archives = (s.archives || []).map((a) =>
    '<div class="sb-archive"><a class="sb-archive-link" href="' + base + '/archive/#' + escapeHtml(a.slug) + '">' +
    escapeHtml(a.label) + '</a><span class="sb-archive-count">' + a.count + '</span></div>'
  ).join('');
  const archiveBlock = archives
    ? '<div class="sb-archives">' + archives + '</div>'
    : '<p class="sb-empty">还没有归档</p>';

  // 站点统计
  const stats = s.stats
    ? '<ul class="sb-stats">' +
        '<li><span class="sb-stat-value">' + s.stats.posts + '</span><span class="sb-stat-label">文章</span></li>' +
        '<li><span class="sb-stat-value">' + s.stats.tags + '</span><span class="sb-stat-label">标签</span></li>' +
        '<li><span class="sb-stat-value">' + s.stats.words + '</span><span class="sb-stat-label">字数</span></li>' +
      '</ul>'
    : '';

  // Follow Me（社交/订阅）与友链
  const linkItem = (l) =>
    '<a class="sb-link" href="' + escapeHtml(l.url) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(l.label) + '</a>';
  const allLinks = s.links || [];
  const followLinks = allLinks.filter((l) => l.group !== 'friends').map(linkItem).join('');
  const friendLinks = allLinks.filter((l) => l.group === 'friends').map(linkItem).join('');
  const followBlock = followLinks ? '<div class="sb-links">' + followLinks + '</div>' : '';
  const friendsBlock = friendLinks ? '<div class="sb-links">' + friendLinks + '</div>' : '<p class="sb-empty">还没有友链</p>';

  return '<aside class="sidebar" id="sidebar" aria-label="侧边栏">' +
    '<div class="sb-scroll">' +
      identity +
      (announcement ? sidebarSection('公告', announcement, 'sb-section-announcement') : '') +
      sidebarSection('最新文章', recentBlock) +
      sidebarSection('每日一言', quote, 'sb-section-quote') +
      sidebarSection('标签', tagsBlock) +
      sidebarSection('归档', archiveBlock) +
      (stats ? sidebarSection('统计', stats) : '') +
      (followBlock ? sidebarSection('Follow Me', followBlock) : '') +
      sidebarSection('友链', friendsBlock) +
    '</div>' +
  '</aside>';
}

export function renderHome({ config, posts, page: pageNo, totalPages, totalPosts, sidebar }) {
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
    body,
    sidebar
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

export function renderPost({ config, post, prev, next, sidebar }) {
  const base = config.basePath || '';
  const toc = post.toc && post.toc.length >= 3
    ? '<aside class="toc-float"><nav class="toc" id="toc" aria-label="目录"><h2>目录</h2><ul>' +
        post.toc.map((i) => '<li class="toc-l' + i.depth + '"><a href="#' + escapeHtml(i.id) + '">' + escapeHtml(i.text) + '</a></li>').join('') +
      '</ul></nav></aside>'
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
    scripts: ['/assets/comments.js'],
    sidebar,
    stickyHeader: true
  });
}

export function renderTagsIndex({ config, tags, sidebar }) {
  const base = config.basePath || '';
  const cloud = tags.length
    ? '<ul class="tag-cloud">' + tags.map((t) =>
        '<li><a class="tag big" href="' + base + '/tags/' + encodeURIComponent(t.slug) + '/">#' + escapeHtml(t.name) +
        '<span class="tag-count">' + t.posts.length + '</span></a></li>').join('') + '</ul>'
    : '<p class="empty">文章还没有打标签。</p>';
  const body = '<section class="hero"><h1>标签</h1><p>共 ' + tags.length + ' 个标签</p></section>' + cloud;
  return page({ config, title: '标签', canonicalPath: '/tags/', body, sidebar });
}

export function renderTag({ config, tag, sidebar }) {
  const base = config.basePath || '';
  const body = '<section class="hero">' +
    '<h1>#' + escapeHtml(tag.name) + '</h1>' +
    '<p>共 ' + tag.posts.length + ' 篇文章 · <a href="' + base + '/tags/">查看全部标签</a></p>' +
    '</section>' +
    '<ul class="post-list">' + tag.posts.map((p) => postItem(p, base)).join('\n') + '</ul>';
  return page({ config, title: '#' + tag.name, canonicalPath: '/tags/' + tag.slug + '/', body, sidebar });
}

export function renderArchive({ config, groups, sidebar }) {
  const base = config.basePath || '';
  const list = groups || [];
  const total = list.reduce((sum, g) => sum + g.posts.length, 0);

  const nav = list.length
    ? '<nav class="archive-nav" aria-label="按年月跳转">' + list.map((g) =>
        '<a href="#' + escapeHtml(g.slug) + '">' + escapeHtml(g.label) + ' <span class="archive-nav-count">' + g.posts.length + '</span></a>'
      ).join('') + '</nav>'
    : '';

  const sections = list.length
    ? list.map((g) =>
        '<section class="archive-group" id="' + escapeHtml(g.slug) + '">' +
          '<h2 class="archive-month"><span class="archive-month-label">' + escapeHtml(g.label) + '</span>' +
          '<span class="archive-month-count">' + g.posts.length + ' 篇</span></h2>' +
          '<ul class="post-list archive-list">' + g.posts.map((p) => postItem(p, base)).join('\n') + '</ul>' +
        '</section>'
      ).join('\n')
    : '<p class="empty">还没有文章。</p>';

  const body = '<section class="hero"><h1>归档</h1><p>共 ' + total + ' 篇文章' + (list.length ? ' · ' + list.length + ' 个月份' : '') + '</p></section>' +
    nav + sections;

  return page({ config, title: '归档', canonicalPath: '/archive/', body, sidebar });
}

export function renderProfile({ config, profile, sidebar }) {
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
    body,
    sidebar
  });
}

export function renderAdmin({ config, profile, announcement, links }) {
  const base = config.basePath || '';
  const profileData = profile || { format: 'md', title: '个人主页', content: '' };
  const annContent = announcement || '';
  const linkList = Array.isArray(links) ? links : [];
  const body = `<script>window.BLOG_PROFILE = ${safeJson({ format: profileData.format, title: profileData.title, content: profileData.content })};
window.BLOG_ANNOUNCEMENT = ${safeJson(annContent)};
window.BLOG_LINKS = ${safeJson(linkList)};</script>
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
    <h2><span class="step">4</span>公告</h2>
    <p class="hint">公告会显示在侧边栏顶部，支持 Markdown。保存同样需要私钥签名。</p>
    <form id="announcement-form" autocomplete="off">
      <div class="field">
        <textarea id="announcement-content" rows="6" spellcheck="false" placeholder="写一条公告…"></textarea>
      </div>
      <div class="form-foot">
        <span class="counter" id="announcement-counter"></span>
        <button type="submit" class="btn" id="announcement-submit">签名并保存</button>
      </div>
      <div class="notice" id="announcement-status" hidden></div>
    </form>
  </div>

  <div class="card">
    <h2><span class="step">5</span>侧边栏链接</h2>
    <p class="hint">每行一条，格式：<code>名称 网址</code>（用空格分隔）。地址需以 http://、https:// 或 / 开头。</p>
    <form id="links-form" autocomplete="off">
      <div class="field">
        <label for="follow-links-content">Follow Me（社交与订阅）</label>
        <textarea id="follow-links-content" rows="6" spellcheck="false" placeholder="GitHub https://github.com/wangif424&#10;RSS /rss.xml"></textarea>
        <span class="counter" id="follow-links-counter"></span>
      </div>
      <div class="field">
        <label for="friends-links-content">友链（友情链接）</label>
        <textarea id="friends-links-content" rows="6" spellcheck="false" placeholder="某某的博客 https://example.com&#10;某某的项目 https://example.com/project"></textarea>
        <span class="counter" id="friends-links-counter"></span>
      </div>
      <div class="form-foot">
        <span class="counter" id="links-counter"></span>
        <button type="submit" class="btn" id="links-submit">签名并保存</button>
      </div>
      <div class="notice" id="links-status" hidden></div>
    </form>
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

export function render404({ config, sidebar }) {
  const base = config.basePath || '';
  const body = '<section class="hero"><h1>404</h1><p>页面不存在。<a href="' + base + '/">回到首页</a></p></section>';
  return page({ config, title: '404', canonicalPath: '/404.html', body, sidebar });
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
    { path: '/archive/', priority: '0.5' },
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
