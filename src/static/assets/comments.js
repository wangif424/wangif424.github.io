// 免登录评论：临时昵称 + 后端限流
const cfg = window.BLOG_CONFIG || {};
const api = (cfg.apiBase || '').replace(/\/$/, '');
const section = document.getElementById('comments');

if (section) {
  const post = section.dataset.post;
  const max = Number(section.dataset.max) || 500;
  const nameMax = Number(section.dataset.nameMax) || 20;
  const form = document.getElementById('comment-form');
  const authorInput = document.getElementById('comment-author');
  const contentInput = document.getElementById('comment-content');
  const honeypot = document.getElementById('comment-hp');
  const list = document.getElementById('comment-list');
  const status = document.getElementById('comment-status');
  const counter = document.getElementById('comment-counter');
  const countLabel = document.getElementById('comment-count');
  const submit = document.getElementById('comment-submit');
  const reroll = document.getElementById('comment-reroll');

  const ADJ = ['青松', '晨雾', '晚风', '星河', '山雀', '海盐', '木棉', '雪松', '萤火', '云朵', '松果', '溪流', '琥珀', '薄荷', '竹影', '飞鸟'];
  const NOUN = ['访客', '旅人', '读者', '过客', '行者', '看客', '朋友', '同学', '邻居', '路人'];

  function randomName() {
    const a = ADJ[Math.floor(Math.random() * ADJ.length)];
    const n = NOUN[Math.floor(Math.random() * NOUN.length)];
    const num = Math.floor(1000 + Math.random() * 9000);
    return (a + n + num).slice(0, nameMax);
  }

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
      /* 忽略 */
    }
  }

  function show(message, kind) {
    status.textContent = message || '';
    status.dataset.kind = kind || 'info';
    status.hidden = !message;
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function formatTime(ts) {
    const d = new Date(Number(ts));
    if (Number.isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function renderComment(c) {
    const li = el('li', 'comment-item');
    const head = el('div', 'comment-head');
    head.appendChild(el('span', 'comment-author', c.author));
    head.appendChild(el('time', null, formatTime(c.createdAt)));
    li.appendChild(head);
    li.appendChild(el('p', 'comment-body', c.content));
    return li;
  }

  function renderAll(comments) {
    list.replaceChildren(...comments.map(renderComment));
    countLabel.textContent = comments.length ? '（' + comments.length + '）' : '';
    if (!comments.length) {
      list.appendChild(el('li', 'comment-empty', '还没有评论，来写第一条吧。'));
    }
  }

  function updateCounter() {
    counter.textContent = contentInput.value.length + '/' + max;
  }

  async function load() {
    if (!api) {
      form.hidden = true;
      show('评论功能尚未接入后端服务。', 'info');
      return;
    }
    try {
      const res = await fetch(api + '/api/comments?post=' + encodeURIComponent(post));
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || '加载失败');
      renderAll(data.comments || []);
    } catch (err) {
      show('评论加载失败：' + err.message, 'error');
    }
  }

  let cooldownTimer = null;
  function startCooldown(seconds) {
    let left = Math.max(1, Math.ceil(seconds));
    submit.disabled = true;
    clearInterval(cooldownTimer);
    const tick = () => {
      submit.textContent = '请稍候 ' + left + 's';
      if (left <= 0) {
        clearInterval(cooldownTimer);
        submit.disabled = false;
        submit.textContent = '发表评论';
      }
      left -= 1;
    };
    tick();
    cooldownTimer = setInterval(tick, 1000);
  }

  authorInput.value = storageGet('blog-guest-name') || randomName();
  storageSet('blog-guest-name', authorInput.value);

  reroll.addEventListener('click', () => {
    authorInput.value = randomName();
    storageSet('blog-guest-name', authorInput.value);
  });

  authorInput.addEventListener('change', () => {
    const name = authorInput.value.trim() || randomName();
    authorInput.value = name;
    storageSet('blog-guest-name', name);
  });

  contentInput.addEventListener('input', updateCounter);
  updateCounter();

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const author = (authorInput.value.trim() || randomName()).slice(0, nameMax);
    const content = contentInput.value.trim();
    if (!content) return;
    submit.disabled = true;
    show('', 'info');
    try {
      const res = await fetch(api + '/api/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ post, author, content, website: honeypot.value })
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 429) {
        const wait = Number(data.retryAfter) || 30;
        show('评论太频繁了，请 ' + wait + ' 秒后再试。', 'error');
        startCooldown(wait);
        return;
      }
      if (!res.ok || !data.ok) throw new Error(data.error || '提交失败');
      contentInput.value = '';
      updateCounter();
      authorInput.value = author;
      storageSet('blog-guest-name', author);
      const empty = list.querySelector('.comment-empty');
      if (empty) empty.remove();
      list.prepend(renderComment(data.comment));
      const total = list.querySelectorAll('.comment-item').length;
      countLabel.textContent = total ? '（' + total + '）' : '';
      show('评论已发布。', 'ok');
      startCooldown(5);
    } catch (err) {
      show('提交失败：' + err.message, 'error');
      submit.disabled = false;
    }
  });

  load();
}
