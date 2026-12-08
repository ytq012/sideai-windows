'use strict';
const $ = id => document.getElementById(id);
let current, toastTimer;
const en = {
  settingsTitle: 'AI, within reach.', settingsSubtitle: 'Your favorite AI, quietly at the edge of your desktop.',
  platformTitle: 'AI platforms', officialPages: 'Official websites · Separate sign-in',
  platformHelp: 'Switching closes the current page. Platforms keep chat history; unsent text is not saved.',
  appearanceTitle: 'Appearance & language', theme: 'Theme', themeHelp: 'A little easier on your eyes.',
  light: 'Light', dark: 'Dark', system: 'Auto', language: 'Language', languageHelp: 'Also sends a language preference to websites.',
  syncWebsite: 'Sync website appearance & language', syncHelp: 'Best effort; website preferences may take priority.',
  harmony: 'Visual harmony · Experimental', harmonyHelp: 'Refines fonts, scrollbars and text selection.',
  windowTitle: 'Window & docking', dock: 'Docking', dockHelp: 'Choose an edge to dock now, or detect the edge automatically as you drag.', automatic: 'Automatic',
  left: 'Left', top: 'Top', right: 'Right', alwaysOnTop: 'Always on top', alwaysHelp: 'Keep the expanded window above other apps.',
  dockTip: 'Move away to collapse; touch the edge to expand. Use the pin to keep it open. Settings also collapse when you move away.',
  reload: 'Reload website', browser: 'Open in browser ↗', trayHint: 'Quit: right-click the system tray icon → Quit SideAI',
  saved: 'Automatically saved', done: 'Open workspace', retry: 'Try again',
  loadingTip: 'The first load may take a moment. Settings are always available.'
};
const zh = Object.fromEntries([...document.querySelectorAll('[data-i18n]')].map(el => [el.dataset.i18n, el.textContent]));
const platformIcons = {
  deepseek: '<svg viewBox="0 0 24 24"><path d="M3 12c3-6 10-6 14-2l4-1-2 4c-4 8-14 6-16-1Z"/><path d="m6 8-2-3M13 13h.1"/></svg>',
  doubao: '<svg viewBox="0 0 24 24"><path d="M5 6c7-4 14 1 14 7s-7 8-13 5C1 15 2 10 5 6Z"/><path d="M8 11h.1M15 11h.1M9 15q3 2 5-1"/></svg>',
  chatgpt: '<svg viewBox="0 0 24 24"><path d="m12 3 7.8 4.5v9L12 21l-7.8-4.5v-9L12 3Z"/><path d="m12 7 4.3 2.5v5L12 17l-4.3-2.5v-5L12 7ZM12 3v4m7.8.5-3.5 2m3.5 7-3.5-2M12 17v4m-4.3-6.5-3.5 2m0-9 3.5 2"/></svg>',
  gemini: '<svg viewBox="0 0 24 24"><path d="M12 2q0 10 10 10-10 0-10 10Q12 12 2 12 12 12 12 2Z"/></svg>'
};
function t(key) { return current?.language === 'en' ? en[key] : zh[key]; }
function render(s) {
  current = s;
  document.documentElement.dataset.theme = s.dark ? 'dark' : 'light';
  document.documentElement.lang = s.language;
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  $('platformName').textContent = s.providers[s.provider].name;
  $('statusDot').className = s.pageError ? 'error' : s.loading ? 'loading' : '';
  $('statusDot').title = s.pageError || (s.loading ? (s.language === 'en' ? 'Loading' : '加载中') : (s.language === 'en' ? 'Ready' : '已加载'));
  $('settingsPanel').hidden = !s.settingsOpen;
  $('settingsButton').classList.toggle('active', s.settingsOpen);
  $('settingsButton').setAttribute('aria-label', s.language === 'en' ? 'Settings' : '设置');
  $('settingsButton').title = s.language === 'en' ? 'Settings' : '设置';
  const pinLabel = s.language === 'en' ? (s.pinned ? 'Unpin: auto collapse' : 'Pin: keep expanded') : (s.pinned ? '取消固定：自动收起' : '固定：保持展开');
  $('pinButton').title = pinLabel;
  $('pinButton').setAttribute('aria-label', pinLabel);
  $('pinButton').setAttribute('aria-pressed', String(s.pinned));
  $('pinButton').classList.toggle('active', s.pinned);
  $('pinButton').classList.toggle('pinned', s.pinned);
  const grid = $('platformGrid');
  if (!grid.children.length) {
    for (const [id, p] of Object.entries(s.providers)) {
      const button = document.createElement('button');
      button.className = 'platform-card'; button.dataset.provider = id;
      button.style.setProperty('--provider', p.color);
      const badge = document.createElement('span'); badge.className = 'platform-icon'; badge.setAttribute('aria-hidden','true'); badge.innerHTML = platformIcons[id];
      const text = document.createElement('span'), strong = document.createElement('strong'), small = document.createElement('small');
      strong.textContent = p.name; small.textContent = new URL(p.url).hostname;
      text.append(strong, small);
      const check = document.createElement('span'); check.className = 'check'; check.textContent = '✓'; check.setAttribute('aria-hidden','true');
      button.append(badge, text, check);
      button.addEventListener('click', () => change({ provider: id }));
      grid.append(button);
    }
  }
  grid.querySelectorAll('button').forEach(el => { const selected = el.dataset.provider === s.provider; el.classList.toggle('selected', selected); el.setAttribute('aria-pressed', String(selected)); });
  document.querySelectorAll('[data-theme-choice]').forEach(el => { const selected = el.dataset.themeChoice === s.theme; el.classList.toggle('selected',selected); el.setAttribute('aria-pressed',String(selected)); });
  document.querySelectorAll('[data-dock-mode]').forEach(el => { const selected = el.dataset.dockMode === s.dockMode; el.classList.toggle('selected', selected); el.setAttribute('aria-pressed', String(selected)); });
  $('language').value = s.language;
  for (const key of ['harmony', 'syncWebsite', 'alwaysOnTop']) $(key).checked = s[key];
  $('dockStatus').textContent = s.pinned ? (s.language === 'en' ? 'Pinned open' : '已固定展开') : s.dock ? (s.language === 'en' ? 'Auto collapse enabled' : '自动收起已开启') : (s.language === 'en' ? 'Floating window' : '自由悬浮');
  $('syncNote').textContent = s.language === 'en'
    ? (s.syncWebsite ? 'Theme adaptation is experimental. Language is sent as a preference, not a translation. If a website does not follow, use its own settings.' : 'Website sync is off. Each website uses its own preferences.')
    : (s.syncWebsite ? '主题同步为实验性适配；语言仅发送偏好，不会翻译网页。未跟随时，请在网页自身设置中调整。' : '网页同步已关闭，各平台使用自身的外观与语言设置。');
  const failed = !!s.pageError;
  $('pagePlaceholder').hidden = s.settingsOpen || (!s.loading && !failed);
  $('placeholderTitle').textContent = s.language === 'en' ? (failed ? 'The website could not load.' : `Opening ${s.providers[s.provider].name}…`) : (failed ? '暂时没有连接上。' : `正在打开 ${s.providers[s.provider].name}…`);
  $('placeholderMessage').textContent = s.language === 'en' ? (failed ? 'Check your network and whether this platform is accessible. You can retry or open its official website in your browser.' : 'Your workspace is on its way.') : (failed ? '请检查网络，以及当前网络能否访问该平台。可以重试，也可以先在浏览器中打开官网。' : '让灵感稍等一下，工作台即将就绪。');
  $('errorCode').textContent = s.pageError; $('errorCode').hidden = !failed;
  $('errorActions').hidden = !failed; $('loadingTip').hidden = failed;
}
async function change(patch) {
  try { render(await window.sideai.update(patch)); }
  catch { toast(current?.language === 'en' ? 'Could not save this change.' : '设置未能保存，请重试。'); }
}
function toast(message) {
  clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2200);
}
$('settingsButton').addEventListener('click', async () => render(await window.sideai.settings(!current.settingsOpen)));
$('pinButton').addEventListener('click', async () => render(await window.sideai.togglePin()));
$('doneButton').addEventListener('click', async () => render(await window.sideai.settings(false)));
document.querySelectorAll('[data-theme-choice]').forEach(el => el.addEventListener('click', () => change({ theme: el.dataset.themeChoice })));
document.querySelectorAll('[data-dock-mode]').forEach(el => el.addEventListener('click', () => change({ dockMode: el.dataset.dockMode })));
$('language').addEventListener('change', event => change({ language: event.target.value }));
for (const key of ['harmony','syncWebsite','alwaysOnTop']) $(key).addEventListener('change', event => change({ [key]: event.target.checked }));
for (const id of ['reloadButton','retryButton']) $(id).addEventListener('click', () => window.sideai.action('reload'));
for (const id of ['browserButton','errorBrowserButton']) $(id).addEventListener('click', () => window.sideai.action('browser'));
document.addEventListener('keydown', event => { if (event.key === 'Escape' && current?.settingsOpen) window.sideai.settings(false); });
window.sideai.onState(render);
window.sideai.getState().then(render);
