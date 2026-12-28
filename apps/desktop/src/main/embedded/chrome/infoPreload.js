const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('xpmInfo', {
  send: (action, payload) => ipcRenderer.send('xpm-info', action, payload),
  onState: (callback) => ipcRenderer.on('xpm-info:state', (_event, state) => callback(state)),
});
