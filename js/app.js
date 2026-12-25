/* 涂库网页版 · 主入口 */
'use strict';

function bindEvents() {
  const on = (sel, evt, fn) => { const el = $(sel); if (el) el.addEventListener(evt, fn); };
  let batchTagSuggest = null;
  on('#btn-menu', 'click', () => document.body.classList.toggle('sidebar-open'));
  on('#sidebar-backdrop', 'click', closeMobileSidebar);
  on('#btn-import', 'click', openImportModal);
  on('#btn-search', 'click', () => openSearch());
  on('#top-search', 'submit', (e) => {
    e.preventDefault();
    if (window.innerWidth <= 760) openSearch();
    else openDesktopSearch();
  });
  on('#top-search', 'click', () => { if (window.innerWidth > 760) openDesktopSearch(); });
  on('#btn-clear-search', 'click', clearMainSearch);
  const topSearchInput = $('#top-search-input');
  if (topSearchInput) {
    topSearchInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (window.innerWidth <= 760) openSearch();
      else openDesktopSearch();
    });
  }
  on('#btn-settings', 'click', openSettings);
  on('#btn-batch', 'click', () => enterBatchMode());
  on('#batch-all', 'click', selectAllBatch);
  on('#batch-delete', 'click', batchDelete);
  on('#batch-exit', 'click', () => enterBatchMode(false));
  on('#batch-tag-stage', 'click', stageBatchTag);
  on('#batch-tag-apply', 'click', applyBatchTags);
  on('#batch-tag-input', 'keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      stageBatchTag();
      if (batchTagSuggest) batchTagSuggest.hide();
    }
  });
  const batchTagInput = $('#batch-tag-input');
  if (batchTagInput) batchTagSuggest = attachSuggest(batchTagInput, (name) => { batchTagInput.value = name; stageBatchTag(); }, { includeDraft: true, includeSystem: false });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const modals = $$('#modal-root .modal-backdrop');
    const last = modals[modals.length - 1];
    if (last) {
      const x = last.querySelector('.modal-x');
      if (x) x.click();
    }
  });
  if (window.matchMedia) bootThemeListener();
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.viewMode === 'masonry') {
        const gallery = $('#gallery');
        const top = gallery ? gallery.scrollTop : 0;
        renderGallery();
        const next = $('#gallery');
        if (next) next.scrollTop = top;
      }
    }, 180);
  });
  window.addEventListener('beforeunload', () => {
    if (db) {
      try { idbPut('kv', 'db', db.export()).catch(() => {}); } catch (e) { /* ignore */ }
    }
  });
}

async function boot() {
  try {
    if (!window.indexedDB) throw new Error('当前浏览器不支持 IndexedDB，无法保存图库。');
    await openIdb();
    SQL = await initSqlJs({ locateFile: (f) => `vendor/${f}` });
    await loadOrCreateDb();
    discardUnusedDraftTags();
    await loadConfigFromDb();
    applyTheme();
    refreshTagOptions();
    bindEvents();
    renderSidebar();
    renderModeBar();
    renderBatchBar();
    reloadGallery();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      const hadController = !!navigator.serviceWorker.controller;
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloading) return;
        reloading = true;
        location.reload();
      });
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
    }
    setTimeout(() => {
      tukuStartupNotices().catch((e) => console.error('启动提示失败', e));
    }, 0);
  } catch (e) {
    console.error(e);
    const div = document.createElement('div');
    div.className = 'fatal';
    div.textContent = `涂库网页版启动失败：\n${e && e.message ? e.message : e}\n\n请确认通过 http:// 或 https:// 访问，并检查浏览器是否支持 IndexedDB / WebAssembly。`;
    document.body.appendChild(div);
  }
}

boot();
