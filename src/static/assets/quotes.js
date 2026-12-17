// 每日一言：内置中文名言库，按日期取种子每天固定一句，不依赖外网
// 仿 liberOJ 的每日一言：一句话 + 出处，每天换一句

const QUOTES = await fetch(new URL('./quotes.json', import.meta.url)).then((r) => r.json());

function quoteOfDay(date) {
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  // 用日期算一个稳定的种子：同一天永远是同一句
  const seed = y * 10000 + m * 100 + d;
  const index = Math.abs(seed) % QUOTES.length;
  return QUOTES[index];
}

function renderQuote() {
  const box = document.getElementById('sb-quote');
  if (!box) return;
  const text = quoteOfDay(new Date());
  const parts = text.split(' — ');
  const content = parts[0];
  const author = parts.length > 1 ? parts[1] : '';
  box.replaceChildren();
  const p = document.createElement('p');
  p.className = 'sb-quote-text';
  p.textContent = content;
  box.appendChild(p);
  if (author) {
    const cite = document.createElement('p');
    cite.className = 'sb-quote-author';
    cite.textContent = '—— ' + author;
    box.appendChild(cite);
  }
}

renderQuote();
