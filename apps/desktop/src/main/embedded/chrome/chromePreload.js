const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('xpmBrowser', {
  send: (action, payload) => ipcRenderer.send('xpm-browser', action, payload),
  onState: (callback) => ipcRenderer.on('xpm-browser:state', (_event, state) => callback(state)),
  onToast: (callback) => ipcRenderer.on('xpm-browser:toast', (_event, message) => callback(message)),
  onFocusUrl: (callback) => ipcRenderer.on('xpm-browser:focusUrl', () => callback()),
  platform: process.platform,
});
