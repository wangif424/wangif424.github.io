// 控制面板：RSA 私钥签名发布 / 删除文章、管理评论
const cfg = window.BLOG_CONFIG || {};
const base = cfg.basePath || '';
const api = (cfg.apiBase || '').replace(/\/$/, '');
const $ = (sel) => document.querySelector(sel);

const state = {
  privateKey: null,
  pubPem: '',
  manifest: null,
  slugTouched: false
};

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function notice(node, message, kind) {
  if (!node) return;
  node.textContent = message || '';
  node.dataset.kind = kind || 'info';
  node.hidden = !message;
}

// ---------- 私钥导入与签名 ----------

function pemToDer(pem) {
  const b64 = pem
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function derToPem(der, label) {
  const bytes = new Uint8Array(der);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = btoa(bin).replace(/(.{64})/g, '$1\n');
  return '-----BEGIN ' + label + '-----\n' + b64 + '\n-----END ' + label + '-----\n';
}

function concatBytes(...parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function derLength(len) {
  if (len < 128) return new Uint8Array([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

function derNode(tag, body) {
  return concatBytes(new Uint8Array([tag]), derLength(body.length), body);
}

// PKCS#1 (BEGIN RSA PRIVATE KEY) 包成 PKCS#8，WebCrypto 只认后者
function pkcs1ToPkcs8(pkcs1) {
  const version = new Uint8Array([0x02, 0x01, 0x00]);
  const rsaOid = new Uint8Array([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01]);
  const nullParams = new Uint8Array([0x05, 0x00]);
  const algorithm = derNode(0x30, concatBytes(rsaOid, nullParams));
  const privateKey = derNode(0x04, pkcs1);
  return derNode(0x30, concatBytes(version, algorithm, privateKey));
}

async function importPrivateKey(pem) {
  const text = String(pem || '').trim();
  if (!/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)) {
    throw new Error('不是 PEM 私钥格式');
  }
  let der = pemToDer(text);
  if (/BEGIN RSA PRIVATE KEY/.test(text)) der = pkcs1ToPkcs8(der);
  let key;
  try {
    key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, true, ['sign']);
  } catch {
    throw new Error('无法解析为 RSA 私钥（需要 RSA 密钥，PKCS#8 或 PKCS#1 格式）');
  }
  await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, key, new TextEncoder().encode('self-test'));
  return key;
}

async function derivePublic(key) {
  const jwk = await crypto.subtle.exportKey('jwk', key);
  const pub = await crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    true,
    ['verify']
  );
  const spki = await crypto.subtle.exportKey('spki', pub);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', spki));
  const fingerprint = Array.from(digest.slice(0, 8))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(':');
  return { pem: derToPem(spki, 'PUBLIC KEY'), fingerprint };
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

// 签名规范串：nonce + 方法 + 路径 + 请求体 SHA-256
async function signedRequest(method, path, payload) {
  if (!state.privateKey) throw new Error('请先载入私钥');
  if (!api) throw new Error('尚未配置后端地址（site.config.json 的 apiBase）');

  const chRes = await fetch(api + '/api/auth/challenge');
  const challenge = await chRes.json().catch(() => ({}));
  if (!chRes.ok || !challenge.ok) throw new Error(challenge.error || '无法获取挑战值');

  const body = payload === undefined ? '' : JSON.stringify(payload);
  const canonical = [challenge.nonce, method, path, await sha256Hex(body)].join('\n');
  const signature = await crypto.subtle.sign(
    { name: 'RSASSA-PKCS1-v1_5' },
    state.privateKey,
    new TextEncoder().encode(canonical)
  );

  const res = await fetch(api + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Nonce': challenge.nonce,
      'X-Signature': toBase64(signature)
    },
    body: method === 'GET' ? undefined : body
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || '请求失败（' + res.status + '）');
  return data;
}

// ---------- 标签页 ----------

document.querySelectorAll('[data-tabs]').forEach((tabs) => {
  tabs.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.tab');
    if (!btn) return;
    const scope = tabs.parentElement;
    tabs.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === btn));
    scope.querySelectorAll(':scope > .tab-panel').forEach((p) => {
      p.classList.toggle('active', p.dataset.panel === btn.dataset.tab);
    });
  });
});

// ---------- 私钥载入 ----------

async function loadKeyText(text) {
  const status = $('#key-status');
  try {
    const key = await importPrivateKey(text);
    const pub = await derivePublic(key);
    state.privateKey = key;
    state.pubPem = pub.pem;
    notice(status, '私钥已载入（指纹 ' + pub.fingerprint + '）。关闭页面后需要重新载入。', 'ok');
    $('#pubkey-text').textContent = pub.pem;
    $('#pubkey-box').hidden = false;
  } catch (err) {
    state.privateKey = null;
    notice(status, '私钥载入失败：' + err.message, 'error');
  }
}

