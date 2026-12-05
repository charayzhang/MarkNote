'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const src = path.join(root, 'node_modules', 'vditor', 'dist');
const dest = path.join(root, 'renderer', 'vditor', 'dist');

if (!fs.existsSync(src)) {
  console.warn('[vendor] 未找到 node_modules/vditor，跳过资源复制');
  process.exit(0);
}

fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(dest, { recursive: true });
fs.cpSync(src, dest, { recursive: true });
console.log('[vendor] vditor 资源已复制到 renderer/vditor/dist');
