// Preload: the safe bridge between the app window and the system.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pathway', {
  versions: {
    app: ipcRenderer.sendSync('app-version'),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  openPage: (url) => ipcRenderer.invoke('open-page', url),
  progress: {
    load: () => ipcRenderer.sendSync('store-load', 'progress'),
    save: (text) => ipcRenderer.sendSync('store-save', 'progress', text),
  },
  store: {
    load: (name) => ipcRenderer.sendSync('store-load', name),
    save: (name, text) => ipcRenderer.sendSync('store-save', name, text),
  },
  games: {
    player: (site, username) => ipcRenderer.invoke('games-player', site, username),
    rating: (site, username) => ipcRenderer.invoke('games-rating', site, username),
    list: (site, username, options) => ipcRenderer.invoke('games-list', site, username, options),
    open: (url) => ipcRenderer.invoke('games-open', url),
  },
  coach: {
    hasKey: () => ipcRenderer.invoke('coach-has-key'),
    setKey: (key) => ipcRenderer.invoke('coach-set-key', key),
    removeKey: () => ipcRenderer.invoke('coach-remove-key'),
    openKeyPage: () => ipcRenderer.invoke('coach-open-key-page'),
    stop: (id) => ipcRenderer.send('coach-stop', id),
    ask: async (id, request, onText) => {
      const listener = (_event, from, text) => {
        if (from === id) onText(text);
      };
      ipcRenderer.on('coach-text', listener);
      try {
        return await ipcRenderer.invoke('coach-ask', id, request);
      } finally {
        ipcRenderer.removeListener('coach-text', listener);
      }
    },
  },
});