$('#key-file').addEventListener('change', async (ev) => {
  const file = ev.target.files[0];
  if (file) await loadKeyText(await file.text());
});

$('#key-load-text').addEventListener('click', () => loadKeyText($('#key-text').value));

$('#pubkey-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(state.pubPem);
    notice($('#key-status'), '公钥已复制到剪贴板。', 'ok');
  } catch {
    notice($('#key-status'), '复制失败，请手动选中复制。', 'error');
  }
});

// ---------- 文章表单 ----------

const titleEl = $('#post-title');
const slugEl = $('#post-slug');
const dateEl = $('#post-date');
const formatEl = $('#post-format');
const tagsEl = $('#post-tags');
const summaryEl = $('#post-summary');
const contentEl = $('#post-content');
const counterEl = $('#post-counter');

function pad(n) {
  return String(n).padStart(2, '0');
}

function today() {
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

dateEl.value = today();

function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

function fallbackSlug() {
  const d = new Date();
  return 'post-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes());
}

function autoSlug() {
  if (state.slugTouched) return;
  slugEl.value = slugify(titleEl.value) || fallbackSlug();
}

titleEl.addEventListener('input', autoSlug);
slugEl.addEventListener('input', () => {
  state.slugTouched = true;
});

function parseFrontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!match) return null;
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    let value = kv[2].trim();
    if (value.startsWith('[') && value.endsWith(']')) {
      value = value
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean);
    } else {
      value = value.replace(/^['"]|['"]$/g, '');
    }
    data[kv[1]] = value;
  }
  return { data, body: text.slice(match[0].length) };
}

function detectFormat(text, filename) {
  if (filename && /\.(html?|xhtml)$/i.test(filename)) return 'html';
  if (/^\s*(<!doctype html|<html[\s>]|<body[\s>]|<div[\s>]|<section[\s>]|<article[\s>])/i.test(text)) return 'html';
  return 'md';
}

function updateCounter() {
  const len = contentEl.value.length;
  counterEl.textContent = len ? '内容 ' + len + ' 字符' : '';
}

function setContent(text, filename) {
  let body = String(text || '');
  const fm = parseFrontmatter(body);
  if (fm) {
    body = fm.body;
    if (fm.data.title && !titleEl.value) titleEl.value = String(fm.data.title);
    if (fm.data.date) dateEl.value = String(fm.data.date).slice(0, 10);
    if (Array.isArray(fm.data.tags) && !tagsEl.value) tagsEl.value = fm.data.tags.join(', ');
    if (fm.data.summary && !summaryEl.value) summaryEl.value = String(fm.data.summary);
  }
  contentEl.value = body;
  formatEl.value = detectFormat(body, filename);

  const baseName = filename ? filename.replace(/\.[^.]+$/, '') : '';
  if (baseName && !titleEl.value) titleEl.value = baseName;
  if (!state.slugTouched) {
    const fromFile = baseName ? slugify(baseName) : '';
    slugEl.value = fromFile || slugify(titleEl.value) || fallbackSlug();
  }
  updateCounter();
}

async function handleFile(file) {
  if (!file) return;
  const text = await file.text();
  setContent(text, file.name);
  $('#dropzone-text').textContent = '已载入：' + file.name + '（' + file.size + ' 字节），可切到「文本框输入」继续编辑';
}

$('#content-file').addEventListener('change', (ev) => handleFile(ev.target.files[0]));
contentEl.addEventListener('input', updateCounter);

const dropzone = $('#dropzone');
['dragenter', 'dragover'].forEach((type) => {
  dropzone.addEventListener(type, (ev) => {
    ev.preventDefault();
    dropzone.classList.add('dragover');
  });
});
['dragleave', 'drop'].forEach((type) => {
  dropzone.addEventListener(type, (ev) => {
    ev.preventDefault();
    dropzone.classList.remove('dragover');
  });
});
dropzone.addEventListener('drop', (ev) => {
  const file = ev.dataTransfer && ev.dataTransfer.files[0];
  if (file) handleFile(file);
});

// ---------- 预览 ----------

