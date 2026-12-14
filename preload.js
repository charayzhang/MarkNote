'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  startupFile: () => ipcRenderer.invoke('app:startup-file'),
  appVersion: () => ipcRenderer.invoke('app:version'),
  installerLanguage: () => ipcRenderer.invoke('app:installer-language'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  saveDraft: (payload) => ipcRenderer.invoke('draft:save', payload),
  getDraft: (payload) => ipcRenderer.invoke('draft:get', payload),
  clearDraft: (payload) => ipcRenderer.invoke('draft:clear', payload),
  openFile: () => ipcRenderer.invoke('file:open'),
  readFile: (filePath) => ipcRenderer.invoke('app:read-file', filePath),
  saveFile: (payload) => ipcRenderer.invoke('file:save', payload),
  exportHtml: (payload) => ipcRenderer.invoke('file:export-html', payload),
  exportPdf: (payload) => ipcRenderer.invoke('file:export-pdf', payload),
  saveImage: (payload) => ipcRenderer.invoke('image:save', payload),
  askDiscard: () => ipcRenderer.invoke('dialog:discard'),
  clipboardRead: () => ipcRenderer.invoke('clipboard:read-text'),
  clipboardWrite: (text) => ipcRenderer.invoke('clipboard:write-text', text),

  listThemes: () => ipcRenderer.invoke('themes:list'),
  importTheme: () => ipcRenderer.invoke('themes:import'),
  openThemesFolder: () => ipcRenderer.invoke('themes:open-folder'),

  setDirty: (dirty) => ipcRenderer.send('app:dirty', !!dirty),
  setFile: (filePath) => ipcRenderer.send('app:file-changed', filePath || null),
  uiState: (state) => ipcRenderer.send('ui:state', state),
  menuCommand: (cmd) => ipcRenderer.send('ui:menu-command', cmd),

  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || null;
    } catch {
      return null;
    }
  },

  onMenu: (callback) => ipcRenderer.on('menu', (_event, cmd, arg) => callback(cmd, arg)),
  onRequestSave: (callback) => ipcRenderer.on('ui:request-save', () => callback()),
  replySave: (ok) => ipcRenderer.send('ui:save-result', !!ok),
});
