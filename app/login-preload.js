'use strict';

// Bridge for the Portalicious logon screen. The page cannot touch Node, so it
// asks the main process to open the browser window or to quit.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('portalicious', {
  logonState: () => ipcRenderer.invoke('logon:state'),
  logonSubmit: (password) => ipcRenderer.invoke('logon:submit', { password }),
  logonDone: () => ipcRenderer.send('logon-done'),
  quit: () => ipcRenderer.send('logon-quit'),
});
