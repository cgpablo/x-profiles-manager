const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('xpmPopup', {
  send: (action, payload) => ipcRenderer.send('xpm-popup', action, payload),
  onState: (callback) => ipcRenderer.on('xpm-popup:state', (_event, state) => callback(state)),
});
