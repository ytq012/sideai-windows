const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('sideai', Object.freeze({
  getState: () => ipcRenderer.invoke('state'),
  settings: open => ipcRenderer.invoke('settings', !!open),
  update: patch => ipcRenderer.invoke('update', patch),
  togglePin: () => ipcRenderer.invoke('pin'),
  action: action => ipcRenderer.invoke('action', action),
  onState: callback => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('state', listener);
    return () => ipcRenderer.removeListener('state', listener);
  }
}));
