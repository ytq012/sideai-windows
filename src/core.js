'use strict';

const PROVIDERS = Object.freeze({
  deepseek: { name: 'DeepSeek', url: 'https://chat.deepseek.com/', color: '#526df4' },
  doubao: { name: '豆包', url: 'https://www.doubao.com/chat/', color: '#6185ee' },
  chatgpt: { name: 'ChatGPT', url: 'https://chatgpt.com/', color: '#20a88a' },
  gemini: { name: 'Gemini', url: 'https://gemini.google.com/app', color: '#9b79ed' }
});
const DEFAULTS = Object.freeze({ provider: 'deepseek', theme: 'system', language: 'zh-CN',
  harmony: true, syncWebsite: true, pinned: false, alwaysOnTop: true,
  dock: 'right', dockMode: 'auto', bounds: null, displayId: null });

function sanitize(input = {}) {
  const out = { ...DEFAULTS };
  if (Object.hasOwn(PROVIDERS, input.provider)) out.provider = input.provider;
  if (['system', 'light', 'dark'].includes(input.theme)) out.theme = input.theme;
  if (['zh-CN', 'en'].includes(input.language)) out.language = input.language;
  for (const key of ['harmony', 'syncWebsite', 'pinned', 'alwaysOnTop']) {
    if (typeof input[key] === 'boolean') out[key] = input[key];
  }
  if (['left', 'right', 'top', null].includes(input.dock)) out.dock = input.dock;
  if (['left', 'right', 'top', 'auto'].includes(input.dockMode)) out.dockMode = input.dockMode;
  const b = input.bounds;
  if (b && ['x', 'y', 'width', 'height'].every(k => Number.isFinite(b[k]))) {
    out.bounds = { x: Math.round(b.x), y: Math.round(b.y),
      width: Math.max(420, Math.min(2400, Math.round(b.width))),
      height: Math.max(480, Math.min(2000, Math.round(b.height))) };
  }
  if (Number.isFinite(input.displayId)) out.displayId = input.displayId;
  return out;
}

function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
function fitBounds(bounds, area, dock) {
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  let x = clamp(bounds.x, area.x, area.x + area.width - width);
  let y = clamp(bounds.y, area.y, area.y + area.height - height);
  if (dock === 'left') x = area.x;
  if (dock === 'right') x = area.x + area.width - width;
  if (dock === 'top') y = area.y;
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

function detectDock(bounds, area, distance = 20) {
  // Top corners deliberately select the top edge; all coordinates are device-independent.
  if (Math.abs(bounds.y - area.y) <= distance) return 'top';
  if (Math.abs(bounds.x - area.x) <= distance) return 'left';
  if (Math.abs(bounds.x + bounds.width - area.x - area.width) <= distance) return 'right';
  return null;
}

function resolveDock(bounds, area, mode = 'auto') {
  return ['left', 'right', 'top'].includes(mode) ? mode : detectDock(bounds, area);
}

function handleBounds(bounds, area, dock) {
  if (!['left', 'right', 'top'].includes(dock)) return null;
  const fitted = fitBounds(bounds, area, dock);
  const thickness = 4;
  if (dock === 'top') return { x: fitted.x, y: area.y, width: fitted.width, height: thickness };
  return { x: dock === 'left' ? area.x : area.x + area.width - thickness,
    y: fitted.y, width: thickness, height: fitted.height };
}
function contains(bounds, point, margin = 0) {
  return point.x >= bounds.x - margin && point.x < bounds.x + bounds.width + margin &&
    point.y >= bounds.y - margin && point.y < bounds.y + bounds.height + margin;
}
function isHttps(raw) {
  try { const u = new URL(raw); return u.protocol === 'https:' && !u.username && !u.password; }
  catch { return false; }
}
function providerHost(id, raw) {
  try {
    const host = new URL(raw).hostname;
    return host === new URL(PROVIDERS[id].url).hostname;
  } catch { return false; }
}

module.exports = { PROVIDERS, DEFAULTS, sanitize, fitBounds, detectDock, resolveDock, handleBounds, contains, isHttps, providerHost };
