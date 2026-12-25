/* 主页与参考画布之间的入口：固定命名标签页 + 待加入图片队列 */
'use strict';

const TUKU_CANVAS_TAB_NAME = 'tuku-canvas';
const TUKU_CANVAS_PENDING_KEY = 'tuku-canvas-pending-add-v1';

function tukuCanvasPendingRead() {
  try {
    const raw = localStorage.getItem(TUKU_CANVAS_PENDING_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((name) => typeof name === 'string' && name) : [];
  } catch (e) {
    return [];
  }
}

function tukuCanvasPendingAdd(filenames) {
  const incoming = (Array.isArray(filenames) ? filenames : [])
    .filter((name) => typeof name === 'string' && name);
  if (!incoming.length) return 0;
  const list = tukuCanvasPendingRead();
  list.push(...incoming);
  try {
    localStorage.setItem(TUKU_CANVAS_PENDING_KEY, JSON.stringify(list));
    return incoming.length;
  } catch (e) {
    return 0;
  }
}

function tukuCanvasPendingTake() {
  const list = tukuCanvasPendingRead();
  if (list.length) {
    try { localStorage.removeItem(TUKU_CANVAS_PENDING_KEY); } catch (e) { /* ignore */ }
  }
  return list;
}

function tukuOpenCanvasTab(filenames = []) {
  const incoming = (Array.isArray(filenames) ? filenames : [])
    .filter((name) => typeof name === 'string' && name);
  if (incoming.length) {
    const queued = tukuCanvasPendingAdd(incoming);
    if (queued !== incoming.length && typeof toast === 'function') {
      toast('加入参考画布失败，请重试');
    }
  }
  let win = null;
  try { win = window.open('canvas.html#focus', TUKU_CANVAS_TAB_NAME); }
  catch (e) { win = null; }
  if (win) {
    try { win.focus(); } catch (e) { /* ignore */ }
  } else if (typeof toast === 'function') {
    toast('浏览器拦截了画布标签页，请允许弹窗后重试');
  }
  return win;
}
