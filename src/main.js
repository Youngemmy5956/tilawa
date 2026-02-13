const { app, BrowserWindow, Tray, Menu, nativeImage, Notification, ipcMain } = require('electron');
const path = require('path');
const https = require('https');
const fs = require('fs');

process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true';

let mainWindow = null;
let tray = null;
let rotationInterval = null;

const TOTAL_AYAHS = 6236;
const ROTATION_INTERVAL_MS = 2 * 60 * 1000;

// Simple JSON store
const storePath = path.join(app.getPath('userData'), 'tilawa-store.json');
function readStore() {
  try { if (fs.existsSync(storePath)) return JSON.parse(fs.readFileSync(storePath, 'utf-8')); } catch(e){}
  return {};
}
function writeStore(data) {
  try { fs.writeFileSync(storePath, JSON.stringify(data, null, 2), 'utf-8'); } catch(e){}
}

// Generic fetch helper
function httpsGet(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => { try { resolve(JSON.parse(data)); } catch(e) { reject(e); } });
      res.on('error', reject);
    }).on('error', reject);
  });
}

// Fetch single ayah (Arabic + English)
async function fetchAyah(ayahNumber) {
  const json = await httpsGet(`https://api.alquran.cloud/v1/ayah/${ayahNumber}/editions/quran-uthmani,en.asad`);
  if (json.code !== 200 || !json.data || json.data.length < 2) throw new Error('Bad API response');
  const arabic = json.data[0];
  const english = json.data[1];
  return {
    ayahNumber,
    arabic: arabic.text,
    english: english.text,
    surah: arabic.surah.englishName,
    surahArabic: arabic.surah.name,
    surahMeaning: arabic.surah.englishNameTranslation,
    ayah: arabic.numberInSurah,
    surahNumber: arabic.surah.number,
    revelationPlace: arabic.surah.revelationType,
    totalAyahs: arabic.surah.numberOfAyahs
  };
}

// Fetch full surah list
async function fetchSurahList() {
  const json = await httpsGet('https://api.alquran.cloud/v1/surah');
  if (json.code !== 200) throw new Error('Failed to fetch surah list');
  return json.data;
}

// Fetch entire surah with both editions
async function fetchSurah(surahNumber) {
  const [arabic, english] = await Promise.all([
    httpsGet(`https://api.alquran.cloud/v1/surah/${surahNumber}/quran-uthmani`),
    httpsGet(`https://api.alquran.cloud/v1/surah/${surahNumber}/en.asad`)
  ]);
  if (arabic.code !== 200 || english.code !== 200) throw new Error('Failed to fetch surah');
  const ayahs = arabic.data.ayahs.map((a, i) => ({
    number: a.numberInSurah,
    arabic: a.text,
    english: english.data.ayahs[i]?.text || ''
  }));
  return {
    number: arabic.data.number,
    name: arabic.data.name,
    englishName: arabic.data.englishName,
    englishMeaning: arabic.data.englishNameTranslation,
    revelationType: arabic.data.revelationType,
    totalAyahs: arabic.data.numberOfAyahs,
    ayahs
  };
}

// Search ayahs by keyword
async function searchAyahs(keyword) {
  const json = await httpsGet(`https://api.alquran.cloud/v1/search/${encodeURIComponent(keyword)}/all/en.asad`);
  if (json.code !== 200) return [];
  return (json.data?.matches || []).slice(0, 20).map(m => ({
    ayahNumber: m.number,
    arabic: m.text,
    english: m.text,
    surah: m.surah.englishName,
    surahNumber: m.surah.number,
    ayah: m.numberInSurah,
    surahMeaning: m.surah.englishNameTranslation,
    revelationPlace: m.surah.revelationType
  }));
}

function getRandomAyahNumber() {
  return Math.floor(Math.random() * TOTAL_AYAHS) + 1;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 920, height: 660,
    minWidth: 760, minHeight: 560,
    frame: false,
    transparent: true,
    vibrancy: 'under-window',
    visualEffectState: 'active',
    titleBarStyle: 'hidden',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    show: false,
    backgroundColor: '#00000000'
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => mainWindow = null);
}

function createTray() {
  const icon = nativeImage.createEmpty();
  tray = new Tray(icon);
  const menu = Menu.buildFromTemplate([
    { label: '📖 Open Tilawa', click: () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } else createWindow(); }},
    { type: 'separator' },
    { label: '🔄 New Ayah Now', click: () => { if (mainWindow) mainWindow.webContents.send('fetch-new-ayah'); }},
    { type: 'separator' },
    { label: '❌ Quit', click: () => app.quit() }
  ]);
  tray.setToolTip('Tilawa – Daily Quran Verses · by Nwamini Emmanuel O.');
  tray.setContextMenu(menu);
  tray.on('click', () => {
    if (mainWindow) mainWindow.isVisible() ? mainWindow.hide() : mainWindow.show();
    else createWindow();
  });
}

function sendDailyNotification() {
  const store = readStore();
  const today = new Date().toISOString().split('T')[0];
  if (store.lastNotifDate === today) return;
  fetchAyah(getRandomAyahNumber()).then(data => {
    const n = new Notification({
      title: '📖 Tilawa – Daily Quran Verse',
      body: `${data.english.substring(0, 120)}…\n— ${data.surah} ${data.surahNumber}:${data.ayah}\n\nDaily Quran Verses by Nwamini Emmanuel O.`,
      silent: false
    });
    n.show();
    n.on('click', () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } else createWindow(); });
    store.lastNotifDate = today;
    writeStore(store);
  }).catch(console.error);
}

function startRotation() {
  if (rotationInterval) clearInterval(rotationInterval);
  rotationInterval = setInterval(() => {
    if (mainWindow?.webContents) mainWindow.webContents.send('fetch-new-ayah');
  }, ROTATION_INTERVAL_MS);
}

function scheduleDailyNotification() {
  setInterval(() => {
    const now = new Date();
    if (now.getHours() === 8 && now.getMinutes() === 0) sendDailyNotification();
  }, 60000);
  if (new Date().getHours() === 8) sendDailyNotification();
}

// IPC
ipcMain.handle('fetch-ayah',        (_, n) => fetchAyah(n || getRandomAyahNumber()));
ipcMain.handle('get-random-number', ()    => getRandomAyahNumber());
ipcMain.handle('fetch-surah-list',  ()    => fetchSurahList());
ipcMain.handle('fetch-surah',       (_, n) => fetchSurah(n));
ipcMain.handle('search-ayahs',      (_, q) => searchAyahs(q));
ipcMain.on('window-minimize', () => mainWindow?.minimize());
ipcMain.on('window-hide',     () => mainWindow?.hide());
ipcMain.on('window-close',    () => app.quit());

app.whenReady().then(() => {
  createWindow();
  createTray();
  startRotation();
  scheduleDailyNotification();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => {});
app.on('before-quit', () => { if (rotationInterval) clearInterval(rotationInterval); });
