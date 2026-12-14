'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, shell, nativeTheme, clipboard } = require('electron');
const path = require('node:path');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const { pathToFileURL } = require('node:url');
const { adaptTyporaCss } = require('./theme-adapt');
const I18N = require('./renderer/locales');

const INSTALLER_LANGS = {
  2052: 'zh_CN',
  1033: 'en_US',
  3082: 'es_ES',
  1036: 'fr_FR',
  1031: 'de_DE',
  1041: 'ja_JP',
};

function readInstallerLanguage() {
  const files = [
    path.join(app.getPath('userData'), 'installer-language.txt'),
    path.join(process.resourcesPath, 'installer-language.txt'),
  ];
  for (const file of files) {
    try {
      const buf = fsSync.readFileSync(file);
      const text = buf[1] === 0 ? buf.toString('utf16le') : buf.toString('utf8');
      const lcid = text.replace(/^\uFEFF/, '').replace(/\0/g, '').trim();
      if (INSTALLER_LANGS[lcid]) return INSTALLER_LANGS[lcid];
    } catch {
      /* 尝试下一个位置 */
    }
  }
  return null;
}

const RENDERER_DIR = path.join(__dirname, 'renderer');
const BUILTIN_THEMES_DIR = path.join(RENDERER_DIR, 'builtin-themes');
const MD_EXTS = new Set(['.md', '.markdown', '.mdown', '.mkd', '.txt']);
const THEME_ASSET_EXTS = /\.(png|jpe?g|gif|svg|webp|bmp|woff2?|ttf|otf|eot)$/i;
const THEME_ASSET_DIRS = new Set(['assets', 'img', 'images', 'fonts']);

app.setName('简记');
if (process.platform === 'win32') app.setAppUserModelId('com.jianji.markdown');

const isMac = process.platform === 'darwin';

let win = null;
let isDirty = false;
let forceClose = false;
let startupFileArg = null;
let currentFileDir = null;
let currentFilePath = null;
let uiState = { theme: 'light', autoSave: true, chrome: null, lang: 'zh_CN' };

function t(key, params) {
  const pack = I18N[uiState.lang] || I18N.zh_CN;
  let text = uiState.lang === 'zh_CN'
    ? key
    : (pack.messages && pack.messages[key]) || I18N.en_US.messages[key] || key;
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.split(`{${name}}`).join(String(value));
    }
  }
  return text;
}

function themesDir() {
  return path.join(app.getPath('userData'), 'themes');
}

function draftsDir() {
  return path.join(app.getPath('userData'), 'drafts');
}

function draftFile(filePath) {
  let canonical = 'untitled';
  if (filePath) {
    canonical = path.resolve(filePath);
    if (process.platform === 'win32') canonical = canonical.toLowerCase();
  }
  const key = crypto.createHash('sha1').update(canonical).digest('hex');
  return path.join(draftsDir(), `${key}.json`);
}

function clearDraft(filePath) {
  try {
    fsSync.unlinkSync(draftFile(filePath));
  } catch {
    /* 没有快照时忽略 */
  }
}

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  init();
}

