'use strict';
const { app, BrowserWindow, WebContentsView, Tray, Menu, nativeImage, ipcMain,
  screen, nativeTheme, shell, dialog, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { PROVIDERS, sanitize, fitBounds, resolveDock, handleBounds, contains, isHttps, providerHost } = require('./core');
const { appearanceScript, harmonyCSS } = require('./website');

const testMode = process.argv.includes('--smoke-test');
const probeMode = process.argv.includes('--probe-websites');
app.setName('SideAI Beta3');
app.setPath('userData', path.join(app.getPath('appData'), testMode ? 'SideAI-Beta3-SmokeTest' : probeMode ? 'SideAI-Beta3-WebProbe' : 'SideAI'));
const single = app.requestSingleInstanceLock();
if (!single) app.quit();

let win, handle, tray, web, prefs, configFile, settingsOpen = false, quitting = false;
let collapsed = false, programmatic = false, movementTimer, saveTimer, poll;
let pageError = '', loading = true, pageStatus = 'loading', syncStatus = 'pending', cssKey;
let outsideSince = 0, expandedAt = 0, popupCount = 0, draggingAt = 0, contextOpen = false;
let shellReady = false, firstRun = false;
let trayMenu;
let handleRegion;
const popups = new Set();
const shellFile = path.join(__dirname, 'index.html');
const shellUrl = pathToFileURL(shellFile).href;

function dark() { return nativeTheme.shouldUseDarkColors; }
function state() {
  return { ...prefs, providers: PROVIDERS, settingsOpen, loading, pageError, pageStatus,
    dark: dark(), syncStatus, beta: 'Beta3', dock: prefs.dock, testMode };
}
function emit() {
  if (shellReady && win && !win.isDestroyed()) win.webContents.send('state', state());
  rebuildTray();
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 250);
}
function saveNow() {
  if (!prefs) return;
  try {
    fs.mkdirSync(path.dirname(configFile), { recursive: true });
    fs.writeFileSync(configFile + '.tmp', JSON.stringify(prefs, null, 2), 'utf8');
    fs.renameSync(configFile + '.tmp', configFile);
  } catch (e) { console.error('Preferences could not be saved:', e.message); }
}
function areaFor(bounds) {
  return screen.getDisplayMatching(bounds).workArea;
}
function setBounds(bounds) {
  programmatic = true;
  win.setBounds(bounds);
  programmatic = false;
  prefs.bounds = win.getBounds();
  prefs.displayId = screen.getDisplayMatching(prefs.bounds).id;
  layoutWeb();
}
function layoutWeb() {
  if (!web || !win) return;
  const [w, h] = win.getContentSize();
  web.setBounds({ x: 8, y: 58, width: Math.max(1, w - 16), height: Math.max(1, h - 66) });
}
function updateWebVisibility() {
  if (web && !win.isDestroyed()) web.setVisible(!settingsOpen && !pageError && !loading);
}
function placeHandle() {
  if (!prefs.dock || !prefs.bounds || !handle || handle.isDestroyed()) return;
  const b = handleBounds(prefs.bounds, areaFor(prefs.bounds), prefs.dock);
  handleRegion = Object.fromEntries(Object.entries(b).map(([k,v]) => [k, Math.round(v)]));
  handle.setBounds(handleRegion);
  // Windows may impose a larger minimum native window. Clip both paint and mouse
  // interaction to the exact 4-DIP strip; the remaining carrier is click-through.
  handle.setShape([{ x: 0, y: 0, width: handleRegion.width, height: handleRegion.height }]);
}
function expand(focus = false) {
  if (!win || win.isDestroyed()) return;
  collapsed = false;
  handle.hide();
  setBounds(fitBounds(prefs.bounds, areaFor(prefs.bounds), prefs.dock));
  focus ? win.show() : win.showInactive();
  expandedAt = Date.now();
  outsideSince = 0;
}
function collapse() {
  if (!prefs.dock || prefs.pinned || collapsed || popupCount || contextOpen) return;
  collapsed = true;
  settingsOpen = false;
  updateWebVisibility();
  placeHandle();
  handle.showInactive();
  win.hide();
  emit();
}
function tick(cursor = screen.getCursorScreenPoint(), now = Date.now()) {
  if (!win || win.isDestroyed() || !prefs.dock) return;
  if (collapsed) {
    if (handleRegion && contains(handleRegion, cursor)) expand(false);
    return;
  }
  if (!win.isVisible() || prefs.pinned || popupCount || contextOpen || now - draggingAt < 600) return;
  if (contains(win.getBounds(), cursor)) outsideSince = 0;
  else if (now - expandedAt > 1100) {
    if (!outsideSince) outsideSince = now;
    if (now - outsideSince >= 420) collapse();
  }
}
function settleWindow() {
  if (programmatic || collapsed || win.isDestroyed()) return;
  const b = win.getBounds();
  const area = areaFor(b);
  prefs.dock = resolveDock(b, area, prefs.dockMode);
  setBounds(fitBounds(b, area, prefs.dock));
  placeHandle();
  save(); emit();
}
function movement() {
  layoutWeb();
  if (programmatic || collapsed) return;
  draggingAt = Date.now();
  clearTimeout(movementTimer);
  movementTimer = setTimeout(settleWindow, 240);
}

