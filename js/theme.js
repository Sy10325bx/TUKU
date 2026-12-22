/* 主题 */
'use strict';
/* ---------- 主题 ---------- */
function resolvedTheme() {
  if (config.theme === 'dark' || config.theme === 'light') return config.theme;
  return (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark';
}
function applyTheme() {
  const mode = resolvedTheme();
  document.documentElement.dataset.theme = mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', mode === 'light' ? '#f3f3f3' : '#1a1a1a');
}


function bootThemeListener() {
  if (!window.matchMedia) return;
  const mq = window.matchMedia('(prefers-color-scheme: light)');
  if (mq.addEventListener) mq.addEventListener('change', () => { if (config.theme === 'system') applyTheme(); });
}
