'use strict';

// 把 Typora 主题里的选择器映射到 Vditor 的 DOM。
// Typora 按 #write / .md-fences / .CodeMirror 组织结构，Vditor 则是
// .vditor-reset / .vditor-ir__preview / code.hljs，这里做一层文本替换。
// 同时把裸元素选择器（blockquote、h2、p…）收进 #vditor 作用域：
// 主题规则的特异性通常低于 Vditor 自带样式，不提升就会被覆盖。

const BOUNDARY = '(^|[\\s,>+~()])';

const ANCHOR = '\u0001vd-content\u0001';
const SCOPE = '#vditor .vditor-reset';

// Typora 编辑器界面自己的选择器，不要收进正文作用域
const UI_SELECTOR = /#typora|\.typora-|\.CodeMirror|\.cm-s-|\.vditor-|#top-titlebar|#file-library|#outline|#md-search|#md-notification|sidebar/i;

// 正文里出现的元素/主题类，命中才值得加作用域
const CONTENT_TOKENS =
  /(^|[\s,>+~.(\[])(h[1-6]|p|blockquote|ul|ol|li|dl|dt|dd|table|thead|tbody|tfoot|tr|th|td|caption|hr|a|img|mark|strong|b|em|i|u|s|del|ins|sub|sup|code|tt|kbd|pre|figure|figcaption|details|summary|input|br)(?![\w-])|\.md-[a-z][\w-]*|\.task-list(?![\w-])|\.footnote(?![\w-])|\.math(?![\w-])|\.mermaid(?![\w-])/i;

// GitHub 提示块：Typora 用 div.md-alert，Vditor 用 blockquote.callout[data-subtype]
const ALERT_MAP = [
  ['\\.md-alert\\.md-alert-note', 'blockquote.callout[data-subtype="NOTE"]'],
  ['\\.md-alert\\.md-alert-tip', 'blockquote.callout[data-subtype="TIP"]'],
  ['\\.md-alert\\.md-alert-important', 'blockquote.callout[data-subtype="IMPORTANT"]'],
  ['\\.md-alert\\.md-alert-warning', 'blockquote.callout[data-subtype="WARNING"]'],
  ['\\.md-alert\\.md-alert-caution', 'blockquote.callout[data-subtype="CAUTION"]'],
  ['\\.md-alert-text-note', 'blockquote.callout[data-subtype="NOTE"] .callout-info'],
  ['\\.md-alert-text-tip', 'blockquote.callout[data-subtype="TIP"] .callout-info'],
  ['\\.md-alert-text-important', 'blockquote.callout[data-subtype="IMPORTANT"] .callout-info'],
  ['\\.md-alert-text-warning', 'blockquote.callout[data-subtype="WARNING"] .callout-info'],
  ['\\.md-alert-text-caution', 'blockquote.callout[data-subtype="CAUTION"] .callout-info'],
  ['\\.md-alert-text', 'blockquote.callout .callout-info'],
  ['\\.md-alert', 'blockquote.callout'],
];

// Typora 代码块用 CodeMirror 的 .cm-* 类，Vditor 用的是 highlight.js 的 .hljs-*
const TOKEN_ALIASES = {
  'cm-keyword': ['hljs-keyword', 'hljs-doctag'],
  'cm-tag': ['hljs-tag', 'hljs-name'],
  'cm-attribute': ['hljs-attr', 'hljs-attribute'],
  'cm-property': ['hljs-property', 'hljs-attr'],
  'cm-def': ['hljs-title'],
  'cm-builtin': ['hljs-built_in'],
  'cm-qualifier': ['hljs-title'],
  'cm-header': ['hljs-section'],
  'cm-string': ['hljs-string'],
  'cm-string-2': ['hljs-regexp'],
  'cm-number': ['hljs-number'],
  'cm-atom': ['hljs-literal', 'hljs-symbol', 'hljs-bullet'],
  'cm-constant': ['hljs-literal'],
  'cm-type': ['hljs-type'],
  'cm-variable': ['hljs-variable', 'hljs-template-variable', 'hljs-params'],
  // 不要把 hljs-title 映射到 cm-defined：主题里它与 cm-type 同组，会盖掉 cm-def 的强调色，
  // 让函数名变成注释里的“类型色”，和 Typora 里函数名取强调色的效果不符。
  'cm-comment': ['hljs-comment', 'hljs-quote'],
  'cm-meta': ['hljs-meta', 'hljs-meta-keyword', 'hljs-doctag'],
  'cm-link': ['hljs-link'],
  'cm-operator': ['hljs-operator', 'hljs-punctuation'],
  'cm-bracket': ['hljs-punctuation'],
  'cm-quote': ['hljs-quote'],
  'cm-positive': ['hljs-addition'],
  'cm-negative': ['hljs-deletion'],
};

function replaceSelector(source, pattern, replacement) {
  return source.replace(new RegExp(BOUNDARY + pattern + '(?![\\w-])', 'g'), `$1${replacement}`);
}

function addTokenAliases(selector) {
  let out = selector;
  for (const [cls, aliases] of Object.entries(TOKEN_ALIASES)) {
    const pattern = new RegExp(BOUNDARY + '\\.' + cls + '(?![\\w-])', 'g');
    const alias = aliases.map((name) => `${ANCHOR} .${name}`).join(', ');
    // 复合选择器（如 .cm-comment.cm-doc-tag）的限定条件在 Vditor 里不存在，
    // 不能把其中一段拆成独立的 hljs 别名，否则会把整类标记都染成这一条的强调色
    out = out.replace(pattern, (match, lead, offset, whole) =>
      whole[offset + match.length] === '.' ? match : `${lead}.${cls}, ${alias}`
    );
  }
  return out;
}

function transformSelector(raw) {
  const selector = raw.trim();
  if (!selector) return raw;
  if (/^(html|body|:root)$/i.test(selector) || selector.startsWith('::')) return raw;
  // 主题里常见的全局 `*` 规则（如 prefers-reduced-motion 下的 transition-duration !important）
  // 留在全局会让 mermaid 的布局测量失真，图表被撑大后压缩成几像素的字，收进正文作用域。
  if (/^\*(?=$|[\s:>+~.,\[])/.test(selector)) return `${ANCHOR} ${selector}`;

  let out = selector;
  // 公式块在 Vditor 里也是 pre.vditor-ir__preview，只认内含 code 的真代码块
  out = replaceSelector(out, 'pre\\.md-fences', `${ANCHOR} pre.vditor-ir__preview:has(> code)`);
  out = replaceSelector(out, '\\.md-fences', `${ANCHOR} .vditor-ir__preview:has(> code)`);
  out = replaceSelector(out, '\\.md-task-list-item', `${ANCHOR} .vditor-task`);
  out = replaceSelector(out, '\\.task-list-item', `${ANCHOR} .vditor-task`);
  out = replaceSelector(out, '#write', ANCHOR);
  for (const [pattern, replacement] of ALERT_MAP) {
    out = replaceSelector(out, pattern, `${ANCHOR} ${replacement}`);
  }
  if (out.includes('.cm-')) out = addTokenAliases(out);

  if (!out.includes(ANCHOR) && !UI_SELECTOR.test(out) && CONTENT_TOKENS.test(out)) {
    out = `${ANCHOR} ${out}`;
  }
  return out;
}

function splitSelectors(prelude) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < prelude.length; i += 1) {
    const ch = prelude[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(prelude.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(prelude.slice(start));
  return parts.map(transformSelector).join(',');
}

function readBlock(text, start) {
  let depth = 1;
  let quote = null;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return text.length;
}

const NESTED_AT_RULES = new Set(['media', 'supports', 'layer', 'container', 'document', 'scope']);

function adaptBlock(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 2;
      out += text.slice(i, stop);
      i = stop;
      continue;
    }
    if (ch === '}' || ch === ';') {
      out += ch;
      i += 1;
      continue;
    }

    let j = i;
    let depth = 0;
    let quote = null;
    while (j < text.length) {
      const c = text[j];
      if (quote) {
        if (c === '\\') j += 1;
        else if (c === quote) quote = null;
        j += 1;
        continue;
      }
      if (c === '/' && text[j + 1] === '*') {
        const end = text.indexOf('*/', j + 2);
        j = end < 0 ? text.length : end + 2;
        continue;
      }
      if (c === '"' || c === "'") quote = c;
      else if (c === '(') depth += 1;
      else if (c === ')') depth = Math.max(0, depth - 1);
      else if (depth === 0 && (c === '{' || c === ';')) break;
      j += 1;
    }

    const prelude = text.slice(i, j);
    if (j >= text.length) {
      out += prelude;
      break;
    }
    if (text[j] === ';') {
      out += prelude + ';';
      i = j + 1;
      continue;
    }

    const close = readBlock(text, j + 1);
    const body = text.slice(j + 1, close);
    const head = prelude.trim();
    // 注释常紧贴在 @media/@supports 前面，会一起被算进 prelude，判断时要先剥掉
    const ruleHead = head.replace(/^(?:\/\*[\s\S]*?\*\/\s*)+/, '');
    if (ruleHead.startsWith('@')) {
      const name = (/^@([\w-]+)/.exec(ruleHead) || ['', ''])[1].toLowerCase();
      out += prelude + '{' + (NESTED_AT_RULES.has(name) ? adaptBlock(body) : body) + '}';
    } else if (head) {
      out += splitSelectors(prelude) + '{' + body + '}';
    } else {
      out += prelude + '{' + body + '}';
    }
    i = close + 1;
  }
  return out;
}

function adaptTyporaCss(css) {
  const source = String(css || '').replace(/^\uFEFF/, '');
  return adaptBlock(source).split(ANCHOR).join(SCOPE);
}

module.exports = { adaptTyporaCss };
