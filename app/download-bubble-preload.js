'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aeroBubble', {
  ready: () => ipcRenderer.send('download-bubble:ready'),
  close: () => ipcRenderer.send('download-bubble:close'),
  action: (id, action) => ipcRenderer.send('download-action', { id, action }),
  onDownloads: (cb) => ipcRenderer.on('bubble-downloads', (e, items) => cb(items)),
});