$('#post-preview-btn').addEventListener('click', async () => {
  const box = $('#post-preview');
  const text = contentEl.value;
  box.hidden = false;
  box.replaceChildren(el('div', 'preview-label', '预览'));
  if (formatEl.value === 'html') {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.srcdoc = text;
    box.appendChild(frame);
    return;
  }
  try {
    const mod = await import(base + '/assets/vendor/marked.esm.js');
    const body = el('div', 'prose');
    body.innerHTML = mod.marked.parse(text);
    box.appendChild(body);
  } catch (err) {
    box.appendChild(el('p', 'hint', '预览失败：' + err.message));
  }
});

// ---------- 发布 ----------

$('#post-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const status = $('#post-status');
  const content = contentEl.value;
  if (!content.trim()) {
    notice(status, '内容不能为空。', 'error');
    return;
  }
  const payload = {
    slug: slugEl.value.trim(),
    title: titleEl.value.trim(),
    date: dateEl.value || today(),
    format: formatEl.value === 'html' ? 'html' : 'md',
    tags: tagsEl.value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    summary: summaryEl.value.trim(),
    content
  };
  if (!/^[a-z0-9][a-z0-9-_]*$/.test(payload.slug)) {
    notice(status, '链接标识只能包含小写字母、数字、连字符和下划线，且以字母或数字开头。', 'error');
    return;
  }

  const btn = $('#post-submit');
  btn.disabled = true;
  notice(status, '正在签名并提交…', 'info');
  try {
    const data = await signedRequest('POST', '/api/admin/posts', payload);
    status.textContent = '';
    status.dataset.kind = 'ok';
    status.hidden = false;
    status.appendChild(document.createTextNode('已提交到仓库，GitHub Actions 约一分钟后完成部署。'));
    if (data.commitUrl) {
      status.appendChild(document.createTextNode(' 提交记录：'));
      const link = el('a', null, data.commitUrl);
      link.href = data.commitUrl;
      link.target = '_blank';
      link.rel = 'noopener';
      status.appendChild(link);
    }
    await refreshPosts();
  } catch (err) {
    notice(status, '发布失败：' + err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

// ---------- 文章管理 ----------

async function loadManifest(force) {
  if (state.manifest && !force) return state.manifest;
  const res = await fetch(base + '/posts.json', { cache: 'no-store' });
  state.manifest = await res.json();
  return state.manifest;
}

function renderPostList() {
  const box = $('#post-admin-list');
  const posts = (state.manifest && state.manifest.posts) || [];
  if (!posts.length) {
    box.replaceChildren(el('p', 'hint', '仓库里还没有文章。'));
    return;
  }
  box.replaceChildren(
    ...posts.map((p) => {
      const row = el('div', 'admin-row');
      const main = el('div', 'admin-row-main');
      main.appendChild(el('div', 'admin-row-title', p.title));
      const meta = p.date + ' · ' + p.slug + '.' + p.format + (p.tags && p.tags.length ? ' · ' + p.tags.join(', ') : '');
      main.appendChild(el('div', 'admin-row-meta', meta));
      const btn = el('button', 'btn danger', '删除');
      btn.type = 'button';
      btn.addEventListener('click', () => deletePost(p, btn));
      row.append(main, btn);
      return row;
    })
  );
}

async function refreshPosts() {
  try {
    await loadManifest(true);
    renderPostList();
  } catch (err) {
    $('#post-admin-list').replaceChildren(el('p', 'hint', '文章列表加载失败：' + err.message));
  }
}

async function deletePost(post, btn) {
  if (!confirm('确定删除《' + post.title + '》？这会从 GitHub 仓库移除文件并触发重新部署。')) return;
  btn.disabled = true;
  try {
    await signedRequest('DELETE', '/api/admin/posts/' + encodeURIComponent(post.slug));
    await refreshPosts();
  } catch (err) {
    alert('删除失败：' + err.message);
    btn.disabled = false;
  }
}

// ---------- 评论管理 ----------

function formatTime(ts) {
  const d = new Date(Number(ts));
  if (Number.isNaN(d.getTime())) return '';
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

$('#load-comments').addEventListener('click', async () => {
  const box = $('#comment-admin-list');
  box.replaceChildren(el('p', 'hint', '加载中…'));
  try {
    const data = await signedRequest('GET', '/api/admin/comments?limit=100');
    const comments = data.comments || [];
    if (!comments.length) {
      box.replaceChildren(el('p', 'hint', '还没有评论。'));
      return;
    }
    box.replaceChildren(
      ...comments.map((c) => {
        const row = el('div', 'admin-row');
        const main = el('div', 'admin-row-main');
        main.appendChild(el('div', 'admin-row-title', c.author));
        main.appendChild(el('div', 'admin-row-meta', formatTime(c.createdAt) + ' · ' + c.post));
        main.appendChild(el('div', 'admin-row-body', c.content));
        const btn = el('button', 'btn danger', '删除');
        btn.type = 'button';
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            await signedRequest('DELETE', '/api/admin/comments/' + encodeURIComponent(c.id));
            row.remove();
          } catch (err) {
            alert('删除失败：' + err.message);
            btn.disabled = false;
          }
        });
        row.append(main, btn);
        return row;
      })
    );
  } catch (err) {
    box.replaceChildren(el('p', 'hint', '加载失败：' + err.message));
  }
});

// ---------- 个人主页 ----------

const profileTitleEl = $('#profile-title');
const profileFormatEl = $('#profile-format');
const profileContentEl = $('#profile-content');
const profileCounterEl = $('#profile-counter');

function updateProfileCounter() {
  const len = profileContentEl.value.length;
  profileCounterEl.textContent = len ? '内容 ' + len + ' 字符' : '';
}

function setProfileContent(text, filename) {
  let body = String(text || '');
  const fm = parseFrontmatter(body);
  if (fm) {
    body = fm.body;
    if (fm.data.title) profileTitleEl.value = String(fm.data.title);
  }
  profileContentEl.value = body;
  profileFormatEl.value = detectFormat(body, filename);
  updateProfileCounter();
}

async function handleProfileFile(file) {
  if (!file) return;
  setProfileContent(await file.text(), file.name);
  $('#profile-dropzone-text').textContent = '已载入：' + file.name + '（' + file.size + ' 字节），可切到「文本框输入」继续编辑';
}

$('#profile-file').addEventListener('change', (ev) => handleProfileFile(ev.target.files[0]));
profileContentEl.addEventListener('input', updateProfileCounter);

const profileDropzone = $('#profile-dropzone');
['dragenter', 'dragover'].forEach((type) => {
  profileDropzone.addEventListener(type, (ev) => {
    ev.preventDefault();
    profileDropzone.classList.add('dragover');
  });
});
['dragleave', 'drop'].forEach((type) => {
  profileDropzone.addEventListener(type, () => profileDropzone.classList.remove('dragover'));
});
profileDropzone.addEventListener('drop', (ev) => {
  const file = ev.dataTransfer && ev.dataTransfer.files[0];
  if (file) handleProfileFile(file);
});

$('#profile-preview-btn').addEventListener('click', async () => {
  const box = $('#profile-preview');
  const text = profileContentEl.value;
  box.hidden = false;
  box.replaceChildren(el('div', 'preview-label', '预览'));
  if (profileFormatEl.value === 'html') {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.srcdoc = text;
    box.appendChild(frame);
    return;
  }
  try {
    const mod = await import(base + '/assets/vendor/marked.esm.js');
    const body = el('div', 'prose');
    body.innerHTML = mod.marked.parse(text);
    box.appendChild(body);
  } catch (err) {
    box.appendChild(el('p', 'hint', '预览失败：' + err.message));
  }
});

$('#profile-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const status = $('#profile-status');
  const content = profileContentEl.value;
  if (!content.trim()) {
    notice(status, '内容不能为空。', 'error');
    return;
  }
  const payload = {
    title: profileTitleEl.value.trim() || '个人主页',
    format: profileFormatEl.value === 'html' ? 'html' : 'md',
    content
  };
  const btn = $('#profile-submit');
  btn.disabled = true;
  notice(status, '正在签名并提交…', 'info');
  try {
    const data = await signedRequest('POST', '/api/admin/profile', payload);
    status.textContent = '';
    status.dataset.kind = 'ok';
    status.hidden = false;
    status.appendChild(document.createTextNode('个人主页已提交到仓库，GitHub Actions 约一分钟后完成部署。'));
    if (data.commitUrl) {
      status.appendChild(document.createTextNode(' 提交记录：'));
      const link = el('a', null, data.commitUrl);
      link.href = data.commitUrl;
      link.target = '_blank';
      link.rel = 'noopener';
      status.appendChild(link);
    }
  } catch (err) {
    notice(status, '保存失败：' + err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

const initialProfile = window.BLOG_PROFILE || null;
if (initialProfile) {
  if (initialProfile.title) profileTitleEl.value = initialProfile.title;
  profileContentEl.value = initialProfile.content || '';
  profileFormatEl.value = initialProfile.format === 'html' ? 'html' : 'md';
}
updateProfileCounter();

// ---------- 公告 ----------

const annContentEl = $('#announcement-content');
const annCounterEl = $('#announcement-counter');

function updateAnnCounter() {
  const len = annContentEl.value.length;
  annCounterEl.textContent = len ? '内容 ' + len + ' 字符' : '';
}

annContentEl.addEventListener('input', updateAnnCounter);

$('#announcement-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const status = $('#announcement-status');
  const content = annContentEl.value;
  if (!content.trim()) {
    notice(status, '公告内容不能为空。', 'error');
    return;
  }
  const btn = $('#announcement-submit');
  btn.disabled = true;
  notice(status, '正在签名并提交…', 'info');
  try {
    const data = await signedRequest('POST', '/api/admin/announcement', { content });
    status.textContent = '';
    status.dataset.kind = 'ok';
    status.hidden = false;
    status.appendChild(document.createTextNode('公告已保存，GitHub Actions 约一分钟后完成部署。'));
    if (data.commitUrl) {
      status.appendChild(document.createTextNode(' 提交记录：'));
      const link = el('a', null, data.commitUrl);
      link.href = data.commitUrl;
      link.target = '_blank';
      link.rel = 'noopener';
      status.appendChild(link);
    }
  } catch (err) {
    notice(status, '保存失败：' + err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

// ---------- 侧边栏链接 ----------

const followLinksEl = $('#follow-links-content');
const friendsLinksEl = $('#friends-links-content');
const followCounterEl = $('#follow-links-counter');
const friendsCounterEl = $('#friends-links-counter');
const linksCounterEl = $('#links-counter');

function countLinkLines(el) {
  return el.value.split('\n').filter((l) => l.trim()).length;
}

function updateLinksCounter() {
  const follow = countLinkLines(followLinksEl);
  const friends = countLinkLines(friendsLinksEl);
  followCounterEl.textContent = follow ? follow + ' 条' : '';
  friendsCounterEl.textContent = friends ? friends + ' 条' : '';
  linksCounterEl.textContent = follow + friends ? '共 ' + (follow + friends) + ' 条链接' : '';
}

followLinksEl.addEventListener('input', updateLinksCounter);
friendsLinksEl.addEventListener('input', updateLinksCounter);

// 把链接数组还原成「名称 网址」每行一条的文本
function linksToText(list) {
  return (list || [])
    .filter((l) => l && l.label && l.url)
    .map((l) => l.label + ' ' + l.url)
    .join('\n');
}

// 解析「名称 网址」格式；也接受 JSON 数组
function textToLinks(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  if (raw.startsWith('[')) {
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return arr;
    } catch {
      throw new Error('JSON 格式不合法');
    }
  }
  const links = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const idx = trimmed.search(/\s/);
    if (idx === -1) throw new Error('每行需要「名称 网址」两个部分：' + trimmed);
    const label = trimmed.slice(0, idx).trim();
    const url = trimmed.slice(idx).trim();
    if (!label || !url) throw new Error('格式不正确：' + trimmed);
    links.push({ label, url });
  }
  return links;
}

$('#links-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const status = $('#links-status');
  let links;
  try {
    const follow = textToLinks(followLinksEl.value).map((l) => ({ label: l.label, url: l.url, group: 'follow' }));
    const friends = textToLinks(friendsLinksEl.value).map((l) => ({ label: l.label, url: l.url, group: 'friends' }));
    links = follow.concat(friends);
  } catch (err) {
    notice(status, err.message, 'error');
    return;
  }
  const btn = $('#links-submit');
  btn.disabled = true;
  notice(status, '正在签名并提交…', 'info');
  try {
    const data = await signedRequest('POST', '/api/admin/links', { links });
    status.textContent = '';
    status.dataset.kind = 'ok';
    status.hidden = false;
    status.appendChild(document.createTextNode('链接已保存，GitHub Actions 约一分钟后完成部署。'));
    if (data.commitUrl) {
      status.appendChild(document.createTextNode(' 提交记录：'));
      const link = el('a', null, data.commitUrl);
      link.href = data.commitUrl;
      link.target = '_blank';
      link.rel = 'noopener';
      status.appendChild(link);
    }
  } catch (err) {
    notice(status, '保存失败：' + err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

// 初始化公告与链接
annContentEl.value = window.BLOG_ANNOUNCEMENT || '';
updateAnnCounter();
const initialLinks = Array.isArray(window.BLOG_LINKS) ? window.BLOG_LINKS : [];
followLinksEl.value = linksToText(initialLinks.filter((l) => l.group !== 'friends'));
friendsLinksEl.value = linksToText(initialLinks.filter((l) => l.group === 'friends'));
updateLinksCounter();

// ---------- 初始化 ----------

if (!api) {
  const hint = el('div', 'notice');
  hint.textContent = '尚未配置后端地址（site.config.json 的 apiBase），发布与管理功能不可用。';
  $('.admin').insertBefore(hint, $('.admin .card'));
}

refreshPosts();
