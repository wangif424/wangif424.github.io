// 背景层：线条吸附特效。画在所有内容之后（z-index 最低），不拦截任何指针事件
// 节点在画布上缓慢游走，靠近光标的节点会被吸附过去，并与其余节点连线
const cfg = window.BLOG_CONFIG || {};
const root = document.documentElement;

// 尊重系统的「减少动态效果」设置
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (reduceMotion) {
  // 静态时只画一次，不再持续动画
}

const canvas = document.createElement('canvas');
canvas.id = 'bg-canvas';
canvas.setAttribute('aria-hidden', 'true');
document.body.appendChild(canvas);

const ctx = canvas.getContext('2d');
let width = 0;
let height = 0;
let dpr = 1;
let nodes = [];
let pointer = { x: -9999, y: -9999, active: false };
let rafId = 0;

// 读取主题色，让线条跟随深浅色主题
function themeColors() {
  const styles = getComputedStyle(root);
  const accent = styles.getPropertyValue('--accent').trim() || '#7aa2f7';
  const border = styles.getPropertyValue('--border').trim() || '#2c3138';
  return { accent, border };
}

function hexToRgba(hex, alpha) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex.trim());
  if (!m) return 'rgba(122, 162, 247, ' + alpha + ')';
  const r = parseInt(m[1], 16);
  const g = parseInt(m[2], 16);
  const b = parseInt(m[3], 16);
  return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')';
}

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  width = window.innerWidth;
  height = window.innerHeight;
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  seed();
}

// 节点数量随窗口面积伸缩，保证疏密适中
function seed() {
  const target = Math.max(18, Math.min(46, Math.round((width * height) / 26000)));
  nodes = [];
  for (let i = 0; i < target; i++) {
    nodes.push({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.22,
      vy: (Math.random() - 0.5) * 0.22,
      r: 0.6 + Math.random() * 1.1,
      phase: Math.random() * Math.PI * 2
    });
  }
}

const LINK_DIST = 190;      // 两节点连线的最大距离
const LINK_DIST_SQ = LINK_DIST * LINK_DIST;
const ATTRACT_RADIUS = 210; // 光标吸附半径
const ATTRACT_RADIUS_SQ = ATTRACT_RADIUS * ATTRACT_RADIUS;
const ATTRACT_PULL = 0.055; // 吸附强度
const DAMPING = 0.93;

function step() {
  for (const n of nodes) {
    // 缓慢游走
    n.phase += 0.006;
    n.x += n.vx + Math.cos(n.phase) * 0.16;
    n.y += n.vy + Math.sin(n.phase * 0.8) * 0.16;

    // 靠近光标时被吸附
    if (pointer.active) {
      const dx = pointer.x - n.x;
      const dy = pointer.y - n.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < ATTRACT_RADIUS_SQ && d2 > 0.01) {
        const d = Math.sqrt(d2);
        const falloff = 1 - d / ATTRACT_RADIUS;
        const pull = ATTRACT_PULL * falloff * falloff;
        n.vx += (dx / d) * pull;
        n.vy += (dy / d) * pull;
      }
    }

    // 阻尼与限速，避免吸附后失控
    n.vx *= DAMPING;
    n.vy *= DAMPING;
    const speed = Math.hypot(n.vx, n.vy);
    const maxSpeed = 2.6;
    if (speed > maxSpeed) {
      n.vx = (n.vx / speed) * maxSpeed;
      n.vy = (n.vy / speed) * maxSpeed;
    }

    // 越界回绕
    if (n.x < -30) n.x = width + 30;
    else if (n.x > width + 30) n.x = -30;
    if (n.y < -30) n.y = height + 30;
    else if (n.y > height + 30) n.y = -30;
  }
}

function draw() {
  const colors = themeColors();
  ctx.clearRect(0, 0, width, height);

  // 节点之间的连线：越近越亮
  ctx.lineWidth = 1;
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > LINK_DIST_SQ) continue;
      const t = 1 - Math.sqrt(d2) / LINK_DIST;
      ctx.strokeStyle = hexToRgba(colors.accent, 0.06 + t * 0.24);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  // 节点：靠近光标的更亮一些
  for (const n of nodes) {
    let alpha = 0.34;
    if (pointer.active) {
      const dx = n.x - pointer.x;
      const dy = n.y - pointer.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < ATTRACT_RADIUS_SQ) {
        const t = 1 - Math.sqrt(d2) / ATTRACT_RADIUS;
        alpha = 0.34 + t * 0.46;
      }
    }
    ctx.fillStyle = hexToRgba(colors.accent, alpha);
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function frame() {
  step();
  draw();
  rafId = requestAnimationFrame(frame);
}

// 光标位置：只在指针落在窗口内时吸附
window.addEventListener('pointermove', (ev) => {
  pointer.x = ev.clientX;
  pointer.y = ev.clientY;
  pointer.active = true;
}, { passive: true });

window.addEventListener('pointerleave', () => {
  pointer.active = false;
});

window.addEventListener('blur', () => {
  pointer.active = false;
});

// 主题切换后重绘，让线条颜色跟上
const themeToggle = document.getElementById('theme-toggle');
if (themeToggle) {
  themeToggle.addEventListener('click', () => {
    // 等 data-theme 写入后再重绘
    setTimeout(() => {
      if (reduceMotion) draw();
    }, 0);
  });
}

let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(resize, 160);
});

// 页面切到后台时停止动画，回来再继续
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  } else if (!rafId && !reduceMotion) {
    rafId = requestAnimationFrame(frame);
  }
});

resize();
if (reduceMotion) {
  draw();
} else {
  rafId = requestAnimationFrame(frame);
}
