// 行内 / 块级 LaTeX 支持：
// 1) 先把公式从 Markdown 里摘出来，避免 $ 与 _ 被 Markdown 语法误伤
// 2) 再用 KaTeX 在构建期渲染成 HTML，浏览器端不需要任何 JS，也不依赖 CDN
import katex from 'katex';

const TOKEN_OPEN = '\uE000MATH';
const TOKEN_CLOSE = '\uE001';
const TOKEN_RE = /\uE000MATH(\d+)\uE001/g;

// 代码块与行内代码不参与公式识别
const CODE_RE = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/g;

export function stripMathTokens(text) {
  return String(text).replace(TOKEN_RE, '');
}

function storeMath(store, tex, display) {
  const index = store.length;
  store.push({ tex: String(tex).trim(), display });
  return TOKEN_OPEN + index + TOKEN_CLOSE;
}

function extractMath(text, store) {
  let out = String(text);
  // 块级公式：$$...$$ 与 \[...\]
  out = out.replace(/\$\$([\s\S]+?)\$\$/g, (m, tex) => storeMath(store, tex, true));
  out = out.replace(/\\\[([\s\S]+?)\\\]/g, (m, tex) => storeMath(store, tex, true));
  // 行内公式：$...$ 与 \(...\)；要求 $ 前后不是空白，避免误伤「$100」这类写法
  out = out.replace(/(?<![\w$])\$(?!\s)((?:\\.|[^$\n])+?)(?<!\s)\$(?!\w)/g, (m, tex) => storeMath(store, tex, false));
  out = out.replace(/\\\(([^)\n]+?)\\\)/g, (m, tex) => storeMath(store, tex, false));
  return out;
}

// 把 Markdown 拆成代码段与正文段，只在正文段里找公式
export function prepareMath(content) {
  const store = [];
  const source = String(content);
  const parts = [];
  let last = 0;
  let match;
  CODE_RE.lastIndex = 0;
  while ((match = CODE_RE.exec(source)) !== null) {
    parts.push(extractMath(source.slice(last, match.index), store));
    parts.push(match[0]);
    last = match.index + match[0].length;
  }
  parts.push(extractMath(source.slice(last), store));
  return { text: parts.join(''), store };
}

// 渲染阶段：把占位符换成 KaTeX 生成的 HTML
export function renderMath(html, store) {
  return String(html).replace(TOKEN_RE, (all, index) => {
    const item = store[Number(index)];
    if (!item) return all;
    try {
      return katex.renderToString(item.tex, {
        displayMode: item.display,
        throwOnError: false,
        strict: 'ignore',
        output: 'html'
      });
    } catch (err) {
      return '<code class="math-fallback">' + item.tex.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])) + '</code>';
    }
  });
}
