const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('xpmAdblock', {
  call: (action, payload) => ipcRenderer.invoke('xpm-adblock', action, payload),
});
