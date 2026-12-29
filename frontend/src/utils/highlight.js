import hljs from 'highlight.js';

const EXT_LANG = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'typescript',
  vue: 'xml',
  html: 'xml',
  htm: 'xml',
  svg: 'xml',
  xml: 'xml',
  css: 'css',
  scss: 'scss',
  less: 'less',
  json: 'json',
  jsonc: 'json',
  md: 'markdown',
  markdown: 'markdown',
  py: 'python',
  go: 'go',
  rs: 'rust',
  java: 'java',
  kt: 'kotlin',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  rb: 'ruby',
  php: 'php',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  bat: 'dos',
  cmd: 'dos',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'ini',
  ini: 'ini',
  sql: 'sql',
  dockerfile: 'dockerfile',
  swift: 'swift',
  dart: 'dart',
};

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function detectLangFromPath(filePath = '') {
  const name = String(filePath || '').split(/[\\/]/).pop()?.toLowerCase() || '';
  if (name === 'dockerfile') return 'dockerfile';
  if (name === 'makefile') return 'makefile';
  const ext = name.includes('.') ? name.split('.').pop() : '';
  return EXT_LANG[ext] || '';
}

export function highlightCode(code = '', lang = '') {
  const source = String(code || '');
  if (!source) return '';
  try {
    const normalized = String(lang || '').toLowerCase().trim();
    if (normalized && hljs.getLanguage(normalized)) {
      return hljs.highlight(source, { language: normalized, ignoreIllegals: true }).value;
    }
    return hljs.highlightAuto(source).value;
  } catch {
    return escapeHtml(source);
  }
}

/**
 * 按行安全切分高亮后的 HTML（自动补齐跨行 <span> 标签），适合带行号的表格代码视图。
 */
export function highlightLines(code = '', filePath = '') {
  const lang = detectLangFromPath(filePath);
  const html = highlightCode(code, lang);
  const rawLines = html.split('\n');
  const openStack = [];
  return rawLines.map((line) => {
    const prefix = openStack.join('');
    const tagRe = /<\/?span\b[^>]*>/g;
    let m;
    while ((m = tagRe.exec(line)) !== null) {
      if (m[0].startsWith('</')) openStack.pop();
      else openStack.push(m[0]);
    }
    const suffix = '</span>'.repeat(openStack.length);
    return `${prefix}${line || ' '}${suffix}`;
  });
}
