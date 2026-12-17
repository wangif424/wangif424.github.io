// 侧边栏：窄屏抽屉开关
const toggle = document.getElementById('sidebar-toggle');
const sidebar = document.getElementById('sidebar');
const backdrop = document.getElementById('sidebar-backdrop');

function setSidebarOpen(open) {
  if (!sidebar) return;
  sidebar.classList.toggle('is-open', open);
  document.body.classList.toggle('sidebar-open', open);
  if (toggle) {
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.setAttribute('aria-label', open ? '关闭侧边栏' : '打开侧边栏');
  }
  if (backdrop) backdrop.hidden = !open;
}

if (toggle) {
  toggle.addEventListener('click', () => {
    setSidebarOpen(!sidebar.classList.contains('is-open'));
  });
}

if (backdrop) {
  backdrop.addEventListener('click', () => setSidebarOpen(false));
}

// 点击侧边栏里的链接后自动收起（窄屏）
if (sidebar) {
  sidebar.addEventListener('click', (ev) => {
    if (ev.target.closest('a') && window.matchMedia('(max-width: 900px)').matches) {
      setSidebarOpen(false);
    }
  });
}

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') setSidebarOpen(false);
});

// 视口变宽后自动复位，避免桌面端残留打开状态
let wasNarrow = window.matchMedia('(max-width: 900px)').matches;
window.addEventListener('resize', () => {
  const narrow = window.matchMedia('(max-width: 900px)').matches;
  if (wasNarrow && !narrow) setSidebarOpen(false);
  wasNarrow = narrow;
});
