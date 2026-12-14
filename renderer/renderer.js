'use strict';

(() => {
  const api = window.api;
  const I18N = window.JianjiI18n;

  const el = {
    titleLabel: document.getElementById('title-label'),
    menuButtons: Array.from(document.querySelectorAll('.menubar-item')),
    menuPopup: document.getElementById('menu-popup'),
    findBar: document.getElementById('find-bar'),
    findInput: document.getElementById('find-input'),
    findCount: document.getElementById('find-count'),
    findPrev: document.getElementById('find-prev'),
    findNext: document.getElementById('find-next'),
    findCase: document.getElementById('find-case'),
    findClose: document.getElementById('find-close'),
    findReplaceRow: document.getElementById('find-replace-row'),
    replaceInput: document.getElementById('replace-input'),
    findReplace: document.getElementById('find-replace'),
    findReplaceAll: document.getElementById('find-replace-all'),
    draftBar: document.getElementById('draft-bar'),
    draftText: document.getElementById('draft-text'),
    draftRestore: document.getElementById('draft-restore'),
    draftDiscard: document.getElementById('draft-discard'),
    statusFile: document.getElementById('file-label'),
    docStats: document.getElementById('doc-stats'),
    autoSave: document.getElementById('autosave-toggle'),
    themeBtn: document.getElementById('theme-toggle'),
    themeStyleBtn: document.getElementById('theme-style-btn'),
    themePanel: document.getElementById('theme-panel'),
    themeList: document.getElementById('theme-list'),
    themeImport: document.getElementById('theme-import'),
    themeFolder: document.getElementById('theme-folder'),
    aboutPanel: document.getElementById('about-panel'),
    aboutVersion: document.getElementById('about-version'),
    aboutClose: document.getElementById('about-close'),
    updateCheck: document.getElementById('update-check'),
    updateStatus: document.getElementById('update-status'),
    settingsPanel: document.getElementById('settings-panel'),
    languageSelect: document.getElementById('language-select'),
    settingsClose: document.getElementById('settings-close'),
    toast: document.getElementById('toast'),
  };

  const PRESETS = [
    { id: 'default', name: '默认', meta: '内置', builtin: true },
    { id: 'paper', name: '纸卷', meta: '内置', builtin: true },
    { id: 'pine', name: '松烟', meta: '内置', builtin: true },
    { id: 'huaniao', name: '花鸟', meta: '内置', builtin: true },
  ];

  // 随安装包分发的完整 Typora 主题，走导入主题的同一套解析流程
  const BUILTIN_CUSTOM = new Set(['huaniao']);

  const CUSTOM_VARS = [
    '--bg', '--fg', '--status-bg', '--status-fg', '--border', '--hover',
    '--quote-bg', '--code-bg', '--code-block-bg', '--th-bg', '--selection',
    '--scroll-thumb', '--scroll-thumb-hover', '--accent',
    '--theme-content-font', '--theme-mono-font',
  ];

  // Vditor 自己的面板/工具栏变量，编辑器外层同样跟随导入主题
  const VDITOR_SKIN_VARS = [
    '--panel-background-color', '--textarea-background-color', '--textarea-text-color',
    '--toolbar-background-color', '--toolbar-icon-color', '--toolbar-icon-hover-color',
    '--border-color', '--second-color', '--blockquote-border-color', '--blockquote-text-color',
  ];

  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* 存储不可用时忽略 */
      }
    },
  };

  function detectLanguage() {
    const raw = String(navigator.language || 'zh-CN').toLowerCase();
    if (raw.startsWith('zh')) return 'zh_CN';
    if (raw.startsWith('es')) return 'es_ES';
    if (raw.startsWith('fr')) return 'fr_FR';
    if (raw.startsWith('de')) return 'de_DE';
    if (raw.startsWith('ja')) return 'ja_JP';
    return 'en_US';
  }

  const storedLang = store.get('language', null);
  const initialLang = storedLang && I18N[storedLang] ? storedLang : detectLanguage();

  const state = {
    vditor: null,
    cdn: null,
    ready: false,
    filePath: null,
    dirty: false,
    lang: initialLang,
    version: '',
    autoSave: store.get('autoSave', true),
    theme: store.get('theme', 'light'),
    style: store.get('themeStyle', 'default'),
    custom: false,
    themeFontBase: null,
    headingLevels: null,
    themeSheet: null,
    darkSheet: null,
    headingSheet: null,
    outlineCleanup: null,
    customSurface: null,
    customPaletteText: '',
    autosaveTimer: null,
    saving: false,
    pendingDraft: null,
    draftTimer: null,
    docLength: 0,
  };

  // 主题字体按语言补齐字形：保留主题原有的西文/CJK 气质，只换掉目标语言缺字的部分。
  const FONT_JA_SERIF = ['"Yu Mincho"', '"YuMincho"', '"Hiragino Mincho ProN"', '"Noto Serif JP"', '"MS PMincho"', '"Yu Gothic UI"', '"Yu Gothic"', 'Meiryo', '"MS PGothic"'];
  const FONT_JA_SANS = ['"Yu Gothic UI"', '"Yu Gothic"', 'Meiryo', '"Hiragino Kaku Gothic ProN"', '"Noto Sans JP"', '"MS PGothic"'];
  const FONT_LATIN_SERIF = ['"Palatino Linotype"', '"Book Antiqua"', 'Georgia', '"Times New Roman"'];
  const FONT_LATIN_SANS = ['"Segoe UI Variable"', '"Segoe UI"', 'system-ui', '"Helvetica Neue"', 'Arial'];
  const FONT_CJK_ZH = /(kaiti|楷体|songti|stsong|simsun|宋体|yahei|雅黑|pingfang|heiti|黑体|fangsong|仿宋|source han (serif|sans) sc|noto (serif|sans) (sc|cjk sc))/i;
  const FONT_CJK_JA = /(yu ?mincho|yu ?gothic|hiragino|meiryo|ms pmincho|ms pgothic|source han (serif|sans) jp|noto (serif|sans) jp|ipaex|takao)/i;

  function splitFontFamilies(stack) {
    const families = [];
    let current = '';
    let quote = '';
    for (const ch of String(stack || '')) {
      if (quote) {
        current += ch;
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
        current += ch;
      } else if (ch === ',') {
        if (current.trim()) families.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    if (current.trim()) families.push(current.trim());
    return families;
  }

  function fontRole(stack) {
    const families = splitFontFamilies(stack);
    const last = (families[families.length - 1] || '').replace(/["']/g, '').trim().toLowerCase();
    if (last === 'serif') return 'serif';
    if (last === 'sans-serif') return 'sans';
    return /(serif|georgia|palatino|book antiqua|times|mincho|songti|stsong|simsun|kaiti|宋|楷)/i.test(stack) ? 'serif' : 'sans';
  }

  function adaptFontStack(stack, lang) {
    if (!stack || lang === 'zh_CN') return stack;
    const families = splitFontFamilies(stack);
    if (!families.length) return stack;
    const role = fontRole(stack);
    if (lang === 'ja_JP') {
      if (families.some((family) => FONT_CJK_JA.test(family))) return stack;
      const japanese = role === 'serif' ? FONT_JA_SERIF : FONT_JA_SANS;
      let index = families.findIndex((family) => FONT_CJK_ZH.test(family));
      if (index < 0) {
        const last = (families[families.length - 1] || '').replace(/["']/g, '').toLowerCase();
        index = last === 'serif' || last === 'sans-serif' ? families.length - 1 : families.length;
      }
      families.splice(index, 0, ...japanese);
      return families.join(', ');
    }
    const first = (families[0] || '').replace(/["']/g, '').trim().toLowerCase();
    if (!FONT_CJK_ZH.test(first) && !/^(serif|sans-serif|system-ui|ui-serif|ui-sans-serif|monospace)$/.test(first)) {
      return stack;
    }
    const latin = role === 'serif' ? FONT_LATIN_SERIF : FONT_LATIN_SANS;
    return [...latin, ...families].join(', ');
  }

  const MIME_EXT = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'image/svg+xml': '.svg',
    'image/bmp': '.bmp',
  };

  // ---------- 工具函数 ----------

  function basename(p) {
    return p ? p.split(/[\\/]/).pop() : '';
  }

  function dirname(p) {
    return p ? p.replace(/[\\/][^\\/]*$/, '') : '';
  }

  function safeName(name) {
    return String(name || '').replace(/[\\/:*?"<>|]/g, '-').trim() || t('未命名');
  }

  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, (ch) => {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function toBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function extFromName(name) {
    const match = /\.([a-z0-9]+)$/i.exec(name || '');
    return match ? `.${match[1].toLowerCase()}` : '';
  }

  let toastTimer = null;
  function toast(message, ms = 2200) {
    el.toast.textContent = message;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), ms);
  }

  function t(key, params) {
    const pack = I18N[state.lang] || I18N.zh_CN;
    let text = state.lang === 'zh_CN'
      ? key
      : (pack.messages && pack.messages[key]) || I18N.en_US.messages[key] || key;
    if (params) {
      for (const [name, value] of Object.entries(params)) {
        text = text.split(`{${name}}`).join(String(value));
      }
    }
    return text;
  }

  function updateThemeButton() {
    el.themeBtn.textContent = state.theme === 'dark' ? t('浅色') : t('深色');
    el.themeBtn.title = t('切换深浅主题');
  }

  function updateDraftBarText() {
    const draft = state.pendingDraft;
    const time = draft ? draftTime(draft.savedAt) : '';
    el.draftText.textContent = time
      ? t('发现未保存的草稿（{time}）', { time })
      : t('发现未保存的草稿');
  }

  function applyLanguage() {
    const pack = I18N[state.lang] || I18N.zh_CN;
    document.documentElement.lang = pack.htmlLang;
    document.querySelectorAll('[data-i18n]').forEach((node) => {
      node.textContent = t(node.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-title]').forEach((node) => {
      node.title = t(node.dataset.i18nTitle);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((node) => {
      node.placeholder = t(node.dataset.i18nPlaceholder);
    });
    document.querySelectorAll('[data-i18n-aria]').forEach((node) => {
      node.setAttribute('aria-label', t(node.dataset.i18nAria));
    });

    updateTitle();
    updateStats();
    updateThemeButton();
    if (!el.draftBar.hidden) updateDraftBarText();
    if (state.version) el.aboutVersion.textContent = t('版本 {version}', { version: state.version });
    if (!el.themePanel.hidden && themeCache) renderThemeRows(themeCache);
    if (!el.aboutPanel.hidden && updateState) renderUpdateStatus();
    applyThemeFontLanguage();
    el.languageSelect.value = state.lang;
    closeMenubar();
    if (ctxMenu) {
      ctxMenu.remove();
      ctxMenu = null;
    }
  }

  // ---------- 界面状态 ----------

  function updateTitle() {
    const name = state.filePath ? basename(state.filePath) : t('未命名');
    document.title = `${state.dirty ? '● ' : ''}${name} — ${t('简记')}`;
    el.titleLabel.textContent = name;
    el.titleLabel.title = state.filePath || t('文件尚未保存');
    el.titleLabel.classList.toggle('dirty', state.dirty);
    el.statusFile.textContent = name;
    el.statusFile.title = state.filePath || t('文件尚未保存');
    el.statusFile.classList.toggle('dirty', state.dirty);
  }

  let statsTimer = null;

  function scheduleStats() {
    clearTimeout(statsTimer);
    statsTimer = setTimeout(updateStats, 150);
  }

  function updateStats() {
    if (!state.vditor) return;
    const text = state.vditor.getValue();
    state.docLength = text.length;
    const chars = text.replace(/\s/g, '').length;
    const lines = text ? text.split('\n').length : 0;
    el.docStats.textContent = chars ? t('{chars} 字 · {lines} 行', { chars, lines }) : '';
  }

  function focusStart() {
    const scroller = document.querySelector('.vditor-ir .vditor-reset');
    if (!scroller) return;
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(scroller);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    scroller.scrollTop = 0;
  }

  function setDirty(dirty) {
    state.dirty = !!dirty;
    api.setDirty(state.dirty);
    updateTitle();
  }

  // 窗口右上角的系统按钮由主进程绘制，颜色要从当前主题变量里实时取
  function currentChrome() {
    const styles = getComputedStyle(document.body);
    const bg = parseCssColor(styles.getPropertyValue('--status-bg')) || parseColor(styles.backgroundColor);
    const fg = parseCssColor(styles.getPropertyValue('--status-fg')) || parseColor(styles.color);
    if (!bg || !fg) return null;
    return { bg: toHex(bg), symbol: toHex(fg) };
  }

  function syncMenuState() {
    api.uiState({ theme: state.theme, autoSave: state.autoSave, chrome: currentChrome(), lang: state.lang });
  }

  function applyTheme() {
    const dark = state.theme === 'dark';
    document.body.classList.toggle('theme-dark', dark);
    updateThemeButton();
    if (state.custom && state.customSurface) {
      // 导入主题和当前深浅不一致时，用亮度反转的底色/文字色重算状态栏、工具栏配色
      const themeDark = luminance(state.customSurface.bg) < 0.45;
      const surface =
        themeDark === dark
          ? state.customSurface
          : {
              bg: darkCounterpart(state.customSurface.bg),
              fg: darkCounterpart(state.customSurface.fg),
            };
      applyCustomPalette(state.customPaletteText, surface);
    }
    if (state.vditor) {
      try {
        state.vditor.setTheme(dark ? 'dark' : 'classic');
      } catch {
        /* 编辑器尚未就绪时忽略 */
      }
    }
    if (state.cdn && window.Vditor && typeof window.Vditor.setContentTheme === 'function') {
      try {
        window.Vditor.setContentTheme(dark ? 'dark' : 'light', `${state.cdn}/dist/css/content-theme`);
      } catch {
        /* 内容主题加载失败时保持默认样式 */
      }
    }
    store.set('theme', state.theme);
    syncMenuState();
    scheduleMermaidRepair();
  }

  function setTheme(theme) {
    state.theme = theme === 'dark' ? 'dark' : 'light';
    if (state.custom && state.style) store.set(`customThemeMode:${state.style}`, state.theme);
    applyTheme();
  }

  // ---------- 外观主题 ----------

  const isPreset = (id) => id === 'paper' || id === 'pine';

  function parseColor(value) {
    const match = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/i.exec(
      String(value || '').trim()
    );
    if (!match) return null;
    return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])];
  }

  function parseCssColor(value) {
    const text = String(value || '').trim();
    const hex = /^#([0-9a-f]{3,8})$/i.exec(text);
    if (hex) {
      let body = hex[1];
      if (body.length === 3 || body.length === 4) {
        body = body
          .slice(0, 3)
          .split('')
          .map((ch) => ch + ch)
          .join('');
      }
      if (body.length < 6) return null;
      const alpha = body.length >= 8 ? parseInt(body.slice(6, 8), 16) / 255 : 1;
      return [
        parseInt(body.slice(0, 2), 16),
        parseInt(body.slice(2, 4), 16),
        parseInt(body.slice(4, 6), 16),
        alpha,
      ];
    }
    return parseColor(text);
  }

  function toHex(color) {
    return (
      '#' +
      color
        .slice(0, 3)
        .map((value) => Math.round(Math.max(0, Math.min(255, value))).toString(16).padStart(2, '0'))
        .join('')
    );
  }

  function mix(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  function rgbToHsl(color) {
    const r = color[0] / 255;
    const g = color[1] / 255;
    const b = color[2] / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l, color[3]];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
    return [h, s, l, color[3]];
  }

  function hslToRgb([h, s, l, a]) {
    const channel = (n) => {
      const k = (n + h * 12) % 12;
      const value = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(value * 255);
    };
    return [channel(0), channel(8), channel(4), a];
  }

  // 浅色主题没有深色版本时，按亮度反转合成一套：底色压暗、文字提亮、色相保留
  function darkCounterpart(color) {
    const [h, s, l, a] = rgbToHsl(color);
    if (l >= 0.5) return hslToRgb([h, s * 0.75, 0.055 + (1 - l) * 0.5, a]);
    return hslToRgb([h, s, Math.min(0.95, Math.max(0.6, 1 - l)), a]);
  }

  function luminance(color) {
    const channel = (value) => {
      const v = value / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(color[0]) + 0.7152 * channel(color[1]) + 0.0722 * channel(color[2]);
  }

  function contrastRatio(a, b) {
    const l1 = luminance(a) + 0.05;
    const l2 = luminance(b) + 0.05;
    return Math.max(l1, l2) / Math.min(l1, l2);
  }

  function extractAccent(cssText) {
    const vars = collectCssVars(cssText);
    const themed = pickCssVar(vars, [
      'a-color',
      'link-color',
      'accent-color',
      'accent',
      'primary-color',
      'primary',
      'brand-color',
      'theme-color',
      'link',
    ]);
    if (themed) return themed;
    for (const [name, raw] of vars) {
      if (!/(accent|primary|brand|theme|link)/.test(name)) continue;
      const color = parseCssColor(raw);
      if (color && color[3] > 0.5) return color;
    }
    let last = null;
    const linkPattern = /(?:^|[\s,}])a(?:\s*,[^{}]*|:[^{\s,{}]*)?\s*\{[^}]*?color\s*:\s*([^;}]+)/gi;
    let match;
    while ((match = linkPattern.exec(cssText))) {
      const color = parseCssColor(match[1]);
      if (color && color[3] > 0.5) last = color;
    }
    return last;
  }

  // 按用户偏好/打印条件切换的配色不代表当前实际外观，取色前先摘掉；
  // @media screen 在应用里始终成立，深色主题常把覆盖写在这里，需要保留
  function stripConditionalBlocks(cssText) {
    cssText = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
    let out = '';
    let index = 0;
    for (;;) {
      const atMedia = cssText.indexOf('@media', index);
      const atSupports = cssText.indexOf('@supports', index);
      const candidates = [atMedia, atSupports].filter((pos) => pos >= 0);
      if (!candidates.length) {
        out += cssText.slice(index);
        break;
      }
      const start = Math.min(...candidates);
      out += cssText.slice(index, start);
      const open = cssText.indexOf('{', start);
      if (open < 0) break;
      let depth = 0;
      let cursor = open;
      for (; cursor < cssText.length; cursor += 1) {
        if (cssText[cursor] === '{') depth += 1;
        else if (cssText[cursor] === '}') {
          depth -= 1;
          if (depth === 0) {
            cursor += 1;
            break;
          }
        }
      }
      const prelude = cssText.slice(start, open);
      const ambientScreen = /^@media\s+(?:only\s+)?(?:screen|all)\s*$/i.test(prelude.trim());
      if (start === atMedia && ambientScreen) out += cssText.slice(open + 1, cursor - 1);
      index = cursor;
    }
    return out;
  }

  // 同名变量后声明覆盖先声明，必须取最后一个
  function collectCssVars(cssText) {
    const vars = new Map();
    const pattern = /--([\w-]+)\s*:\s*([^;{}]+);/g;
    let match;
    while ((match = pattern.exec(cssText))) vars.set(match[1].toLowerCase(), match[2].trim());
    return vars;
  }

  function firstColorToken(raw) {
    const token = /#[0-9a-f]{3,8}\b|rgba?\([^()]*\)|\b(?:white|black)\b/i.exec(raw || '');
    return token ? parseCssColor(token[0]) : null;
  }

  function pickCssVar(vars, names) {
    for (const name of names) {
      let raw = vars.get(name);
      if (!raw) continue;
      for (let depth = 0; depth < 4; depth += 1) {
        const ref = /^var\(\s*--([\w-]+)/.exec(raw);
        if (!ref) break;
        const next = vars.get(ref[1].toLowerCase());
        if (!next) break;
        raw = next;
      }
      const color = parseCssColor(raw) || firstColorToken(raw);
      if (color && color[3] > 0.5) return color;
    }
    return null;
  }

  function resolveCssVars(raw, vars, depth = 0) {
    if (depth > 5 || !raw || !raw.includes('var(')) return raw;
    const next = raw.replace(/var\(\s*--([\w-]+)\s*(?:,\s*([^()]*))?\)/g, (_match, name, fallback) => {
      return vars.get(name.toLowerCase()) || fallback || '';
    });
    return resolveCssVars(next, vars, depth + 1);
  }

  // 主题常把正文/等宽字体写在 body、code、pre 等全局选择器上，Vditor 自带的字体规则会把它盖掉
  function readLastFontFamily(cssText, selectorPattern) {
    const rulePattern = /([^{}]+)\{([^}]*)\}/g;
    let found = null;
    let match;
    while ((match = rulePattern.exec(cssText))) {
      // 只看各选择器最后一个复合选择器：`#write p code` 是行内代码的字体，不能当作正文声明；
      // 伪元素上的 font-family 只作用于提示条之类的装饰，也不参与判断
      const hit = match[1].split(',').some((part) => {
        if (/::[-\w]+/.test(part)) return false;
        const last = (part.trim().split(/[\s>+~]+/).pop() || '').replace(/:not\([^)]*\)/g, '');
        return selectorPattern.test(last);
      });
      if (!hit) continue;
      const decl = /(?:^|[;\s{])font-family\s*:\s*([^;}]+)/i.exec(match[2]);
      if (decl) found = decl[1].trim();
    }
    return found;
  }

  function applyThemeFonts(cssText, vars) {
    const content = readLastFontFamily(cssText, /(^|[\s,>+~(])(html|body|#write)(?![\w-])/i);
    const mono = readLastFontFamily(cssText, /(^|[\s,>+~(])(code|tt|kbd|pre|\.md-fences)(?![\w-])/i);
    const resolvedContent = content
      ? resolveCssVars(content, vars).replace(/!important\s*$/i, '').trim()
      : null;
    const resolvedMono = mono
      ? resolveCssVars(mono, vars).replace(/!important\s*$/i, '').trim()
      : null;
    const apply = (cls, name, raw) => {
      if (!raw) {
        document.body.classList.remove(cls);
        document.body.style.removeProperty(name);
        return;
      }
      document.body.classList.add(cls);
      document.body.style.setProperty(name, raw);
    };
    state.themeFontBase = resolvedContent;
    apply('theme-font-body', '--theme-content-font', resolvedContent ? adaptFontStack(resolvedContent, state.lang) : null);
    apply('theme-font-mono', '--theme-mono-font', resolvedMono);
  }

  function applyThemeFontLanguage() {
    if (!state.custom) return;
    if (state.themeFontBase) {
      document.body.style.setProperty('--theme-content-font', adaptFontStack(state.themeFontBase, state.lang));
    }
    if (state.headingLevels) {
      applyHeadingSheet(headingSheetCss(state.headingLevels, state.lang));
    }
  }

  // 主题常把标题规格写在全局 h1..h6 上，编辑器自己的标题规则更具体会盖掉，这里单独补一层
  function readHeadingStyles(cssText, vars) {
    const headingProps = ['font-size', 'font-weight', 'font-family', 'line-height', 'letter-spacing'];
    const levels = new Map();
    const rulePattern = /([^{}]+)\{([^}]*)\}/g;
    let match;
    while ((match = rulePattern.exec(cssText))) {
      const selectors = match[1].split(',').map((part) => part.trim());
      if (!selectors.length || !selectors.every((sel) => /^h[1-6]$/i.test(sel))) continue;
      const decls = {};
      for (const raw of match[2].split(';')) {
        const colon = raw.indexOf(':');
        if (colon < 0) continue;
        const prop = raw.slice(0, colon).trim().toLowerCase();
        const value = raw.slice(colon + 1).replace(/!important/gi, '').trim();
        if (value && headingProps.includes(prop)) decls[prop] = resolveCssVars(value, vars);
      }
      for (const sel of selectors) {
        const level = Number(sel[1]);
        const bucket = levels.get(level) || {};
        Object.assign(bucket, decls);
        levels.set(level, bucket);
      }
    }
    return levels;
  }

  function headingSheetCss(levels, lang = state.lang) {
    let css = '';
    for (const [level, props] of levels) {
      const decls = Object.entries(props)
        .map(([prop, value]) => `${prop}: ${prop === 'font-family' ? adaptFontStack(value, lang) : value};`)
        .join(' ');
      if (decls) css += `body.theme-custom #vditor .vditor-reset h${level} { ${decls} }\n`;
    }
    return css;
  }

  function applyHeadingSheet(cssText) {
    if (state.headingSheet) {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== state.headingSheet);
      state.headingSheet = null;
    }
    if (!cssText.trim()) return;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(cssText);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    state.headingSheet = sheet;
  }

  // Typora 主题基本都在 :root/body 上定义 --bg-color / --text-color，直接读文本比等样式生效更可靠
  function readThemeSurfaceFromCss(cssText) {
    const vars = collectCssVars(cssText);
    const lastRuleColor = (property) => {
      const rulePattern = /([^{}]+)\{([^}]*)\}/g;
      let match;
      let found = null;
      while ((match = rulePattern.exec(cssText))) {
        const selector = match[1];
        if (!/(^|[\s,>+~(])(html|body|:root|#write)(?![\w-])/i.test(selector)) continue;
        const decl = new RegExp(`(?:^|[\\s;{])${property}\\s*:\\s*([^;}]+)`, 'i').exec(match[2]);
        if (!decl) continue;
        const color = parseCssColor(decl[1]) || firstColorToken(decl[1]);
        if (color && color[3] > 0.5) found = color;
      }
      return found;
    };
    const bg =
      pickCssVar(vars, ['bg-color', 'background-color', 'main-bg', 'theme-bg', 'base-bg', 'bg']) ||
      lastRuleColor('background(?:-color)?');
    const fg =
      pickCssVar(vars, ['text-color', 'main-color', 'theme-color', 'base-color', 'fg', 'text']) ||
      lastRuleColor('color');
    if (!bg && !fg) return null;
    return { bg, fg };
  }

  function readThemeSurface() {
    const reset = document.querySelector('#vditor .vditor-ir .vditor-reset');
    const content = document.querySelector('#vditor .vditor-content');
    const backgrounds = [];
    for (const el of [document.body, reset, content]) {
      if (!el) continue;
      const color = parseColor(getComputedStyle(el).backgroundColor);
      if (color && color[3] > 0.5) backgrounds.push(color);
    }
    const isWhite = (color) => color[0] >= 250 && color[1] >= 250 && color[2] >= 250;
    const bg = backgrounds.find((color) => !isWhite(color)) || backgrounds[0] || [255, 255, 255, 1];
    const fg = parseColor(getComputedStyle(document.body).color) || [31, 35, 40, 1];
    return { bg, fg };
  }

  function applyCustomPalette(cssText, surface) {
    const { bg, fg } = surface;
    const dark = luminance(bg) < 0.45;
    const themeVars = collectCssVars(cssText);
    document.body.classList.toggle('theme-dark', dark);

    const tint = (color, alpha) =>
      `rgba(${Math.round(color[0])}, ${Math.round(color[1])}, ${Math.round(color[2])}, ${alpha})`;
    const set = (name, value) => document.body.style.setProperty(name, value);

    const statusBg = mix(bg, fg, 0.06);
    const statusFg = mix(fg, bg, dark ? 0.32 : 0.28);

    set('--bg', toHex(bg));
    set('--fg', toHex(fg));
    set('--status-bg', toHex(statusBg));
    set('--status-fg', toHex(statusFg));
    set('--border', toHex(mix(bg, fg, 0.12)));
    set('--hover', tint(fg, dark ? 0.1 : 0.08));
    // 主题明确定义了代码底色（如花鸟的 --code-bg-color）就沿用，合成深色时再反转
    let themeCodeBg = pickCssVar(themeVars, ['code-bg-color', 'code-block-bg', 'fence-bg', 'code-bg']);
    if (themeCodeBg && dark) themeCodeBg = darkCounterpart(themeCodeBg);
    set('--code-bg', themeCodeBg ? toHex(themeCodeBg) : tint(fg, dark ? 0.14 : 0.12));
    set('--code-block-bg', themeCodeBg ? toHex(themeCodeBg) : toHex(mix(bg, fg, dark ? 0.08 : 0.04)));
    set('--th-bg', toHex(mix(bg, fg, 0.06)));
    set('--scroll-thumb', toHex(mix(bg, fg, 0.2)));
    set('--scroll-thumb-hover', toHex(mix(bg, fg, 0.3)));

    let accent = extractAccent(cssText);
    if (dark && accent) accent = darkCounterpart(accent);
    if (accent && contrastRatio(accent, bg) < 2.2) accent = null;
    if (!accent) {
      const current = parseCssColor(getComputedStyle(document.body).getPropertyValue('--accent'));
      accent = current || [9, 105, 218];
    }
    set('--accent', toHex(accent));
    set('--quote-bg', tint(accent, 0.07));
    set('--selection', tint(accent, 0.24));

    applyVditorSkin({ bg, fg, dark, accent, statusBg, statusFg });
    return dark;
  }

  // Vditor 的工具栏、边框、引用等用自己的一套变量，不桥接的话深色主题下会露出浅色默认值
  function applyVditorSkin({ bg, fg, dark, accent, statusBg, statusFg }) {
    const skin = document.querySelector('#vditor.vditor, #vditor > .vditor');
    if (!skin) return;
    const tint = (alpha) => `rgba(${Math.round(fg[0])}, ${Math.round(fg[1])}, ${Math.round(fg[2])}, ${alpha})`;
    const vars = {
      '--panel-background-color': toHex(bg),
      '--textarea-background-color': toHex(bg),
      '--textarea-text-color': toHex(fg),
      '--toolbar-background-color': toHex(statusBg),
      '--toolbar-icon-color': toHex(statusFg),
      '--toolbar-icon-hover-color': toHex(accent),
      '--border-color': toHex(mix(bg, fg, 0.12)),
      '--second-color': tint(dark ? 0.4 : 0.45),
      '--blockquote-border-color': toHex(mix(bg, fg, 0.25)),
      '--blockquote-text-color': toHex(mix(fg, bg, 0.15)),
    };
    for (const [name, value] of Object.entries(vars)) skin.style.setProperty(name, value);
  }

  function detectCodeFallbacks() {
    // 兜底类本身会改写底色/内边距，先摘掉再测量，否则检测结果会在开/关之间来回跳
    document.body.classList.remove(
      'theme-code-fallback',
      'theme-fence-tight',
      'theme-inline-fallback',
      'theme-task-fallback'
    );
    // 行内代码在 IR 里也可能包一层 preview，优先取真正的代码块
    const previews = Array.from(document.querySelectorAll('#vditor .vditor-ir__preview'));
    const preview = previews.find((node) => node.querySelector('code[class*="language-"]')) || previews[0];
    if (preview) {
      const previewStyle = getComputedStyle(preview);
      const bg = parseColor(previewStyle.backgroundColor);
      const codeEl = preview.querySelector('code');
      const codeStyle = codeEl && getComputedStyle(codeEl);
      // 主题自带的代码块底色和 Vditor 的代码配色可能不搭（如深色文字配色配白底），对比度过低就换成调色板里的底色
      const fg = parseColor((codeStyle || previewStyle).color);
      const lowContrast = !!(bg && bg[3] > 0.5 && fg && fg[3] > 0.5 && contrastRatio(bg, fg) < 2.6);
      document.body.classList.toggle('theme-code-fallback', !bg || bg[3] < 0.05 || lowContrast);

      const code = codeEl;
      const padX = parseFloat(previewStyle.paddingLeft) + (codeStyle ? parseFloat(codeStyle.paddingLeft) : 0);
      const padY = parseFloat(previewStyle.paddingTop) + (codeStyle ? parseFloat(codeStyle.paddingTop) : 0);
      document.body.classList.toggle('theme-fence-tight', padX < 12 || padY < 6);
    } else {
      document.body.classList.remove('theme-code-fallback', 'theme-fence-tight');
    }
    const inlineCode = document.querySelector('#vditor .vditor-reset code:not(.hljs)');
    if (inlineCode) {
      const bg = parseColor(getComputedStyle(inlineCode).backgroundColor);
      document.body.classList.toggle('theme-inline-fallback', !bg || bg[3] < 0.05);
    } else {
      document.body.classList.remove('theme-inline-fallback');
    }

    // 有些主题把原生复选框藏起来、改用 Typora 专属类名画图标，这里退回原生复选框
    const taskInput = document.querySelector('#vditor .vditor-task > input[type="checkbox"]');
    if (taskInput) {
      const style = getComputedStyle(taskInput);
      const hidden =
        Number(style.opacity) < 0.1 ||
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        parseFloat(style.width) < 8;
      document.body.classList.toggle('theme-task-fallback', hidden);
    } else {
      document.body.classList.remove('theme-task-fallback');
    }
  }

  // 部分 Typora 主题用 .md-fences::before 显示语言名（content: attr(lang)），
  // Vditor 的代码块没有 lang 属性，这里从 code.language-* 补上。
  function syncFenceLangs() {
    for (const pre of document.querySelectorAll('#vditor .vditor-ir__preview')) {
      if (pre.hasAttribute('lang')) continue;
      const code = pre.querySelector('code[class*="language-"]');
      const lang = code && (/(?:^|\s)language-([\w+#.-]+)/.exec(code.className) || [])[1];
      if (lang && lang !== 'mermaid') pre.setAttribute('lang', lang);
    }
  }

  let fallbackTimers = [];
  function scheduleFallbackCheck() {
    for (const timer of fallbackTimers) clearTimeout(timer);
    if (state.docLength > 80000) return;
    // 换主题时正文可能还没渲染出来，过一会儿再补一轮
    fallbackTimers = [400, 1400, 3000].map((delay) =>
      setTimeout(() => {
        syncFenceLangs();
        if (state.custom) detectCodeFallbacks();
      }, delay)
    );
  }

  // Vditor 首次渲染图表时若正文还没排好版，mermaid 的布局会被撑大十几倍，
  // 再等比压回容器后文字只剩几像素。等渲染稳定后按原码重画一遍。
  const MERMAID_MIN_SCALE = 0.6;

  async function repairMermaid() {
    if (!window.mermaid || typeof window.mermaid.render !== 'function') return;
    const hosts = document.querySelectorAll('#vditor div.language-mermaid[data-processed="true"]');
    for (const host of hosts) {
      const svg = host.querySelector('svg');
      const node = host.closest('.vditor-ir__node');
      const codeEl = node && node.querySelector('code.language-mermaid');
      const code = codeEl ? codeEl.textContent : '';
      if (!svg || !code.trim()) continue;
      const viewBox = svg.viewBox && svg.viewBox.baseVal;
      const shown = svg.getBoundingClientRect().width;
      if (!viewBox || !viewBox.width || !shown) continue;
      if (shown / viewBox.width >= MERMAID_MIN_SCALE) continue;
      try {
        const id = `mermaidR${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        const rendered = await window.mermaid.render(id, code);
        host.innerHTML = rendered.svg;
      } catch {
        /* 重画失败时保留原图 */
      }
    }
  }

  function scheduleMermaidRepair() {
    for (const delay of [300, 900, 1800, 3000]) {
      setTimeout(() => {
        if (state.ready) repairMermaid();
      }, delay);
    }
  }

  // 把主题 CSS 里的相对路径改写成主题目录的绝对地址，图片/字体才能加载
  function rewriteCssUrls(cssText, baseUrl) {
    return cssText.replace(/url\(\s*(?:(["'])(.*?)\1|([^)'"]*))\s*\)/gi, (all, quote, quoted, bare) => {
      const value = (quoted ?? bare ?? '').trim();
      if (!value || /^(data:|https?:|app:|#|\/\/)/i.test(value)) return all;
      try {
        return `url("${new URL(value, baseUrl).href}")`;
      } catch {
        return all;
      }
    });
  }

  // 递归内联 @import，避免构造样式表不支持远程/相对导入
  async function loadThemeCss(id, raw = false) {
    const seen = new Set();
    const withRaw = (url) => (raw ? `${url}${url.includes('?') ? '&' : '?'}raw=1` : url);
    async function load(url, depth) {
      if (depth > 3 || seen.has(url)) return '';
      seen.add(url);
      const response = await fetch(withRaw(url), { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const cssText = await response.text();
      const imports = [];
      const own = cssText.replace(
        /@import\s+(?:url\(\s*)?(["']?)([^"')\s;]+)\1\s*\)?\s*([^;]*);/gi,
        (match, quote, href, media) => {
          if (/^(data:|https?:|app:|\/\/)/i.test(href)) return '';
          imports.push({ href, media: media.trim() });
          return '';
        }
      );
      let head = '';
      for (const item of imports) {
        let sub = '';
        try {
          sub = await load(new URL(item.href, url).href, depth + 1);
        } catch {
          sub = '';
        }
        if (!sub) continue;
        head += item.media ? `@media ${item.media} {\n${sub}\n}\n` : `${sub}\n`;
      }
      return head + rewriteCssUrls(own, url);
    }
    return load(`app://local/__themes/${encodeURIComponent(id)}/theme.css`, 0);
  }

  // 构造样式表同步生效，且天然排在所有 <link> 之后，不用再和 Vditor 抢位置
  function adoptThemeSheet(cssText) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(cssText);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    state.themeSheet = sheet;
  }

  // 只反转 :root/html/body 上定义的颜色变量，局部变量（引用 var() 的）保持原样
  function buildDarkVarCss(cssText, selector) {
    const decls = [];
    const seen = new Set();
    const rulePattern = /([^{}]+)\{([^}]*)\}/g;
    let match;
    while ((match = rulePattern.exec(cssText))) {
      const ruleSelector = match[1].replace(/\/\*[\s\S]*?\*\//g, '').trim();
      if (!/^:root$|^html$|^body$/i.test(ruleSelector)) continue;
      for (const raw of match[2].split(';')) {
        const colon = raw.indexOf(':');
        if (colon < 0) continue;
        const name = raw.slice(0, colon).trim();
        if (!name.startsWith('--')) continue;
        const color = parseCssColor(raw.slice(colon + 1));
        if (!color || color[3] < 0.8) continue;
        if (/(^|-)(mark|highlight)(-|$)/i.test(name)) continue;
        const next = darkCounterpart(color);
        // 同名变量后声明覆盖先声明，最终输出时只保留最后一个
        const value = `${name}: ${toHex(next)};`;
        if (seen.has(name)) {
          const at = decls.findIndex((item) => item.startsWith(`${name}:`));
          if (at >= 0) decls[at] = value;
        } else {
          seen.add(name);
          decls.push(value);
        }
      }
    }
    if (!decls.length) return '';
    const dark = selector.includes('theme-dark') && !selector.includes('not');
    return `${selector} {\n  color-scheme: ${dark ? 'dark' : 'light'};\n  ${decls.join('\n  ')}\n}\n`;
  }

  function applyDarkSheet(cssText) {
    if (state.darkSheet) {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== state.darkSheet);
      state.darkSheet = null;
    }
    if (!cssText || !cssText.trim()) return;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(cssText);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    state.darkSheet = sheet;
  }

  function clearCustomTheme() {
    if (state.themeSheet) {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== state.themeSheet);
      state.themeSheet = null;
    }
    if (state.darkSheet) {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== state.darkSheet);
      state.darkSheet = null;
    }
    state.customSurface = null;
    state.customPaletteText = '';
    if (state.headingSheet) {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== state.headingSheet);
      state.headingSheet = null;
    }
    document.body.classList.remove(
      'theme-custom',
      'theme-code-fallback',
      'theme-inline-fallback',
      'theme-fence-tight',
      'theme-task-fallback',
      'theme-quote-fallback',
      'theme-callout-owned',
      'theme-font-body',
      'theme-font-mono',
      'theme-preset-paper',
      'theme-preset-pine',
      'theme-dark'
    );
    for (const name of CUSTOM_VARS) document.body.style.removeProperty(name);
    const skin = document.querySelector('#vditor.vditor, #vditor > .vditor');
    if (skin) {
      for (const name of VDITOR_SKIN_VARS) skin.style.removeProperty(name);
    }
    state.custom = false;
    state.themeFontBase = null;
    state.headingLevels = null;
    el.themeBtn.disabled = false;
    el.themeBtn.title = t('切换深浅主题');
  }

  function activateBase(id) {
    state.styleSeq = (state.styleSeq || 0) + 1;
    clearCustomTheme();
    document.body.classList.toggle('theme-preset-paper', id === 'paper');
    document.body.classList.toggle('theme-preset-pine', id === 'pine');
    state.style = id;
    store.set('themeStyle', id);
    applyTheme();
    return true;
  }

  async function activateCustom(id, silent) {
    const seq = (state.styleSeq = (state.styleSeq || 0) + 1);
    let cssText;
    let rawText = '';
    try {
      cssText = await loadThemeCss(id);
      if (!cssText.trim()) throw new Error(t('主题内容为空'));
      // 选择器被改写后就认不出 blockquote / .md-alert 这些原貌，简单解析用原始文本
      rawText = await loadThemeCss(id, true).catch(() => '');
    } catch {
      if (seq !== state.styleSeq) return false;
      if (!silent) toast(t('主题文件读取失败，已恢复默认外观'));
      activateBase('default');
      return false;
    }

    if (seq !== state.styleSeq) return false;
    clearCustomTheme();
    document.body.classList.add('theme-custom');
    adoptThemeSheet(cssText);
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (seq !== state.styleSeq) return false;

    const paletteText = stripConditionalBlocks(rawText || cssText);
    const parsed = readThemeSurfaceFromCss(paletteText);
    const measured = readThemeSurface();
    const surface = { bg: (parsed && parsed.bg) || measured.bg, fg: (parsed && parsed.fg) || measured.fg };
    const themeVars = collectCssVars(paletteText);
    applyThemeFonts(paletteText, themeVars);
    state.headingLevels = readHeadingStyles(paletteText, themeVars);
    applyHeadingSheet(headingSheetCss(state.headingLevels));
    document.body.classList.toggle(
      'theme-quote-fallback',
      !/(^|[\s,>+~(])blockquote(?![\w-])/i.test(paletteText)
    );
    document.body.classList.toggle(
      'theme-callout-owned',
      /(^|[\s,>+~(])\.md-alert(?![\w-])/i.test(paletteText)
    );
    detectCodeFallbacks();

    state.custom = true;
    state.style = id;
    state.customSurface = surface;
    state.customPaletteText = paletteText;
    const themeDark = luminance(parsed ? parsed.bg : surface.bg) < 0.45;
    // 浅色主题的反转变量在深色模式生效，深色主题反之
    applyDarkSheet(buildDarkVarCss(paletteText, themeDark ? 'body:not(.theme-dark)' : 'body.theme-dark'));
    const savedMode = store.get(`customThemeMode:${id}`, null);
    state.theme = savedMode === 'dark' || savedMode === 'light' ? savedMode : themeDark ? 'dark' : 'light';
    store.set('themeStyle', id);
    el.themeBtn.disabled = false;
    el.themeBtn.title = t('切换深浅主题');

    applyTheme();
    scheduleFallbackCheck();
    return true;
  }

  function activateStyle(id, options = {}) {
    if (id === 'default' || isPreset(id)) return Promise.resolve(activateBase(id));
    return activateCustom(id, !!options.silent);
  }

  async function applySavedStyle() {
    const saved = state.style;
    if (saved === 'default' || isPreset(saved)) {
      activateBase(saved);
      api.listThemes().then((themes) => {
        themeCache = themes;
      }).catch(() => {});
      return;
    }
    if (BUILTIN_CUSTOM.has(saved)) {
      if (await activateCustom(saved, true)) return;
      activateBase('default');
      return;
    }
    try {
      const themes = await api.listThemes();
      themeCache = themes;
      if (themes.some((theme) => theme.id === saved)) {
        if (await activateCustom(saved, true)) return;
      }
    } catch {
      /* 无法读取主题列表时回退默认 */
    }
    activateBase('default');
  }

  function setAutoSave(on, notify = true) {
    state.autoSave = !!on;
    el.autoSave.checked = state.autoSave;
    store.set('autoSave', state.autoSave);
    syncMenuState();
    if (state.autoSave) scheduleAutoSave();
    if (notify) toast(t(state.autoSave ? '已开启自动保存' : '已关闭自动保存'));
  }

  // ---------- 文档读写 ----------

  function loadDocument({ filePath, content }) {
    if (!state.vditor) return;
    state.vditor.setValue(content || '', true);
    state.filePath = filePath || null;
    if (filePath) store.set('lastFile', filePath);
    api.setFile(state.filePath);
    hideDraftBar();
    setDirty(false);
    updateTitle();
    updateStats();
    setTimeout(focusStart, 120);
    scheduleFallbackCheck();
    scheduleMermaidRepair();
    if (findState.open) scheduleFindRefresh();
    if ((content || '').length > 80000) {
      toast(t('文档较大（约 {n} 万字），输入可能变慢', { n: ((content || '').length / 10000).toFixed(1) }), 3200);
    }
  }

  async function newDocument() {
    if (!(await guardUnsaved())) return;
    loadDocument({ filePath: null, content: '' });
    state.vditor.focus();
  }

  async function openDocument() {
    if (!(await guardUnsaved())) return;
    try {
      const file = await api.openFile();
      if (file) loadDocument(file);
    } catch (err) {
      toast(t('打开失败：{error}', { error: err.message || err }));
    }
  }

  async function openPath(filePath) {
    if (!filePath) return;
    try {
      if (!(await guardUnsaved())) return;
      const content = await api.readFile(filePath);
      if (typeof content !== 'string') throw new Error(t('无法读取文件'));
      loadDocument({ filePath, content });
    } catch (err) {
      toast(t('打开失败：{error}', { error: err.message || err }));
    }
  }

  async function saveDocument(options = {}) {
    const saveAs = options.saveAs === true;
    if (!state.vditor || state.saving) return false;
    state.saving = true;
    try {
      const content = state.vditor.getValue();
      const prevPath = state.filePath;
      const result = await api.saveFile({ filePath: state.filePath, content, saveAs });
      if (!result) return false;
      state.filePath = result.filePath;
      store.set('lastFile', result.filePath);
      api.setFile(result.filePath);
      setDirty(false);
      api.clearDraft({ filePath: prevPath });
      api.clearDraft({ filePath: result.filePath });
      updateTitle();
      toast(t('已保存'));
      return true;
    } catch (err) {
      toast(t('保存失败：{error}', { error: err.message || err }));
      return false;
    } finally {
      state.saving = false;
    }
  }

  async function guardUnsaved() {
    if (!state.dirty) return true;
    const choice = await api.askDiscard();
    if (choice === 'cancel') return false;
    if (choice === 'save') return saveDocument();
    return true;
  }

  // ---------- 自动保存 ----------

  function scheduleAutoSave() {
    clearTimeout(state.autosaveTimer);
    if (!state.autoSave || !state.filePath) return;
    state.autosaveTimer = setTimeout(silentSave, 1500);
  }

  async function silentSave() {
    if (!state.autoSave || !state.filePath || !state.dirty || !state.vditor || state.saving) return;
    try {
      const content = state.vditor.getValue();
      await api.saveFile({ filePath: state.filePath, content });
      if (state.vditor.getValue() === content) setDirty(false);
      api.clearDraft({ filePath: state.filePath });
    } catch {
      toast(t('自动保存失败，请手动保存'));
    }
  }

  // ---------- 草稿快照 ----------

  function hideDraftBar() {
    el.draftBar.hidden = true;
    state.pendingDraft = null;
  }

  function saveDraftSnapshot() {
    if (!state.ready || !state.vditor || !state.dirty) return;
    const content = state.vditor.getValue();
    if (!content || !content.trim()) return;
    api.saveDraft({ filePath: state.filePath, content }).catch(() => {});
  }

  function draftTime(ts) {
    const date = new Date(ts);
    if (Number.isNaN(date.getTime())) return '';
    const pack = I18N[state.lang] || I18N.zh_CN;
    return date.toLocaleTimeString(pack.htmlLang, { hour: '2-digit', minute: '2-digit' });
  }

  async function checkPendingDraft() {
    if (!state.vditor) return;
    let draft = null;
    try {
      draft = await api.getDraft({ filePath: state.filePath });
    } catch {
      return;
    }
    if (!draft) return;
    if (draft.content === state.vditor.getValue()) {
      api.clearDraft({ filePath: state.filePath });
      return;
    }
    state.pendingDraft = draft;
    updateDraftBarText();
    el.draftBar.hidden = false;
  }

  function restoreDraft() {
    const draft = state.pendingDraft;
    if (!draft || !state.vditor) return;
    state.vditor.setValue(draft.content, true);
    setDirty(true);
    updateStats();
    hideDraftBar();
    scheduleFallbackCheck();
    scheduleMermaidRepair();
    if (findState.open) scheduleFindRefresh();
    toast(t('已恢复草稿'));
  }

  function discardDraft() {
    api.clearDraft({ filePath: state.filePath });
    hideDraftBar();
  }

  // ---------- 导出 ----------

  let editorCssCache = null;
  async function getEditorCss() {
    if (editorCssCache) return editorCssCache;
    const response = await fetch('vditor/dist/index.css');
    editorCssCache = await response.text();
    return editorCssCache;
  }

  async function buildExportHtml() {
    const css = await getEditorCss();
    const bodyHtml = state.vditor.getHTML();
    const title = state.filePath ? basename(state.filePath).replace(/\.[^.]+$/, '') : t('未命名');
    const html = `<!doctype html>
<html lang="${I18N[state.lang].htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
${css}
html { background: #ffffff; }
body { margin: 0; }
.vditor-reset { max-width: 760px; margin: 0 auto; padding: 48px 24px 96px; box-sizing: border-box; }
</style>
</head>
<body>
<article class="vditor-reset">
${bodyHtml}
</article>
</body>
</html>`;
    return { html, title };
  }

  async function exportHtml() {
    if (!state.vditor) return;
    try {
      const { html, title } = await buildExportHtml();
      const result = await api.exportHtml({
        html,
        suggestedName: `${safeName(title)}.html`,
      });
      if (result) toast(t('已导出 HTML'));
    } catch (err) {
      toast(t('导出失败：{error}', { error: err.message || err }));
    }
  }

  async function exportPdf() {
    if (!state.vditor) return;
    try {
      const { html, title } = await buildExportHtml();
      const result = await api.exportPdf({
        html,
        suggestedName: `${safeName(title)}.pdf`,
      });
      if (result) toast(t('已导出 PDF'));
    } catch (err) {
      toast(t('导出失败：{error}', { error: err.message || err }));
    }
  }

  // ---------- 图片上传：写入文档旁的 assets 目录 ----------

  function createUpload() {
    return {
      accept: 'image/*',
      max: 30 * 1024 * 1024,
      handler: async (files) => {
        const file = Array.isArray(files) ? files[0] : files;
        if (!file) return null;
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const mime = file.type || 'image/png';
          const ext = MIME_EXT[mime] || extFromName(file.name) || '.png';
          const base64 = toBase64(bytes);
          const dir = state.filePath ? dirname(state.filePath) : '';
          if (dir) {
            const rel = await api.saveImage({ base64, ext, dirPath: dir });
            if (rel) {
              toast(t('图片已保存到 assets 文件夹'));
              return rel;
            }
          }
          toast(t('文件尚未保存，图片以内联方式插入'));
          return `data:${mime};base64,${base64}`;
        } catch (err) {
          toast(t('图片插入失败：{error}', { error: err.message || err }));
          return null;
        }
      },
    };
  }

  // ---------- 编辑区右键菜单 ----------

  const CTX_GROUPS = [
    [
      ['cut', '剪切', 'Ctrl+X'],
      ['copy', '复制', 'Ctrl+C'],
      ['paste', '粘贴', 'Ctrl+V'],
      ['delete', '删除'],
      ['select-all', '全选', 'Ctrl+A'],
    ],
    [
      ['bold', '加粗', 'Ctrl+B'],
      ['italic', '斜体', 'Ctrl+I'],
      ['strike', '删除线', 'Ctrl+D'],
      ['mark', '高亮'],
      ['inline-code', '行内代码', 'Ctrl+G'],
      ['link', '链接', 'Ctrl+K'],
    ],
    [
      ['h1', '一级标题'],
      ['h2', '二级标题'],
      ['h3', '三级标题'],
      ['h4', '四级标题'],
      ['h5', '五级标题'],
      ['h6', '六级标题'],
      ['p', '正文'],
    ],
    [
      ['image', '图片…'],
      ['table', '表格', 'Ctrl+M'],
      ['code', '代码块', 'Ctrl+U'],
      ['quote', '引用', 'Ctrl+;'],
      ['line', '分隔线', 'Ctrl+Shift+H'],
    ],
  ];

  let ctxMenu = null;
  let ctxRange = null;
  let ctxOpenedAt = 0;

  function ensureContextMenu() {
    if (ctxMenu) return ctxMenu;
    ctxMenu = document.createElement('div');
    ctxMenu.id = 'context-menu';
    ctxMenu.setAttribute('role', 'menu');
    ctxMenu.hidden = true;
    CTX_GROUPS.forEach((group, index) => {
      if (index) {
        const sep = document.createElement('div');
        sep.className = 'ctx-sep';
        ctxMenu.appendChild(sep);
      }
      for (const [cmd, label, shortcut] of group) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'ctx-item';
        item.dataset.cmd = cmd;
        item.textContent = t(label);
        if (shortcut) {
          const hint = document.createElement('span');
          hint.className = 'ctx-shortcut';
          hint.textContent = shortcut;
          item.appendChild(hint);
        }
        ctxMenu.appendChild(item);
      }
    });
    // 菜单上的按下不能把焦点从编辑器抢走，否则选区/光标会丢
    ctxMenu.addEventListener('mousedown', (event) => event.preventDefault());
    ctxMenu.addEventListener('click', (event) => {
      const item = event.target.closest('.ctx-item');
      if (item) runContextCommand(item.dataset.cmd);
    });
    document.body.appendChild(ctxMenu);
    return ctxMenu;
  }

  function hideContextMenu() {
    if (ctxMenu && !ctxMenu.hidden) ctxMenu.hidden = true;
  }

  function showContextMenu(x, y) {
    const menu = ensureContextMenu();
    menu.hidden = false;
    menu.style.left = '0px';
    menu.style.top = '0px';
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - rect.height - 8))}px`;
    ctxOpenedAt = performance.now();
  }

  function editorRoot() {
    return document.querySelector('#vditor .vditor-ir pre.vditor-reset') || document.querySelector('#vditor .vditor-ir');
  }

  function restoreContextSelection() {
    const host = editorRoot();
    if (host && typeof host.focus === 'function') host.focus();
    if (!ctxRange) return;
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(ctxRange);
    ctxRange = null;
  }

  function clickToolbar(name) {
    const button = document.querySelector(`#vditor .vditor-toolbar button[data-type="${name}"]`);
    if (button) button.click();
  }

  function applyHeading(tag) {
    const headings = document.querySelector('#vditor .vditor-toolbar button[data-type="headings"]');
    if (!headings) return;
    headings.click();
    const hints = Array.from(document.querySelectorAll('#vditor .vditor-hint'));
    const hint = hints.find(
      (node) => node.style.display !== 'none' && node.querySelector(`button[data-tag="${tag}"]`)
    );
    const target = hint && hint.querySelector(`button[data-tag="${tag}"]`);
    if (target) target.click();
    else headings.click();
  }

  function insertImageDialog() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const rel = await createUpload().handler(file);
      if (!rel || !state.vditor) return;
      state.vditor.insertValue(`![](${rel})`);
    });
    input.click();
  }

  // Vditor 4.0.1 的工具栏只认内置类型，自定义 prefix/suffix 在 IR 模式下点了没反应，
  // 这里自己包 ==…==，让 IR 之后再转成 mark 节点。
  function insertHighlight() {
    const host = editorRoot();
    if (!host) return;
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || !host.contains(selection.anchorNode)) {
      if (state.vditor) state.vditor.focus();
      return;
    }
    host.focus();
    const text = selection.toString();
    if (text) {
      document.execCommand('insertText', false, `==${text}==`);
      return;
    }
    document.execCommand('insertText', false, '====');
    selection.modify('move', 'backward', 'character');
    selection.modify('move', 'backward', 'character');
  }

  function bindMarkButton() {
    const button = document.querySelector('#vditor .vditor-toolbar button[data-type="mark"]');
    if (!button) return;
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      insertHighlight();
    });
  }

  async function runContextCommand(cmd) {
    hideContextMenu();
    if (!state.vditor) return;
    restoreContextSelection();

    if (cmd === 'copy' || cmd === 'cut') {
      const text = window.getSelection().toString();
      if (!text) return;
      await api.clipboardWrite(text);
      if (cmd === 'cut') state.vditor.deleteValue();
      return;
    }
    if (cmd === 'paste') {
      const text = await api.clipboardRead();
      if (text) state.vditor.insertValue(text);
      return;
    }
    if (cmd === 'delete') {
      state.vditor.deleteValue();
      return;
    }
    if (cmd === 'select-all') {
      const host = editorRoot();
      if (host) {
        host.focus();
        document.execCommand('selectAll');
      }
      return;
    }
    if (cmd === 'image') {
      insertImageDialog();
      return;
    }
    if (/^h[1-6]$/.test(cmd) || cmd === 'p') {
      applyHeading(cmd);
      return;
    }
    clickToolbar(cmd);
  }

  document.addEventListener('contextmenu', (event) => {
    const host = event.target.closest('#vditor .vditor-ir, #vditor .vditor-wysiwyg');
    if (!host) return;
    event.preventDefault();
    const selection = window.getSelection();
    ctxRange = selection && selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
    showContextMenu(event.clientX, event.clientY);
  });
  document.addEventListener('mousedown', (event) => {
    if (ctxMenu && !ctxMenu.hidden && !ctxMenu.contains(event.target)) hideContextMenu();
  });
  document.addEventListener('scroll', (event) => {
    if (!ctxMenu || ctxMenu.hidden) return;
    // 菜单自身滚动（条目多时需要滚）以及弹出瞬间编辑器的自动微滚都不算“离开”
    if (ctxMenu.contains(event.target)) return;
    if (performance.now() - ctxOpenedAt < 400) return;
    hideContextMenu();
  }, true);
  window.addEventListener('blur', hideContextMenu);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hideContextMenu();
  });

  // ---------- 查找替换 ----------

  const findState = { open: false, matches: [], index: 0 };
  let findRefreshTimer = null;

  function collectFindMatches(query, caseSensitive) {
    const root = document.querySelector('#vditor .vditor-ir');
    const matches = [];
    if (!root || !query) return matches;
    const needle = caseSensitive ? query : query.toLowerCase();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (parent.closest('.vditor-copy, textarea, script, style')) return NodeFilter.FILTER_REJECT;
        const marker = parent.closest('.vditor-ir__marker');
        if (marker) {
          // 代码块的唯一可编辑源码在隐藏的 marker 里；其余 marker 只是语法符号，不算正文
          return marker.classList.contains('vditor-ir__marker--pre')
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_REJECT;
        }
        // 代码块预览只是渲染结果，真正的文本在上面说的 marker 里，避免同一段内容数两次
        const preview = parent.closest('.vditor-ir__preview');
        if (preview && preview.querySelector(':scope > code[class*="language-"]')) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let node;
    while ((node = walker.nextNode())) {
      const text = node.nodeValue;
      const hay = caseSensitive ? text : text.toLowerCase();
      let from = 0;
      while (from <= hay.length) {
        const at = hay.indexOf(needle, from);
        if (at < 0) break;
        matches.push({ node, start: at, end: at + query.length });
        from = at + Math.max(1, needle.length);
      }
    }
    return matches;
  }

  function updateFindHighlights() {
    if (!window.CSS || !CSS.highlights || typeof Highlight !== 'function') return;
    CSS.highlights.delete('jianji-find');
    CSS.highlights.delete('jianji-find-current');
    if (!findState.open || !findState.matches.length) return;
    const ranges = findState.matches.map(({ node, start, end }) => {
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      return range;
    });
    CSS.highlights.set('jianji-find', new Highlight(...ranges));
    const current = ranges[findState.index];
    if (current) CSS.highlights.set('jianji-find-current', new Highlight(current));
  }

  function refreshFind(options = {}) {
    const matches = collectFindMatches(el.findInput.value, el.findCase.checked);
    findState.matches = matches;
    if (options.keepIndex) findState.index = Math.min(findState.index, matches.length - 1);
    else findState.index = 0;
    if (findState.index < 0) findState.index = 0;
    el.findCount.textContent = matches.length ? `${findState.index + 1}/${matches.length}` : '0/0';
    const disabled = !matches.length;
    el.findPrev.disabled = disabled;
    el.findNext.disabled = disabled;
    el.findReplace.disabled = disabled;
    el.findReplaceAll.disabled = disabled;
    updateFindHighlights();
  }

  function scheduleFindRefresh() {
    clearTimeout(findRefreshTimer);
    findRefreshTimer = setTimeout(() => {
      if (findState.open) refreshFind({ keepIndex: true });
    }, 200);
  }

  function goFindMatch(step) {
    const total = findState.matches.length;
    if (!total) return;
    findState.index = (findState.index + step + total) % total;
    el.findCount.textContent = `${findState.index + 1}/${total}`;
    updateFindHighlights();
    const match = findState.matches[findState.index];
    const host = match.node.parentElement;
    if (host) host.scrollIntoView({ block: 'center', inline: 'nearest' });
  }

  function openFind(withReplace) {
    const selection = window.getSelection();
    const selected = selection && findState.open === false && selection.rangeCount ? selection.toString() : '';
    el.findBar.hidden = false;
    el.findReplaceRow.hidden = !withReplace;
    findState.open = true;
    if (!el.findInput.value && selected && selected.length <= 100 && !selected.includes('\n')) {
      el.findInput.value = selected;
    }
    el.findInput.focus();
    el.findInput.select();
    refreshFind();
  }

  function closeFindBar() {
    el.findBar.hidden = true;
    findState.open = false;
    findState.matches = [];
    updateFindHighlights();
    if (state.vditor && state.vditor.focus) state.vditor.focus();
  }

  // 直接改文本节点，再向编辑器派发一次 input，事件会被 Vditor 处理并同步到撤销/保存流程
  function notifyEditorInput() {
    const host = editorRoot();
    if (!host) return;
    host.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '' }));
  }

  function applyReplacement(match, replacement) {
    match.node.replaceData(match.start, match.end - match.start, replacement);
  }

  function replaceCurrentMatch() {
    if (!findState.matches.length) return;
    applyReplacement(findState.matches[findState.index], el.replaceInput.value);
    notifyEditorInput();
    refreshFind({ keepIndex: true });
  }

  function replaceAllMatches() {
    const matches = findState.matches.slice();
    if (!matches.length) return;
    const replacement = el.replaceInput.value;
    // 倒序替换，同一文本节点里靠前的位置不受后面长度变化影响
    for (let i = matches.length - 1; i >= 0; i -= 1) applyReplacement(matches[i], replacement);
    notifyEditorInput();
    refreshFind();
    toast(t('已替换 {n} 处', { n: matches.length }));
  }

  function findKeyboardEvent(handler) {
    return (event) => {
      if (event.isComposing) return;
      event.stopPropagation();
      handler(event);
    };
  }

  el.findInput.addEventListener('input', () => refreshFind());
  el.findCase.addEventListener('change', () => refreshFind());
  el.findInput.addEventListener('keydown', findKeyboardEvent((event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      goFindMatch(event.shiftKey ? -1 : 1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeFindBar();
    }
  }));
  el.replaceInput.addEventListener('keydown', findKeyboardEvent((event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      replaceCurrentMatch();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeFindBar();
    }
  }));
  el.findPrev.addEventListener('click', () => goFindMatch(-1));
  el.findNext.addEventListener('click', () => goFindMatch(1));
  el.findClose.addEventListener('click', () => closeFindBar());
  el.findReplace.addEventListener('click', () => replaceCurrentMatch());
  el.findReplaceAll.addEventListener('click', () => replaceAllMatches());

  // ---------- 编辑器初始化 ----------

  const OUTLINE_MIN = 160;
  const OUTLINE_MAX = 380;
  const OUTLINE_DEFAULT = 250;
  const OUTLINE_GUTTER = 24;

  function setupOutlineResizer(vditor) {
    const root = vditor.element || document.getElementById('vditor');
    const content = root && root.querySelector('.vditor-content');
    const outline = content && content.querySelector('.vditor-outline');
    if (!content || !outline || content.querySelector('.outline-resizer')) return;

    let preferredWidth = Number(store.get('outlineWidth', OUTLINE_DEFAULT));
    if (!Number.isFinite(preferredWidth)) preferredWidth = OUTLINE_DEFAULT;
    let width = preferredWidth;

    const maxWidth = () => Math.max(OUTLINE_MIN, Math.min(OUTLINE_MAX, window.innerWidth - 340));
    const clamp = (value) => Math.min(maxWidth(), Math.max(OUTLINE_MIN, value));

    const handle = document.createElement('div');
    handle.className = 'outline-resizer';
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('aria-label', t('拖动调整大纲宽度'));
    content.append(handle);

    let frame = 0;
    const relayout = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        window.dispatchEvent(new Event('resize'));
        enforceGutter();
      });
    };

    // Vditor 在大纲较宽时会把正文左右留白压到最小，标题左侧的 H1–H6 标签
    // 会贴到分隔线上；这里给正文左侧补一段最小留白。
    // 必须在 Vditor 算完留白的同一帧里同步修正，否则拖动时正文会跳两下。
    const enforceGutter = () => {
      if (getComputedStyle(outline).display === 'none') return;
      const editor = root.querySelector('.vditor-ir .vditor-reset');
      if (!editor) return;
      const paddingLeft = parseFloat(getComputedStyle(editor).paddingLeft) || 0;
      const minLeft = 35 + OUTLINE_GUTTER;
      if (paddingLeft >= minLeft) return;

      const delta = minLeft - paddingLeft;
      editor.style.paddingLeft = `${minLeft}px`;
      const toolbar = root.querySelector('.vditor-toolbar');
      if (toolbar) {
        const toolbarLeft = parseFloat(toolbar.style.paddingLeft) || 0;
        toolbar.style.paddingLeft = `${toolbarLeft + delta}px`;
      }
    };

    const apply = () => {
      width = clamp(preferredWidth);
      outline.style.width = `${width}px`;
      handle.style.left = `${width - 4}px`;
      handle.classList.toggle('is-hidden', getComputedStyle(outline).display === 'none');
    };

    // Vditor 打开/收起大纲时只改内联 display，分隔条跟着同步显隐
    const syncFromOutline = () => {
      handle.classList.toggle('is-hidden', getComputedStyle(outline).display === 'none');
      handle.style.left = `${width - 4}px`;
      enforceGutter();
    };
    const outlineObserver = new MutationObserver(syncFromOutline);
    outlineObserver.observe(outline, { attributes: true, attributeFilter: ['style', 'class'] });

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = width;
      handle.setPointerCapture(event.pointerId);
      handle.classList.add('is-active');
      document.body.classList.add('outline-resizing');

      const onMove = (moveEvent) => {
        preferredWidth = clamp(startWidth + moveEvent.clientX - startX);
        apply();
        relayout();
      };
      const onUp = () => {
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        handle.removeEventListener('pointercancel', onUp);
        handle.classList.remove('is-active');
        document.body.classList.remove('outline-resizing');
        store.set('outlineWidth', preferredWidth);
        relayout();
      };
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', onUp);
    });

    const onWindowResize = () => {
      const previous = width;
      apply();
      if (width !== previous) relayout();
      else enforceGutter();
    };
    window.addEventListener('resize', onWindowResize);

    apply();
    enforceGutter();

    return () => {
      outlineObserver.disconnect();
      window.removeEventListener('resize', onWindowResize);
    };
  }

  async function boot() {
    document.body.classList.toggle('platform-mac', api.platform === 'darwin');
    state.cdn = new URL('./vditor', location.href).href.replace(/\/$/, '');
    if (!storedLang) {
      try {
        const installerLang = await api.installerLanguage();
        if (installerLang && I18N[installerLang]) {
          state.lang = installerLang;
          store.set('language', installerLang);
          populateLanguageSelect();
          applyLanguage();
          syncMenuState();
        }
      } catch {
        /* 开发版没有安装器语言文件时沿用系统语言 */
      }
    }
    createEditor({ first: true });
  }

  function createEditor({ value = null, scrollTop = 0, first = false } = {}) {
    if (state.outlineCleanup) {
      state.outlineCleanup();
      state.outlineCleanup = null;
    }
    if (state.vditor) {
      try {
        state.vditor.destroy();
      } catch {
        /* 旧实例已销毁时忽略 */
      }
      state.vditor = null;
    }
    const host = document.getElementById('vditor');
    if (host) host.textContent = '';
    state.ready = false;

    const vditor = new Vditor('vditor', {
      cdn: state.cdn,
      lang: I18N[state.lang].vditor,
      mode: 'ir',
      height: '100%',
      minHeight: 200,
      placeholder: t('开始书写…'),
      cache: { enable: false },
      counter: { enable: false },
      // 打开 ==高亮== 语法（Typora 同款），Vditor 默认关闭
      preview: { markdown: { mark: true } },
      toolbar: [
        'outline', '|',
        'headings', 'bold', 'italic', 'strike',
        {
          name: 'mark',
          tip: t('高亮'),
          tipPosition: 'n',
          prefix: '==',
          suffix: '==',
          icon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15.5 3.5l5 5L9.5 19.5H4.5v-5z"/><path d="M13 6l5 5"/></svg>',
        },
        'inline-code', 'link', '|',
        'list', 'ordered-list', 'check', '|',
        'quote', 'code', 'table', 'line', '|',
        'undo', 'redo',
      ],
      toolbarConfig: { pin: false },
      undoDelay: 800,
      input: () => {
        setDirty(true);
        scheduleStats();
        scheduleAutoSave();
        scheduleFallbackCheck();
        if (findState.open) scheduleFindRefresh();
      },
      upload: createUpload(),
      after: async () => {
        state.ready = true;
        if (!state.draftTimer) state.draftTimer = setInterval(saveDraftSnapshot, 10000);
        state.outlineCleanup = setupOutlineResizer(vditor);
        bindMarkButton();
        applyTheme();
        await applySavedStyle();
        if (first) {
          await restoreSession();
          await checkPendingDraft();
          setTimeout(() => checkForUpdate({ silent: true }), 4000);
        } else if (value != null) {
          const wasDirty = state.dirty;
          vditor.setValue(value, true);
          setDirty(wasDirty);
          updateStats();
          const scroller = document.querySelector('.vditor-ir');
          if (scroller && scrollTop) scroller.scrollTop = scrollTop;
        }
        if (state.vditor) state.vditor.focus();
        if (first) {
          focusStart();
          setTimeout(focusStart, 350);
        }
      },
    });

    state.vditor = vditor;
  }

  function remountEditorForLanguage() {
    if (!state.vditor) return;
    const value = state.vditor.getValue();
    const scroller = document.querySelector('.vditor-ir');
    const scrollTop = scroller ? scroller.scrollTop : 0;
    createEditor({ value, scrollTop, first: false });
  }

  async function restoreSession() {
    try {
      let file = await api.startupFile();
      if (!file) {
        const last = store.get('lastFile', null);
        if (last) {
          const content = await api.readFile(last);
          if (typeof content === 'string') file = { filePath: last, content };
        }
      }
      if (file) {
        loadDocument(file);
      } else {
        updateTitle();
      }
      updateStats();
    } catch {
      updateTitle();
    }
  }

  // ---------- 拖入文件打开 ----------

  document.addEventListener('dragover', (event) => event.preventDefault());
  document.addEventListener('drop', async (event) => {
    event.preventDefault();
    const files = Array.from((event.dataTransfer && event.dataTransfer.files) || []);
    const file = files.find((item) => /\.(md|markdown|mdown|mkd|txt)$/i.test(item.name));
    if (!file) return;
    try {
      if (!(await guardUnsaved())) return;
      const content = await file.text();
      loadDocument({ filePath: api.pathForFile(file), content });
    } catch (err) {
      toast(t('打开失败：{error}', { error: err.message || err }));
    }
  });

  // ---------- 主题面板 ----------

  let themeCache = null;

  function renderThemeRows(imported) {
    const items = [
      ...PRESETS,
      ...imported.map((theme) => ({ id: theme.id, name: theme.name, meta: '导入', builtin: false })),
    ];
    el.themeList.textContent = '';
    for (const item of items) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'theme-item';
      row.dataset.id = item.id;
      row.classList.toggle('is-current', item.id === state.style);

      const name = document.createElement('span');
      name.className = 'theme-name';
      const dot = document.createElement('span');
      dot.className = 'theme-dot';
      name.append(dot, document.createTextNode(item.builtin ? t(item.name) : item.name));

      const meta = document.createElement('span');
      meta.className = 'theme-meta';
      meta.textContent = t(item.meta);

      row.append(name, meta);
      el.themeList.append(row);
    }
    if (!imported.length) {
      const hint = document.createElement('p');
      hint.className = 'theme-hint';
      hint.textContent = t('还没有导入的主题，可以用下方按钮导入。');
      el.themeList.append(hint);
    }
  }

  async function openThemePanel() {
    el.themePanel.hidden = false;
    if (themeCache) renderThemeRows(themeCache);
    try {
      themeCache = await api.listThemes();
    } catch {
      themeCache = themeCache || [];
    }
    if (!el.themePanel.hidden) renderThemeRows(themeCache);
  }

  function closeThemePanel() {
    el.themePanel.hidden = true;
  }

  function populateLanguageSelect() {
    if (!el.languageSelect) return;
    el.languageSelect.textContent = '';
    for (const [id, pack] of Object.entries(I18N)) {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = pack.label;
      el.languageSelect.append(option);
    }
    el.languageSelect.value = state.lang;
  }

  function openSettingsPanel() {
    populateLanguageSelect();
    el.settingsPanel.hidden = false;
    el.languageSelect.focus();
  }

  function closeSettingsPanel() {
    el.settingsPanel.hidden = true;
  }

  function setLanguage(id) {
    if (!I18N[id] || id === state.lang) return;
    state.lang = id;
    store.set('language', id);
    applyLanguage();
    syncMenuState();
    remountEditorForLanguage();
  }

  async function openAboutPanel() {
    if (!el.aboutPanel.hidden) return;
    aboutReturnFocus = el.menuButtons.find((button) => button.dataset.menu === 'help') || null;
    el.aboutPanel.hidden = false;
    if (state.version) el.aboutVersion.textContent = t('版本 {version}', { version: state.version });
    try {
      const version = await api.appVersion();
      if (version) {
        state.version = version;
        el.aboutVersion.textContent = t('版本 {version}', { version });
      }
    } catch {
      /* 取不到版本时保留默认文字 */
    }
    const card = el.aboutPanel.querySelector('.about-card');
    if (card) {
      card.setAttribute('tabindex', '-1');
      card.focus({ preventScroll: true });
    }
    if (updateState) renderUpdateStatus();
    else checkForUpdate();
  }

  function closeAboutPanel() {
    if (el.aboutPanel.hidden) return;
    el.aboutPanel.hidden = true;
    if (aboutReturnFocus && aboutReturnFocus.isConnected) {
      aboutReturnFocus.focus({ preventScroll: true });
    }
    aboutReturnFocus = null;
  }

  // ---------- 检查更新 ----------

  let updateState = null;
  let updatePromise = null;
  let aboutReturnFocus = null;
  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function renderUpdateStatus() {
    if (!updateState) return;
    el.updateStatus.textContent = '';
    if (updateState.error) {
      el.updateStatus.textContent = t('检查失败，请稍后再试');
    } else if (updateState.hasUpdate) {
      el.updateStatus.textContent = t('发现新版本 {version}', { version: updateState.latest });
      const link = document.createElement('a');
      link.href = 'https://github.com/charayzhang/MarkNote/releases/latest';
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = t('去下载');
      el.updateStatus.appendChild(link);
    } else {
      el.updateStatus.textContent = t('已是最新版本 {version}', { version: updateState.current });
    }
    el.updateStatus.hidden = false;
  }

  async function checkForUpdate({ silent = false } = {}) {
    if (!silent) {
      el.updateStatus.textContent = t('正在检查…');
      el.updateStatus.hidden = false;
    }
    if (!updatePromise) {
      updatePromise = (async () => {
        let info = null;
        try {
          info = await api.checkUpdate();
        } catch {
          info = { error: 'network' };
        }
        updateState = info;
        if (info && info.hasUpdate) {
          const help = el.menuButtons.find((button) => button.dataset.menu === 'help');
          if (help) help.classList.add('has-update');
        }
      })().finally(() => {
        updatePromise = null;
      });
    }
    await updatePromise;
    if (!silent) renderUpdateStatus();
  }

  // ---------- 菜单与主进程事件 ----------

  function switchThemeFromMenu(theme) {
    const next = theme === 'dark' ? 'dark' : 'light';
    if (state.custom) {
      activateBase('default');
      setTheme(next);
      toast(t('已切回默认主题（{mode}）', { mode: t(next === 'dark' ? '深色' : '浅色') }));
    } else {
      setTheme(next);
    }
  }

  const MENU_DEFS = {
    file: [
      { label: '新建', hint: 'Ctrl+N', run: () => newDocument() },
      { label: '打开…', hint: 'Ctrl+O', run: () => openDocument() },
      { sep: true },
      { label: '保存', hint: 'Ctrl+S', run: () => saveDocument() },
      { label: '另存为…', hint: 'Ctrl+Shift+S', run: () => saveDocument({ saveAs: true }) },
      { label: '导出 HTML…', hint: 'Ctrl+Shift+E', run: () => exportHtml() },
      { label: '导出 PDF…', hint: 'Ctrl+Shift+P', run: () => exportPdf() },
      { sep: true },
      { label: '退出', run: () => api.menuCommand('quit') },
    ],
    edit: [
      { label: '撤销', hint: 'Ctrl+Z', run: () => api.menuCommand('undo') },
      { label: '重做', hint: 'Ctrl+Y', run: () => api.menuCommand('redo') },
      { sep: true },
      { label: '剪切', hint: 'Ctrl+X', run: () => api.menuCommand('cut') },
      { label: '复制', hint: 'Ctrl+C', run: () => api.menuCommand('copy') },
      { label: '粘贴', hint: 'Ctrl+V', run: () => api.menuCommand('paste') },
      { label: '全选', hint: 'Ctrl+A', run: () => api.menuCommand('selectall') },
      { sep: true },
      { label: '查找', hint: 'Ctrl+F', run: () => openFind(false) },
      { label: '替换', hint: 'Ctrl+H', run: () => openFind(true) },
    ],
    view: [
      { label: '主题…', run: () => openThemePanel() },
      {
        label: '深色主题',
        check: () => state.theme === 'dark',
        run: () => switchThemeFromMenu(state.theme === 'dark' ? 'light' : 'dark'),
      },
      { label: '自动保存', check: () => state.autoSave, run: () => setAutoSave(!state.autoSave) },
      { label: '设置…', run: () => openSettingsPanel() },
      { sep: true },
      { label: '放大', hint: 'Ctrl+=', run: () => api.menuCommand('zoomin') },
      { label: '缩小', hint: 'Ctrl+-', run: () => api.menuCommand('zoomout') },
      { label: '重置缩放', hint: 'Ctrl+0', run: () => api.menuCommand('zoomreset') },
      { sep: true },
      { label: '全屏', run: () => api.menuCommand('fullscreen') },
      { label: '重新加载', run: () => api.menuCommand('reload') },
    ],
    help: [{ label: '关于简记', run: () => openAboutPanel() }],
  };

  let openMenuName = null;

  function closeMenubar() {
    openMenuName = null;
    el.menuPopup.hidden = true;
    el.menuPopup.textContent = '';
    for (const button of el.menuButtons) button.classList.remove('active');
  }

  function openMenubar(name, button) {
    const defs = MENU_DEFS[name];
    if (!defs) return;
    closeMenubar();
    const popup = el.menuPopup;
    for (const def of defs) {
      if (def.sep) {
        const sep = document.createElement('div');
        sep.className = 'menu-sep';
        popup.append(sep);
        continue;
      }
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'menu-row';
      const mark = document.createElement('span');
      mark.className = 'menu-mark';
      mark.textContent = def.check && def.check() ? '✓' : '';
      const label = document.createElement('span');
      label.className = 'menu-label';
      label.textContent = t(def.label);
      row.append(mark, label);
      if (def.hint) {
        const hint = document.createElement('span');
        hint.className = 'menu-key';
        hint.textContent = def.hint;
        row.append(hint);
      }
      row.addEventListener('click', () => {
        closeMenubar();
        def.run();
      });
      popup.append(row);
    }
    popup.hidden = false;
    const rect = button.getBoundingClientRect();
    const left = Math.min(rect.left, window.innerWidth - popup.offsetWidth - 8);
    let top = rect.bottom + 4;
    if (top + popup.offsetHeight > window.innerHeight - 8) {
      top = Math.max(8, rect.top - popup.offsetHeight - 4);
    }
    popup.style.left = `${Math.round(Math.max(8, left))}px`;
    popup.style.top = `${Math.round(top)}px`;
    openMenuName = name;
    button.classList.add('active');
  }

  for (const button of el.menuButtons) {
    button.addEventListener('click', () => {
      const name = button.dataset.menu;
      if (openMenuName === name) closeMenubar();
      else openMenubar(name, button);
    });
    button.addEventListener('mouseenter', () => {
      if (openMenuName && openMenuName !== button.dataset.menu) openMenubar(button.dataset.menu, button);
    });
  }

  document.addEventListener('mousedown', (event) => {
    if (!openMenuName) return;
    if (el.menuPopup.contains(event.target) || event.target.closest('.menubar-item')) return;
    closeMenubar();
  });

  window.addEventListener('blur', () => closeMenubar());

  api.onMenu((cmd, arg) => {
    switch (cmd) {
      case 'new':
        newDocument();
        break;
      case 'open':
        openDocument();
        break;
      case 'save':
        saveDocument();
        break;
      case 'save-as':
        saveDocument({ saveAs: true });
        break;
      case 'export-html':
        exportHtml();
        break;
      case 'export-pdf':
        exportPdf();
        break;
      case 'themes-panel':
        openThemePanel();
        break;
      case 'settings-panel':
        openSettingsPanel();
        break;
      case 'find':
        openFind(false);
        break;
      case 'replace':
        openFind(true);
        break;
      case 'about-panel':
        openAboutPanel();
        break;
      case 'theme':
        switchThemeFromMenu(arg);
        break;
      case 'autosave':
        setAutoSave(!!arg);
        break;
      case 'open-path':
        openPath(arg);
        break;
      default:
        break;
    }
  });

  api.onRequestSave(async () => {
    const ok = await saveDocument();
    api.replySave(ok);
  });

  // ---------- 启动 ----------

  el.autoSave.checked = state.autoSave;
  el.autoSave.addEventListener('change', () => setAutoSave(el.autoSave.checked));
  el.themeBtn.addEventListener('click', () => setTheme(state.theme === 'dark' ? 'light' : 'dark'));
  el.themeStyleBtn.addEventListener('click', () => openThemePanel());

  el.themeList.addEventListener('click', async (event) => {
    const row = event.target.closest('.theme-item');
    if (!row) return;
    const applied = await activateStyle(row.dataset.id);
    if (applied === false) return;
    closeThemePanel();
  });

  el.themeImport.addEventListener('click', async () => {
    try {
      const result = await api.importTheme();
      if (!result) return;
      themeCache = null;
      const applied = await activateStyle(result.id);
      if (applied === false) return;
      closeThemePanel();
      toast(t('已应用主题「{name}」', { name: result.name }));
    } catch (err) {
      toast(t('导入失败：{error}', { error: err.message || err }));
    }
  });

  el.themeFolder.addEventListener('click', () => {
    api.openThemesFolder();
  });

  el.themePanel.addEventListener('click', (event) => {
    if (event.target === el.themePanel) closeThemePanel();
  });

  el.settingsClose.addEventListener('click', closeSettingsPanel);
  el.languageSelect.addEventListener('change', () => setLanguage(el.languageSelect.value));
  el.settingsPanel.addEventListener('click', (event) => {
    if (event.target === el.settingsPanel) closeSettingsPanel();
  });

  el.draftRestore.addEventListener('click', restoreDraft);
  el.draftDiscard.addEventListener('click', discardDraft);
  el.updateCheck.addEventListener('click', () => checkForUpdate());
  el.aboutPanel.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const items = Array.from(el.aboutPanel.querySelectorAll(FOCUSABLE)).filter((node) => node.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const card = el.aboutPanel.querySelector('.about-card');
    if (event.shiftKey) {
      if (document.activeElement === first || document.activeElement === card) {
        event.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  window.addEventListener('blur', saveDraftSnapshot);
  el.aboutClose.addEventListener('click', () => closeAboutPanel());

  el.aboutPanel.addEventListener('click', (event) => {
    if (event.target === el.aboutPanel) closeAboutPanel();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (openMenuName) closeMenubar();
    if (!el.themePanel.hidden) closeThemePanel();
    if (!el.aboutPanel.hidden) closeAboutPanel();
    if (!el.settingsPanel.hidden) closeSettingsPanel();
    if (findState.open) closeFindBar();
  });

  document.body.classList.toggle('theme-dark', state.theme === 'dark');
  populateLanguageSelect();
  applyLanguage();
  syncMenuState();
  boot();
})();
