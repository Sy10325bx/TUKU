/* 涂库网页版 · 主入口 */
'use strict';

function bindEvents() {
  const on = (sel, evt, fn) => { const el = $(sel); if (el) el.addEventListener(evt, fn); };
  let batchTagSuggest = null;
  on('#btn-menu', 'click', () => document.body.classList.toggle('sidebar-open'));
  on('#sidebar-backdrop', 'click', closeMobileSidebar);
  on('#btn-import', 'click', openImportModal);
  on('#btn-canvas', 'click', () => tukuOpenCanvasTab());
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

function bindCanvasBridge() {
  if (!('BroadcastChannel' in window)) return;
  let ch;
  try { ch = new BroadcastChannel('tuku-canvas-bridge'); }
  catch (e) { return; }
  let queue = Promise.resolve();
  function claim(key) {
    try {
      if (localStorage.getItem(key)) return false;
      localStorage.setItem(key, '1');
      return true;
    } catch (e) { return true; }
  }
  function release(key) {
    try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
  }
  ch.addEventListener('message', (ev) => {
    const msg = ev.data;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'tuku-library-meta') {
      const claimKey = `tuku-canvas-meta-claim-${msg.id}`;
      if (!claim(claimKey)) return;
      try { ch.postMessage({ type: 'tuku-library-meta-ack', id: msg.id }); } catch (e) { /* ignore */ }
      queue = queue.then(async () => {
        try {
          const result = collectLibraryMeta({
            filenames: Array.isArray(msg.filenames) ? msg.filenames : [],
            ids: Array.isArray(msg.ids) ? msg.ids : [],
            allIds: !!msg.allIds,
          });
          try { ch.postMessage({ type: 'tuku-library-meta-result', id: msg.id, ...result }); } catch (e) { /* ignore */ }
        } catch (e) {
          try {
            ch.postMessage({
              type: 'tuku-library-meta-result', id: msg.id,
              error: e && e.message ? e.message : String(e),
            });
          } catch (e2) { /* ignore */ }
        } finally {
          release(claimKey);
        }
      });
      return;
    }

    if (msg.type !== 'tuku-import-local' || !Array.isArray(msg.files)) return;
    const claimKey = `tuku-canvas-import-claim-${msg.id}`;
    if (!claim(claimKey)) return;
    try { ch.postMessage({ type: 'tuku-import-local-ack', id: msg.id }); } catch (e) { /* ignore */ }
    queue = queue.then(async () => {
      const results = [];
      for (const f of msg.files) {
        let fn = null;
        try {
          const blob = f && f.blob;
          if (!(blob instanceof Blob)) throw new Error('文件数据无效');
          const size = await imageSize(blob);
          const preferred = f && f.preferredName ? String(f.preferredName) : '';
          if (preferred) {
            if (await filenameInUse(preferred)) {
              results.push({ ok: true, filename: preferred });
              continue;
            }
            fn = preferred;
          } else {
            fn = await allocateFilename((f && f.name) || 'image', new Date());
          }
          await idbPut('images', fn, blob);
          runSql('BEGIN');
          runSql('INSERT INTO images (filename, width, height, description, favorite) VALUES (?, ?, ?, ?, 0)', [fn, size.width, size.height, '']);
          if (f && f.meta) applyImageMeta(lastId(), f.meta);
          runSql('COMMIT');
          persistDB();
          results.push({ ok: true, filename: fn });
        } catch (e) {
          try { runSql('ROLLBACK'); } catch (e2) { /* ignore */ }
          if (fn) { try { await idbDel('images', fn); } catch (e3) { /* ignore */ } }
          results.push({ ok: false, error: e && e.message ? e.message : String(e) });
        }
      }
      try { await flushDB(); } catch (e) { /* ignore */ }
      try { reloadGallery(); } catch (e) { /* ignore */ }
      try { refreshTagOptions(); } catch (e) { /* ignore */ }
      try { renderSidebar(); } catch (e) { /* ignore */ }
      try { renderModeBar(); } catch (e) { /* ignore */ }
      try { ch.postMessage({ type: 'tuku-import-local-result', id: msg.id, results }); } catch (e) { /* ignore */ }
      release(claimKey);
    });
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
    bindCanvasBridge();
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
