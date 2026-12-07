/**
 * 把内置浏览器点选的元素整理成一段可直接发给模型的设计上下文。
 * 纯函数，便于单测；不要依赖 DOM。
 */
const STYLE_GROUPS = [
  ['布局', ['display', 'position', 'flexDirection', 'justifyContent', 'alignItems', 'gap', 'gridTemplateColumns', 'padding', 'margin']],
  ['文字', ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'textAlign', 'color']],
  ['外观', ['backgroundColor', 'backgroundImage', 'border', 'borderRadius', 'boxShadow', 'opacity', 'overflow', 'zIndex', 'transform']],
];

function compact(value, max = 160) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

function cssName(key) {
  return String(key).replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function styleLine(styles, keys) {
  const parts = [];
  for (const key of keys) {
    const value = compact(styles && styles[key], 180);
    if (!value) continue;
    if (value === 'none' && ['backgroundImage', 'boxShadow', 'transform'].includes(key)) continue;
    if (value === 'normal' && key === 'letterSpacing') continue;
    parts.push(`${cssName(key)}: ${value}`);
  }
  return parts;
}

export function buildDesignContext(element) {
  if (!element || !element.selector) return '';
  const lines = ['【设计上下文】'];
  const page = element.page || {};
  lines.push(`页面：${compact(page.title, 120) || '(无标题)'}${page.url ? ` — ${compact(page.url, 300)}` : ''}`);

  const tag = compact(element.tag, 30) || 'element';
  const classes = Array.isArray(element.classes) && element.classes.length
    ? `，.${element.classes.slice(0, 6).map((name) => compact(name, 40)).filter(Boolean).join('.')}`
    : '';
  lines.push(`元素：${compact(element.selector, 240)}（<${tag}>${classes}）`);

  const rect = element.rect || {};
  if (rect.width || rect.height) {
    lines.push(`尺寸：${Math.round(Number(rect.width) || 0)} × ${Math.round(Number(rect.height) || 0)}`);
  }

  const styles = element.styles || {};
  for (const [label, keys] of STYLE_GROUPS) {
    const parts = styleLine(styles, keys);
    if (parts.length) lines.push(`${label}：${parts.join('; ')};`);
  }

  const html = compact(element.html, 3000);
  if (html) {
    lines.push('HTML：', '```html', html, '```');
  }
  lines.push('（元素截图已附上；请只改这个元素/组件，沿用页面现有的设计语言。）');
  return lines.join('\n');
}
