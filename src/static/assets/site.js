// 主题切换、首页搜索、HTML 文章 iframe 高度自适应
const cfg = window.BLOG_CONFIG || {};
const base = cfg.basePath || '';
const root = document.documentElement;

function storageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 隐私模式下忽略 */
  }
}

// 主题：默认跟随系统，点击后在浅色与深色之间切换
const toggle = document.getElementById('theme-toggle');
const saved = storageGet('blog-theme');
if (saved === 'light' || saved === 'dark') root.dataset.theme = saved;
if (toggle) {
  toggle.addEventListener('click', () => {
    const current = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = current === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    storageSet('blog-theme', next);
  });
}

// 首页搜索：读取 posts.json 做客户端过滤
const input = document.getElementById('search');
const list = document.getElementById('post-list');
const info = document.getElementById('search-info');
const pager = document.getElementById('pagination');

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

if (input && list) {
  const original = list.innerHTML;
  let manifest = null;

  const renderItem = (p) => {
    const li = el('li', 'post-item');
    const meta = el('div', 'post-item-meta');
    meta.appendChild(el('time', null, p.date));
    if (p.format === 'html') meta.appendChild(el('span', 'badge', 'HTML'));
    li.appendChild(meta);
    const h2 = el('h2', 'post-item-title');
    const a = el('a', null, p.title);
    a.href = p.url;
    h2.appendChild(a);
    li.appendChild(h2);
    if (p.summary) li.appendChild(el('p', 'post-item-summary', p.summary));
    if (p.tags && p.tags.length) {
      const row = el('div', 'tag-row');
      for (const t of p.tags) row.appendChild(el('span', 'tag', '#' + t));
      li.appendChild(row);
    }
    return li;
  };

  input.addEventListener('input', async () => {
    const q = input.value.trim().toLowerCase();
    if (!q) {
      list.innerHTML = original;
      info.hidden = true;
      if (pager) pager.hidden = false;
      return;
    }
    if (!manifest) {
      try {
        const res = await fetch(base + '/posts.json', { cache: 'no-store' });
        manifest = await res.json();
      } catch {
        info.textContent = '搜索索引加载失败';
        info.hidden = false;
        return;
      }
    }
    const hits = manifest.posts.filter((p) =>
      (p.title + ' ' + p.summary + ' ' + p.tags.join(' ')).toLowerCase().includes(q)
    );
    list.replaceChildren(...hits.map(renderItem));
    info.textContent = '找到 ' + hits.length + ' 篇文章';
    info.hidden = false;
    if (pager) pager.hidden = true;
  });
}

// HTML 文章：iframe 内的脚本通过 postMessage 报告内容高度
const frame = document.getElementById('html-post');
if (frame) {
  window.addEventListener('message', (ev) => {
    const data = ev.data;
    if (!data || data.type !== 'blog-html-resize' || ev.source !== frame.contentWindow) return;
    const height = Math.min(Math.max(Number(data.h) || 0, 120), 20000);
    frame.style.height = height + 'px';
  });
}

// 文章目录：跟随滚动高亮当前章节
const tocNav = document.getElementById('toc');
if (tocNav) {
  const links = Array.from(tocNav.querySelectorAll('a[href^="#"]'));
  const items = links
    .map((a) => {
      const id = decodeURIComponent(a.getAttribute('href').slice(1));
      const heading = document.getElementById(id);
      return heading ? { a, heading, li: a.parentElement } : null;
    })
    .filter(Boolean);

  if (items.length) {
    let active = null;
    const setActive = (item) => {
      if (!item || active === item) return;
      if (active) active.li.classList.remove('active');
      active = item;
      item.li.classList.add('active');
    };

    // 滚动时取当前视口上缘附近的最后一个标题
    const onScroll = () => {
      const line = 120;
      let current = items[0];
      for (const item of items) {
        const top = item.heading.getBoundingClientRect().top;
        if (top - line <= 0) current = item;
        else break;
      }
      setActive(current);
    };

    let ticking = false;
    window.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        onScroll();
      });
    }, { passive: true });
    onScroll();
  }
}
