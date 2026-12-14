const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('xpmYoutube', {
  call: (action, payload) => ipcRenderer.invoke('xpm-youtube', action, payload),
  onState: (callback) => ipcRenderer.on('xpm-youtube:state', (_event, state) => callback(state)),
});
