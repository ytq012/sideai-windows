'use strict';
// Only known appearance controls are touched. Chat text, inputs and credentials are never read.
function appearanceScript(options) {
  return `(() => {
    const options = ${JSON.stringify(options)};
    const root = document.documentElement;
    if (!root) return;
    if (options.sync) {
      root.style.colorScheme = options.dark ? 'dark' : 'light';
      if (options.provider === 'chatgpt') {
        root.classList.toggle('dark', options.dark);
        root.classList.toggle('light', !options.dark);
      }
      if (options.provider === 'deepseek') root.setAttribute('data-theme', options.dark ? 'dark' : 'light');
      if (options.provider === 'doubao') root.setAttribute('data-theme', options.dark ? 'dark' : 'light');
      if (options.provider === 'gemini') {
        document.body?.classList.toggle('dark-theme', options.dark);
        document.body?.classList.toggle('light-theme', !options.dark);
      }
    } else root.style.removeProperty('color-scheme');
    return true;
  })()`;
}
function harmonyCSS(dark) {
  return `:root { --sideai-accent: #7865d9; }
    html { scrollbar-width: thin; scrollbar-color: ${dark ? '#4b485b #1b1b22' : '#ccc7db #f9f8fc'}; }
    ::-webkit-scrollbar { width: 7px !important; height: 7px !important; }
    ::-webkit-scrollbar-thumb { background: ${dark ? '#4b485b' : '#ccc7db'}; border: 1px solid transparent; background-clip: padding-box; border-radius: 8px; }
    ::selection { background: ${dark ? '#6852a8' : '#e5ddff'}; }
    button, textarea, input { font-family: 'Segoe UI', 'Microsoft YaHei UI', sans-serif; }
    textarea { border-radius: 14px; }
    @media (prefers-reduced-motion: reduce) { * { scroll-behavior: auto !important; } }`;
}
module.exports = { appearanceScript, harmonyCSS };
