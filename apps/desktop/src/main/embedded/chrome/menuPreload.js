const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('xpmMenu', {
  send: (action, payload) => ipcRenderer.send('xpm-menu', action, payload),
  onState: (callback) => ipcRenderer.on('xpm-menu:state', (_event, state) => callback(state)),
});