function rebuildTray() {
  if (!tray || tray.isDestroyed() || !prefs) return;
  const en = prefs.language === 'en';
  tray.setToolTip(`SideAI Beta3 · ${PROVIDERS[prefs.provider].name}`);
  trayMenu = Menu.buildFromTemplate([
    { label: en ? 'Show SideAI' : '显示窗口', click: () => expand(true) },
    { label: en ? 'Settings' : '设置', click: () => openSettings(true) },
    { label: en ? 'Keep expanded' : '固定展开', type: 'checkbox', checked: prefs.pinned, click: () => togglePin() },
    { type: 'separator' },
    { label: en ? 'Switch platform' : '切换平台', submenu: Object.entries(PROVIDERS).map(([id,p]) => ({
      label: p.name, type: 'radio', checked: prefs.provider === id, click: () => { expand(true); updatePrefs({ provider: id }); }
    })) },
    { label: en ? 'Docking' : '停靠方式', submenu: ['left', 'right', 'top', 'auto'].map((mode, i) => ({
      label: (en ? ['Left', 'Right', 'Top', 'Automatic'] : ['左侧', '右侧', '顶部', '自动识别'])[i],
      type: 'radio', checked: prefs.dockMode === mode, click: () => updatePrefs({ dockMode: mode })
    })) },
    { type: 'separator' },
    { label: en ? 'Quit SideAI' : '退出软件', click: () => { quitting = true; app.quit(); } }
  ]);
  tray.setContextMenu(trayMenu);
}
function togglePin() {
  prefs.pinned = !prefs.pinned;
  expand(false); save(); emit();
  return state();
}
function openSettings(open) {
  if (open) expand(true);
  settingsOpen = open;
  outsideSince = 0; expandedAt = Date.now();
  updateWebVisibility(); emit();
  return state();
}
function configureSession(ses) {
  // Website permissions stay explicit; allow only clipboard reads while the visible app is focused.
  const allowed = permission => permission === 'clipboard-sanitized-write';
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(allowed(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => allowed(permission));
  ses.on('will-download', (_event, item) => {
    // Electron's normal Save As dialog chooses a destination; no silent overwrite.
    item.setSaveDialogOptions({ title: prefs.language === 'en' ? 'Save download' : '保存下载文件' });
  });
}
function guardContents(wc) {
  wc.on('will-navigate', (event, url) => { if (!isHttps(url)) event.preventDefault(); });
  wc.on('will-redirect', (event, url) => { if (!isHttps(url)) event.preventDefault(); });
  wc.setWindowOpenHandler(({ url }) => {
    if (!isHttps(url)) return { action: 'deny' };
    return { action: 'allow', overrideBrowserWindowOptions: {
      width: 620, height: 760, autoHideMenuBar: true, title: 'SideAI · 登录 / 网页',
      parent: win, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true }
    }};
  });
  wc.on('did-create-window', child => {
    popupCount++; popups.add(child);
    child.setMenu(null); guardContents(child.webContents);
    child.on('closed', () => { popupCount--; popups.delete(child); expandedAt = Date.now(); outsideSince = 0; });
  });
}
async function applyWebsiteAppearance() {
  if (!web || web.webContents.isDestroyed() || !providerHost(prefs.provider, web.webContents.getURL()) || testMode) return;
  const current = web;
  try {
    if (cssKey) { await current.webContents.removeInsertedCSS(cssKey).catch(() => {}); cssKey = undefined; }
    await current.webContents.executeJavaScript(appearanceScript({ dark: dark(), provider: prefs.provider, sync: prefs.syncWebsite }));
    if (prefs.harmony) cssKey = await current.webContents.insertCSS(harmonyCSS(dark()));
    if (current !== web) return;
    // Changing the document's lang does not translate a site. Do not pretend language sync succeeded.
    syncStatus = prefs.syncWebsite ? 'partial' : 'off';
  } catch { if (current === web) syncStatus = 'unavailable'; }
  emit();
}
function closeProvider() {
  for (const child of popups) child.close();
  if (!web) return;
  const old = web; web = undefined; cssKey = undefined;
  win.contentView.removeChildView(old);
  if (!old.webContents.isDestroyed()) old.webContents.close();
}
async function loadProvider() {
  closeProvider();
  const id = prefs.provider;
  loading = true; pageError = ''; pageStatus = 'loading'; syncStatus = 'pending';
  const ses = session.fromPartition(`persist:sideai-${id}`);
  configureSession(ses);
  ses.setUserAgent(ses.getUserAgent(), prefs.syncWebsite ? prefs.language : '');
  const current = new WebContentsView({ webPreferences: {
    session: ses, nodeIntegration: false, contextIsolation: true, sandbox: true,
    webSecurity: true, allowRunningInsecureContent: false, spellcheck: true
  }});
  web = current;
  current.setBackgroundColor(dark() ? '#18181c' : '#ffffff');
  win.contentView.addChildView(current);
  current.setBorderRadius(8);
  layoutWeb(); updateWebVisibility();
  const wc = current.webContents;
  guardContents(wc);
  wc.on('did-start-loading', () => { if (web !== current) return; loading = true; emit(); });
  wc.on('did-stop-loading', () => { if (web !== current) return; loading = false; updateWebVisibility(); emit(); });
  wc.on('did-finish-load', () => {
    if (web !== current) return;
    pageError = ''; loading = false; pageStatus = 'ready';
    updateWebVisibility(); emit(); applyWebsiteAppearance();
  });
  wc.on('did-navigate-in-page', () => { if (web === current) applyWebsiteAppearance(); });
  wc.on('did-fail-load', (_event, code, description, _url, mainFrame) => {
    if (web !== current || !mainFrame || code === -3) return;
    pageError = `${description} (${code})`; pageStatus = 'error'; loading = false;
    updateWebVisibility(); emit();
  });
  wc.on('render-process-gone', () => {
    if (web !== current) return;
    pageError = 'PAGE_PROCESS_EXITED'; pageStatus = 'error'; loading = false;
    updateWebVisibility(); emit();
  });
  wc.on('context-menu', (_event, params) => {
    const items = [];
    if (params.isEditable) items.push({ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' });
    else if (params.selectionText) items.push({ role: 'copy' });
    if (isHttps(params.linkURL)) items.push({ label: prefs.language === 'en' ? 'Open link in browser' : '在浏览器打开链接', click: () => shell.openExternal(params.linkURL) });
    items.push({ type: 'separator' }, { label: prefs.language === 'en' ? 'Reload page' : '刷新网页', click: () => wc.reload() });
    contextOpen = true;
    Menu.buildFromTemplate(items).popup({ window: win, callback: () => { contextOpen = false; expandedAt = Date.now(); } });
  });
  emit();
  const url = testMode ? pathToFileURL(path.join(__dirname, 'test-page.html')).href : PROVIDERS[id].url;
  await wc.loadURL(url).catch(() => {});
}
function updatePrefs(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return state();
  const previous = prefs;
  const allowed = {};
  for (const k of ['provider','theme','language','harmony','syncWebsite','alwaysOnTop','dockMode']) if (Object.hasOwn(patch,k)) allowed[k] = patch[k];
  prefs = sanitize({ ...prefs, ...allowed });
  nativeTheme.themeSource = prefs.theme;
  win.setAlwaysOnTop(prefs.alwaysOnTop);
  if (prefs.dockMode !== previous.dockMode) {
    expand(true);
    settleWindow();
  }
  if (prefs.provider !== previous.provider) loadProvider();
  else if (prefs.language !== previous.language || prefs.syncWebsite !== previous.syncWebsite) {
    if (web) {
      const ses = web.webContents.session;
      ses.setUserAgent(ses.getUserAgent(), prefs.syncWebsite ? prefs.language : '');
      web.webContents.reload();
    }
  } else if (prefs.theme !== previous.theme || prefs.harmony !== previous.harmony) applyWebsiteAppearance();
  save(); emit();
  return state();
}
function setupIPC() {
  const safe = fn => (event, ...args) => {
    if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('Untrusted IPC caller');
    return fn(...args);
  };
  ipcMain.handle('state', safe(() => state()));
  ipcMain.handle('settings', safe(openSettings));
  ipcMain.handle('pin', safe(togglePin));
  ipcMain.handle('update', safe(updatePrefs));
  ipcMain.handle('action', safe(action => {
    if (action === 'reload') { loadProvider(); openSettings(false); }
    else if (action === 'browser') shell.openExternal(PROVIDERS[prefs.provider].url);
    else if (action === 'open-data') shell.openPath(app.getPath('userData'));
    return state();
  }));
}

async function createApp() {
  configFile = path.join(app.getPath('userData'), 'preferences.json');
  try { prefs = sanitize(JSON.parse(fs.readFileSync(configFile, 'utf8'))); }
  catch { prefs = sanitize(); firstRun = true; }
  nativeTheme.themeSource = prefs.theme;
  const primary = screen.getPrimaryDisplay().workArea;
  const initial = prefs.bounds || { x: primary.x + primary.width - 520, y: primary.y + 70, width: 520, height: Math.min(780, primary.height - 100) };
  // Older preferences have no mode and migrate to automatic detection.
  prefs.bounds = fitBounds(initial, areaFor(initial), null);
  prefs.dock = resolveDock(prefs.bounds, areaFor(prefs.bounds), prefs.dockMode);
  prefs.bounds = fitBounds(prefs.bounds, areaFor(prefs.bounds), prefs.dock);
  win = new BrowserWindow({
    ...prefs.bounds, minWidth: 420, minHeight: 480, frame: false, roundedCorners: true,
    show: false, backgroundColor: dark() ? '#191820' : '#f7f6fb', title: 'SideAI Beta3',
    icon: path.join(__dirname,'../assets/icon.png'), autoHideMenuBar: true,
    maximizable: false, minimizable: false, fullscreenable: false, thickFrame: true,
    alwaysOnTop: prefs.alwaysOnTop,
    webPreferences: { preload: path.join(__dirname,'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true }
  });
  win.setMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => { if (url !== shellUrl) event.preventDefault(); });
  win.on('close', event => { if (!quitting) { event.preventDefault(); if (prefs.dock && !prefs.pinned) collapse(); else win.hide(); } });
  win.on('move', movement); win.on('resize', movement);
  handle = new BrowserWindow({ width: 4, height: prefs.bounds.height, minWidth: 1, minHeight: 1,
    show: false, frame: false, transparent: true, backgroundColor: '#7865d9',
    roundedCorners: false, thickFrame: false,
    alwaysOnTop: true, skipTaskbar: true, resizable: false, focusable: false, hasShadow: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
  });
  handle.setMenu(null);
  await handle.loadFile(path.join(__dirname, 'handle.html'));
  const icon = nativeImage.createFromPath(path.join(__dirname, '../assets/tray.png'));
  tray = new Tray(icon);
  tray.on('click', () => expand(true)); tray.on('double-click', () => expand(true));
  setupIPC();
  win.webContents.on('did-finish-load', () => { shellReady = true; emit(); });
  await win.loadFile(shellFile);
  settingsOpen = firstRun;
  expand(true);
  loadProvider();
  nativeTheme.on('updated', () => { emit(); applyWebsiteAppearance(); });
  screen.on('display-removed', () => { setBounds(fitBounds(prefs.bounds, areaFor(prefs.bounds), prefs.dock)); placeHandle(); save(); });
  screen.on('display-metrics-changed', () => { setBounds(fitBounds(prefs.bounds, areaFor(prefs.bounds), prefs.dock)); placeHandle(); save(); });
  if (!testMode && !probeMode) poll = setInterval(tick, 100);
  emit();
  if (testMode) {
    const { smoke } = require('./smoke');
    smoke({ app, win, getHandle: () => handle, getWeb: () => web, getState: state,
      updatePrefs, openSettings, togglePin, collapse, expand, settleWindow, tick,
      getTrayMenu: () => trayMenu, getHandleRegion: () => ({ ...handleRegion }),
      finish: (code = 0) => { quitting = true; code ? app.exit(code) : app.quit(); } }).catch(e => { console.error(e); app.exit(1); });
  }
  if (probeMode) {
    require('./probe').probe({ win, getWeb: () => web, getState: state, updatePrefs, openSettings, togglePin,
      finish: () => { quitting = true; app.quit(); } }).catch(e => { console.error(e); app.exit(1); });
  }
}
if (single) {
  app.whenReady().then(createApp).catch(error => {
    dialog.showErrorBox('SideAI Beta3 启动失败', error.message); app.exit(1);
  });
  app.on('second-instance', () => { if (win) expand(true); });
  app.on('window-all-closed', () => {});
  app.on('before-quit', () => {
    quitting = true; clearInterval(poll); clearTimeout(movementTimer); clearTimeout(saveTimer);
    if (prefs && win && !win.isDestroyed() && !collapsed) prefs.bounds = win.getBounds();
    saveNow();
    for (const child of popups) child.destroy();
    if (tray) tray.destroy();
  });
}
