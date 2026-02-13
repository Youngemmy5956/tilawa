const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tilawa', {
  fetchAyah:       (n)  => ipcRenderer.invoke('fetch-ayah', n),
  getRandomNumber: ()   => ipcRenderer.invoke('get-random-number'),
  fetchSurahList:  ()   => ipcRenderer.invoke('fetch-surah-list'),
  fetchSurah:      (n)  => ipcRenderer.invoke('fetch-surah', n),
  searchAyahs:     (q)  => ipcRenderer.invoke('search-ayahs', q),
  minimize: () => ipcRenderer.send('window-minimize'),
  hide:     () => ipcRenderer.send('window-hide'),
  close:    () => ipcRenderer.send('window-close'),
  onFetchNew: (cb) => ipcRenderer.on('fetch-new-ayah', cb)
});