function init() {
  startupFileArg = findMdArg(process.argv);

  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    if (win && !win.isDestroyed()) win.webContents.send('menu', 'open-path', filePath);
    else startupFileArg = filePath;
  });

  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'app',
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
    },
  ]);

  app.on('second-instance', (_event, argv) => {
    const target = findMdArg(argv);
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
      if (target) win.webContents.send('menu', 'open-path', target);
    }
  });

  app.whenReady().then(() => {
    registerAppProtocol();
    registerIpc();
    buildMenu();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

function findMdArg(argv) {
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue;
    try {
      const resolved = path.resolve(arg);
      if (fsSync.statSync(resolved).isFile() && MD_EXTS.has(path.extname(resolved).toLowerCase())) {
        return resolved;
      }
    } catch {
      /* 忽略不存在的参数 */
    }
  }
  return null;
}

function registerAppProtocol() {
  protocol.handle('app', (request) => {
    let rel = '/';
    let url = null;
    try {
      url = new URL(request.url);
      rel = decodeURIComponent(url.pathname) || '/';
    } catch {
      return new Response('Bad request', { status: 400 });
    }
    if (rel === '/') rel = '/index.html';

    // ?raw=1 返回未改写选择器的原主题，供简单解析（配色、字体、选择器探测）使用
    if (rel.startsWith('/__themes/')) return serveThemeAsset(rel, url.searchParams.get('raw') === '1');

    const inRenderer = path.normalize(path.join(RENDERER_DIR, rel));
    if (inRenderer === RENDERER_DIR || inRenderer.startsWith(RENDERER_DIR + path.sep)) {
      if (fsSync.existsSync(inRenderer) && fsSync.statSync(inRenderer).isFile()) {
        return net.fetch(pathToFileURL(inRenderer).toString()).then((res) => {
          // 开发时改完样式直接刷新就能生效
          if (!process.env.JIANJI_DEBUG) return res;
          const headers = new Headers(res.headers);
          headers.set('Cache-Control', 'no-store');
          return new Response(res.body, { status: res.status, headers });
        });
      }
    }

    // 文档所在目录里的相对资源（如 assets/xxx.png）
    if (currentFileDir) {
      const inDocDir = path.normalize(path.join(currentFileDir, rel));
      if (fsSync.existsSync(inDocDir) && fsSync.statSync(inDocDir).isFile()) {
        return net.fetch(pathToFileURL(inDocDir).toString());
      }
    }

    return new Response('Not found', { status: 404 });
  });
}

async function serveThemeAsset(rel, raw = false) {
  const match = /^\/__themes\/([\w.-]+)\/(.+)$/.exec(rel);
  if (!match) return new Response('Bad request', { status: 400 });

  // 内置主题随安装包分发，与用户导入的主题共用 __themes 地址
  const builtin = path.join(BUILTIN_THEMES_DIR, match[1]);
  const root = fsSync.existsSync(builtin) ? builtin : path.join(themesDir(), match[1]);
  const target = path.normalize(path.join(root, match[2]));
  if (target !== root && !target.startsWith(root + path.sep)) {
    return new Response('Forbidden', { status: 403 });
  }

  try {
    const stat = await fs.stat(target);
    if (!stat.isFile()) return new Response('Not found', { status: 404 });
    if (/\.css$/i.test(target)) {
      const css = await fs.readFile(target, 'utf-8');
      return new Response(raw ? css : adaptTyporaCss(css), {
        headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-cache' },
      });
    }
    return net.fetch(pathToFileURL(target).toString());
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

function createWindow() {
  nativeTheme.themeSource = uiState.theme;

  const windowOptions = {
    width: 1120,
    height: 820,
    minWidth: 760,
    minHeight: 480,
    show: false,
    backgroundColor: windowBackgroundColor(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  };
  if (isMac) {
    windowOptions.titleBarStyle = 'hiddenInset';
  } else {
    windowOptions.titleBarStyle = 'hidden';
    windowOptions.titleBarOverlay = titleBarOverlayOptions(uiState.theme);
  }

  win = new BrowserWindow(windowOptions);

  if (!isMac) win.setMenuBarVisibility(false);

  win.once('ready-to-show', () => win.show());
  win.on('close', onWindowClose);
  win.on('closed', () => {
    win = null;
  });

  win.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  if (process.env.JIANJI_DEBUG) {
    win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
      console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`);
    });
    win.webContents.on('render-process-gone', (_event, details) => {
      console.error('[renderer] 进程退出', details);
    });
  }

  win.loadURL('app://local/index.html');
}

function titleBarOverlayOptions(theme) {
  return theme === 'dark'
    ? { color: '#1d2125', symbolColor: '#c9d1d9', height: 40 }
    : { color: '#f6f8fa', symbolColor: '#57606a', height: 40 };
}

function normalizeChrome(chrome) {
  if (!chrome) return null;
  const isHex = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  if (!isHex(chrome.bg) || !isHex(chrome.symbol)) return null;
  return { bg: chrome.bg, symbol: chrome.symbol };
}

function windowBackgroundColor() {
  return uiState.chrome ? uiState.chrome.bg : uiState.theme === 'dark' ? '#24292e' : '#ffffff';
}

function applyWindowChrome() {
  if (!win || win.isDestroyed()) return;
  win.setBackgroundColor(windowBackgroundColor());
  if (isMac) return;
  const overlay = titleBarOverlayOptions(uiState.theme);
  if (uiState.chrome) {
    overlay.color = uiState.chrome.bg;
    overlay.symbolColor = uiState.chrome.symbol;
  }
  win.setTitleBarOverlay(overlay);
}

function send(cmd, arg) {
  if (win && !win.isDestroyed()) win.webContents.send('menu', cmd, arg);
}

function compareVersions(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split(/[.+-]/).map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split(/[.+-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return diff > 0 ? 1 : -1;
  }
  return 0;
}

async function onWindowClose(event) {
  if (forceClose || !isDirty || !win) return;
  event.preventDefault();

  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    title: t('未保存的修改'),
    message: t('当前文档有未保存的修改，是否保存后关闭？'),
    buttons: [t('保存'), t('不保存'), t('取消')],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  });

  if (response === 2) return;
  if (response === 1) {
    clearDraft(currentFilePath);
    forceClose = true;
    win.close();
    return;
  }

  const saved = await askRendererSave();
  if (saved) {
    forceClose = true;
    win.close();
  }
}

function askRendererSave() {
  return new Promise((resolve) => {
    if (!win) return resolve(false);
    const timer = setTimeout(() => {
      cleanup();
      resolve(false);
    }, 120000);
    const handler = (_event, ok) => {
      cleanup();
      resolve(!!ok);
    };
    function cleanup() {
      clearTimeout(timer);
      ipcMain.removeListener('ui:save-result', handler);
    }
    ipcMain.once('ui:save-result', handler);
    win.webContents.send('ui:request-save');
  });
}

function buildMenu() {
  const template = [
    {
      label: t('文件'),
      submenu: [
        { label: t('新建'), accelerator: 'CmdOrCtrl+N', click: () => send('new') },
        { label: t('打开…'), accelerator: 'CmdOrCtrl+O', click: () => send('open') },
        { type: 'separator' },
        { label: t('保存'), accelerator: 'CmdOrCtrl+S', click: () => send('save') },
        { label: t('另存为…'), accelerator: 'CmdOrCtrl+Shift+S', click: () => send('save-as') },
        { label: t('导出 HTML…'), accelerator: 'CmdOrCtrl+Shift+E', click: () => send('export-html') },
        { label: t('导出 PDF…'), accelerator: 'CmdOrCtrl+Shift+P', click: () => send('export-pdf') },
        { type: 'separator' },
        { label: t('退出'), role: 'quit' },
      ],
    },
    {
      label: t('编辑'),
      submenu: [
        { label: t('撤销'), role: 'undo' },
        { label: t('重做'), role: 'redo' },
        { type: 'separator' },
        { label: t('剪切'), role: 'cut' },
        { label: t('复制'), role: 'copy' },
        { label: t('粘贴'), role: 'paste' },
        { label: t('全选'), role: 'selectAll' },
        { type: 'separator' },
        { label: t('查找'), accelerator: 'CmdOrCtrl+F', click: () => send('find') },
        { label: t('替换'), accelerator: 'CmdOrCtrl+H', click: () => send('replace') },
      ],
    },
    {
      label: t('视图'),
      submenu: [
        { label: t('主题…'), click: () => send('themes-panel') },
        {
          label: t('深色主题'),
          type: 'checkbox',
          checked: uiState.theme === 'dark',
          click: (item) => send('theme', item.checked ? 'dark' : 'light'),
        },
        {
          label: t('自动保存'),
          type: 'checkbox',
          checked: uiState.autoSave,
          click: (item) => send('autosave', item.checked),
        },
        { type: 'separator' },
        { label: t('设置…'), click: () => send('settings-panel') },
        { type: 'separator' },
        { label: t('放大'), role: 'zoomIn' },
        { label: t('缩小'), role: 'zoomOut' },
        { label: t('重置缩放'), role: 'resetZoom' },
        { type: 'separator' },
        { label: t('全屏'), role: 'togglefullscreen' },
        { label: t('重新加载'), role: 'reload' },
        ...(process.env.JIANJI_DEBUG
          ? [{ label: t('开发者工具'), role: 'toggleDevTools', accelerator: 'F12' }]
          : []),
      ],
    },
    {
      label: t('帮助'),
      submenu: [
        { label: t('关于简记'), click: () => send('about-panel') },
        { type: 'separator' },
        { label: t('项目主页'), click: () => shell.openExternal('https://github.com/charayzhang/MarkNote') },
        { label: t('问题反馈'), click: () => shell.openExternal('https://github.com/charayzhang/MarkNote/issues') },
        { label: t('下载最新版本'), click: () => shell.openExternal('https://github.com/charayzhang/MarkNote/releases/latest') },
      ],
    },
  ];

  if (isMac) {
    template.unshift({
      label: t('简记'),
      submenu: [
        { label: t('关于简记'), click: () => send('about-panel') },
        { type: 'separator' },
        { role: 'hide', label: t('隐藏简记') },
        { role: 'hideOthers', label: t('隐藏其他') },
        { role: 'unhide', label: t('全部显示') },
        { type: 'separator' },
        { role: 'quit', label: t('退出简记') },
      ],
    });
  }

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpc() {
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('app:installer-language', () => readInstallerLanguage());

  ipcMain.handle('update:check', async () => {
    let latest = null;
    try {
      const res = await net.fetch('https://cdn.jsdelivr.net/gh/charayzhang/MarkNote@latest/package.json', {
        signal: AbortSignal.timeout(8000),
        headers: { 'User-Agent': 'MarkNote' },
      });
      if (res.ok) {
        const data = await res.json();
        if (typeof data.version === 'string') latest = data.version;
      }
    } catch {
      /* jsDelivr 不可达时改用 GitHub */
    }
    if (!latest) {
      try {
        const res = await net.fetch('https://github.com/charayzhang/MarkNote/releases/latest', {
          redirect: 'follow',
          signal: AbortSignal.timeout(8000),
          headers: { 'User-Agent': 'MarkNote' },
        });
        const match = /\/tag\/v?([0-9][^/?#]*)/i.exec(res.url || '');
        if (match) latest = match[1];
      } catch {
        /* 两个源都失败时按网络错误处理 */
      }
    }
    if (!latest) return { error: 'network' };
    const current = app.getVersion();
    return { latest, current, hasUpdate: compareVersions(latest, current) > 0 };
  });

  ipcMain.handle('draft:save', async (_event, payload) => {
    const filePath = payload && typeof payload.filePath === 'string' ? payload.filePath : null;
    const content = payload && typeof payload.content === 'string' ? payload.content : '';
    if (!content) return false;
    try {
      fsSync.mkdirSync(draftsDir(), { recursive: true });
      fsSync.writeFileSync(
        draftFile(filePath),
        JSON.stringify({ filePath, content, savedAt: Date.now() }),
        'utf8'
      );
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('draft:get', async (_event, payload) => {
    const filePath = payload && typeof payload.filePath === 'string' ? payload.filePath : null;
    try {
      const raw = fsSync.readFileSync(draftFile(filePath), 'utf8');
      const draft = JSON.parse(raw);
      return typeof draft.content === 'string' ? draft : null;
    } catch {
      return null;
    }
  });

  ipcMain.handle('draft:clear', async (_event, payload) => {
    clearDraft(payload && typeof payload.filePath === 'string' ? payload.filePath : null);
    return true;
  });

  ipcMain.handle('app:startup-file', async () => {
    const target = startupFileArg;
    startupFileArg = null;
    if (!target) return null;
    try {
      const content = await fs.readFile(target, 'utf-8');
      return { filePath: target, content };
    } catch {
      return null;
    }
  });

  ipcMain.handle('app:read-file', async (_event, filePath) => {
    if (typeof filePath !== 'string' || !filePath) return null;
    return fs.readFile(filePath, 'utf-8');
  });

  ipcMain.handle('file:open', async () => {
    const result = await dialog.showOpenDialog(win, {
      title: t('打开 Markdown 文件'),
      properties: ['openFile'],
      filters: [
        { name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd'] },
        { name: t('文本文件'), extensions: ['txt'] },
        { name: t('所有文件'), extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const filePath = result.filePaths[0];
    const content = await fs.readFile(filePath, 'utf-8');
    return { filePath, content };
  });

  ipcMain.handle('file:save', async (_event, payload) => {
    const { filePath, content, saveAs } = payload || {};
    let target = typeof filePath === 'string' ? filePath : null;

    if (!target || saveAs) {
      const result = await dialog.showSaveDialog(win, {
        title: saveAs ? t('另存为') : t('保存 Markdown 文件'),
        defaultPath: target || path.join(app.getPath('documents'), `${t('未命名')}.md`),
        filters: [
          { name: 'Markdown', extensions: ['md'] },
          { name: t('所有文件'), extensions: ['*'] },
        ],
      });
      if (result.canceled || !result.filePath) return null;
      target = result.filePath;
    }

    await fs.writeFile(target, typeof content === 'string' ? content : '', 'utf-8');
    return { filePath: target };
  });

  ipcMain.handle('file:export-html', async (_event, payload) => {
    const { html, suggestedName } = payload || {};
    const inDocDir = currentFileDir || app.getPath('documents');
    const result = await dialog.showSaveDialog(win, {
      title: t('导出 HTML'),
      defaultPath: path.join(inDocDir, sanitizeFilename(suggestedName) || `${t('未命名')}.html`),
      filters: [{ name: 'HTML', extensions: ['html'] }],
    });
    if (result.canceled || !result.filePath) return null;
    await fs.writeFile(result.filePath, typeof html === 'string' ? html : '', 'utf-8');
    return { filePath: result.filePath };
  });

  ipcMain.handle('file:export-pdf', async (_event, payload) => {
    const { html, suggestedName } = payload || {};
    if (typeof html !== 'string' || !html) return null;
    const inDocDir = currentFileDir || app.getPath('documents');
    const result = await dialog.showSaveDialog(win, {
      title: t('导出 PDF'),
      defaultPath: path.join(inDocDir, sanitizeFilename(suggestedName) || `${t('未命名')}.pdf`),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) return null;
    const pdf = await renderHtmlToPdf(html, inDocDir);
    await fs.writeFile(result.filePath, pdf);
    return { filePath: result.filePath };
  });

  ipcMain.handle('image:save', async (_event, payload) => {    const { base64, ext, dirPath } = payload || {};
    if (typeof base64 !== 'string' || !base64 || typeof dirPath !== 'string' || !dirPath) return null;
    const safeExt = /^\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(ext || '') ? ext.toLowerCase() : '.png';
    const assetsDir = path.join(dirPath, 'assets');
    await fs.mkdir(assetsDir, { recursive: true });
    const name = `img-${Date.now()}${safeExt}`;
    await fs.writeFile(path.join(assetsDir, name), Buffer.from(base64, 'base64'));
    return `assets/${name}`;
  });

  ipcMain.handle('clipboard:read-text', () => clipboard.readText());
  ipcMain.handle('clipboard:write-text', (_event, text) => {
    clipboard.writeText(String(text || ''));
  });

  ipcMain.handle('dialog:discard', async () => {
    if (!isDirty) return 'discard';
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      title: t('未保存的修改'),
      message: t('当前文档有未保存的修改，要继续吗？'),
      buttons: [t('保存'), t('不保存'), t('取消')],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    if (response === 1) clearDraft(currentFilePath);
    return ['save', 'discard', 'cancel'][response];
  });

  ipcMain.on('app:dirty', (_event, dirty) => {
    isDirty = !!dirty;
  });

  ipcMain.on('ui:menu-command', (_event, cmd) => {
    if (!win || win.isDestroyed()) return;
    const web = win.webContents;
    switch (cmd) {
      case 'undo': web.undo(); break;
      case 'redo': web.redo(); break;
      case 'cut': web.cut(); break;
      case 'copy': web.copy(); break;
      case 'paste': web.paste(); break;
      case 'selectall': web.selectAll(); break;
      case 'zoomin': web.setZoomLevel(web.getZoomLevel() + 0.5); break;
      case 'zoomout': web.setZoomLevel(web.getZoomLevel() - 0.5); break;
      case 'zoomreset': web.setZoomLevel(0); break;
      case 'fullscreen': win.setFullScreen(!win.isFullScreen()); break;
      case 'reload': web.reload(); break;
      case 'quit': win.close(); break;
      default: break;
    }
  });

  ipcMain.on('app:file-changed', (_event, filePath) => {
    currentFileDir = typeof filePath === 'string' && filePath ? path.dirname(filePath) : null;
    currentFilePath = typeof filePath === 'string' && filePath ? filePath : null;
  });

  ipcMain.on('ui:state', (_event, state) => {
    if (!state) return;
    uiState = {
      theme: state.theme === 'dark' ? 'dark' : 'light',
      autoSave: state.autoSave !== false,
      chrome: normalizeChrome(state.chrome),
      lang: I18N[state.lang] ? state.lang : uiState.lang,
    };
    nativeTheme.themeSource = uiState.theme;
    applyWindowChrome();
    buildMenu();
  });

  ipcMain.handle('themes:list', async () => listUserThemes());

  ipcMain.handle('themes:import', async () => importUserTheme());

  ipcMain.handle('themes:open-folder', async () => {
    const dir = themesDir();
    await fs.mkdir(dir, { recursive: true });
    await shell.openPath(dir);
    return dir;
  });
}

async function listUserThemes() {
  const dir = themesDir();
  try {
    await fs.mkdir(dir, { recursive: true });
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const themes = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const cssPath = path.join(dir, entry.name, 'theme.css');
      if (!fsSync.existsSync(cssPath)) continue;
      let name = entry.name;
      try {
        const meta = JSON.parse(await fs.readFile(path.join(dir, entry.name, 'theme.json'), 'utf-8'));
        if (typeof meta.name === 'string' && meta.name.trim()) name = meta.name.trim();
      } catch {
        /* 没有元数据时用目录名 */
      }
      themes.push({ id: entry.name, name });
    }
    return themes.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
  } catch {
    return [];
  }
}

async function importUserTheme() {
  const result = await dialog.showOpenDialog(win, {
    title: t('导入 Typora 主题'),
    properties: ['openFile'],
    filters: [{ name: t('Typora 主题'), extensions: ['css'] }],
  });
  if (result.canceled || !result.filePaths[0]) return null;

  const source = result.filePaths[0];
  const base = path.basename(source, path.extname(source));
  const id = themeIdFor(base);
  const destDir = path.join(themesDir(), id);
  const sourceDir = path.dirname(source);

  await fs.mkdir(destDir, { recursive: true });
  await fs.copyFile(source, path.join(destDir, 'theme.css'));

  // 主题常把字体/图片放在同名文件夹、assets、img 等目录里，优先按 CSS 里的引用补齐
  const refs = new Set();
  try {
    const cssText = await fs.readFile(source, 'utf-8');
    const pattern = /(?:url\(\s*(["']?)([^"')\s]+)\1\s*\)|@import\s+(?:url\(\s*)?(["'])([^"']+)\3)/gi;
    let match;
    while ((match = pattern.exec(cssText))) {
      const value = (match[2] || match[4] || '').trim();
      if (!value || /^(data:|https?:|app:|\/\/|#)/i.test(value)) continue;
      const top = value.split(/[?#]/)[0].replace(/^\.\//, '').split('/')[0];
      if (top && top !== '.' && top !== '..' && /^[^\\/:*?"<>|]+$/.test(top)) refs.add(top);
    }
  } catch {
    /* 读不到源码时只按约定目录复制 */
  }

  const copyNames = new Set([base, ...THEME_ASSET_DIRS, ...refs]);
  copyNames.delete('theme.css');
  for (const name of copyNames) {
    const from = path.join(sourceDir, name);
    const to = path.join(destDir, name);
    try {
      const stat = fsSync.statSync(from);
      if (stat.isDirectory()) {
        await fs.cp(from, to, { recursive: true });
      } else if (stat.isFile()) {
        await fs.copyFile(from, to);
      }
    } catch {
      /* 引用不存在时忽略 */
    }
  }

  // 直接放在 css 旁边的图片、字体也一起带走
  try {
    const entries = await fs.readdir(sourceDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !THEME_ASSET_EXTS.test(entry.name)) continue;
      await fs.copyFile(path.join(sourceDir, entry.name), path.join(destDir, entry.name));
    }
  } catch {
    /* 读取源目录失败时忽略 */
  }

  await fs.writeFile(
    path.join(destDir, 'theme.json'),
    JSON.stringify({ name: base, source, importedAt: new Date().toISOString() }, null, 2),
    'utf-8'
  );

  return { id, name: base };
}

function themeIdFor(name) {
  const slug = String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return `user-${slug || Date.now()}`;
}

async function renderHtmlToPdf(html, baseDir) {
  // 文档里的相对资源（如 assets/xxx.png）要能解析，临时文件放在文档同目录
  const tmpPath = path.join(baseDir, `.简记导出-${process.pid}-${Date.now()}.html`);
  let pdfWin = null;
  try {
    await fs.writeFile(tmpPath, html, 'utf-8');
    pdfWin = new BrowserWindow({
      show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    await pdfWin.loadFile(tmpPath);
    await pdfWin.webContents.executeJavaScript(`
      Promise.all(Array.from(document.images).map((img) =>
        img.complete ? null : new Promise((resolve) => { img.onload = img.onerror = resolve; })
      )).then(() => (document.fonts && document.fonts.ready) || null)
    `);
    return await pdfWin.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 },
    });
  } finally {
    if (pdfWin && !pdfWin.isDestroyed()) pdfWin.destroy();
    fs.unlink(tmpPath).catch(() => {});
  }
}

function sanitizeFilename(name) {
  if (typeof name !== 'string') return '';
  return path.basename(name).replace(/[\u0000-\u001f]/g, '');
}
