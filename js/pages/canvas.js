/* 涂库网页版 · 参考画布（Konva） */
'use strict';

(function () {
  if (!window.Konva) {
    const el = document.getElementById('canvas-empty');
    if (el) el.textContent = '画布组件加载失败';
    return;
  }

  const LAYOUT_KEY = 'tuku-canvas-layout-v1';
  const CANVAS_INDEX_KEY = 'tuku-canvas-index-v1';
  const CANVAS_LAYOUT_PREFIX = 'tuku-canvas-layout-v1:';
  const MIN_SCALE = 0.1;
  const MAX_SCALE = 8;
  const LIB_DB = 'tuku-web';
  const CANVAS_DB = 'tuku-canvas';
  const LOCAL_PREFIX = 'local:';
  const LOCAL_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']);
  const SCRIPT_URL = (document.currentScript && document.currentScript.src) || '';
  const ASSET_QUERY = (() => {
    try { return new URL(SCRIPT_URL, location.href).search || ''; } catch (e) { return ''; }
  })();

  const container = document.getElementById('stage');
  const emptyEl = document.getElementById('canvas-empty');
  const selbar = document.getElementById('selbar');
  const ctxMenu = document.getElementById('ctxmenu');
  const toastRoot = document.getElementById('toast-root');
  const btnAdd = document.getElementById('btn-add');
  const btnFit = document.getElementById('btn-fit');
  const btnTop = document.getElementById('btn-top');
  const btnUp = document.getElementById('btn-up');
  const btnDown = document.getElementById('btn-down');
  const btnCopy = document.getElementById('btn-copy');
  const btnCrop = document.getElementById('btn-crop');
  const btnDel = document.getElementById('btn-del');
  const cropbar = document.getElementById('cropbar');
  const cropCancel = document.getElementById('crop-cancel');
  const cropApply = document.getElementById('crop-apply');
  const pickerBackdrop = document.getElementById('picker-backdrop');
  const pickerOk = document.getElementById('picker-ok');
  const tabLibrary = document.getElementById('tab-library');
  const tabLocal = document.getElementById('tab-local');
  const panelLibrary = document.getElementById('panel-library');
  const panelLocal = document.getElementById('panel-local');
  const localFile = document.getElementById('local-file');
  const localPick = document.getElementById('local-pick');
  const localCount = document.getElementById('local-count');
  const localPreviewImg = document.getElementById('local-preview-img');
  const localPreviewEmpty = document.getElementById('local-preview-empty');
  const localPrev = document.getElementById('local-prev');
  const localNext = document.getElementById('local-next');
  const localRemove = document.getElementById('local-remove');
  const btnCanvasMenu = document.getElementById('btn-canvas-menu');
  const canvasCurrentName = document.getElementById('canvas-current-name');
  const canvasMenu = document.getElementById('canvas-menu');
  const canvasMenuList = document.getElementById('canvas-menu-list');
  const canvasNewBtn = document.getElementById('canvas-new-btn');
  const btnMoreMenu = document.getElementById('btn-more-menu');
  const moreMenu = document.getElementById('more-menu');
  const moreImport = document.getElementById('more-import');
  const moreExport = document.getElementById('more-export');
  const exportBackdrop = document.getElementById('export-backdrop');
  const exportOk = document.getElementById('export-ok');
  const exportCancel = document.getElementById('export-cancel');
  const exportClose = document.getElementById('export-close');
  const exportHint = document.getElementById('export-hint');
  const importCanvasFile = document.getElementById('import-canvas-file');

  let stage = null;
  let bgLayer = null;
  let layer = null;
  let tr = null;
  let bgRect = null;
  let booted = false;
  let saveTimer = null;
  let selected = null;
  let draggingNode = null;
  let suppressClick = false;
  let currentTheme = 'system';
  let dataLayerPromise = null;

  const pointers = new Map();
  let panState = null;
  let pinchState = null;
  let gestureLocked = false;
  let savedSelection = null;
  let ctxMenuOpen = false;
  let canvasStore = null;
  let canvasMenuOpen = false;
  let canvasEditingId = null;
  let moreMenuOpen = false;
  let exportDialogOpen = false;
  let exportBusy = false;
  let canvasImportBusy = false;
  let pendingCanvasAddBusy = false;
  let historyStates = [];
  let historyIndex = 0;
  let restoringHistory = false;
  const crop = {
    active: false,
    node: null,
    others: [],
    group: null,
    preview: null,
    inner: null,
    border: null,
    handles: [],
    draggingHandle: null,
    current: null,
    area: null,
    bounds: null,
  };

  const picker = {
    open: false,
    tab: 'library',
    localFiles: [],
    localMode: 'local',
    localIndex: 0,
  };

  /* ---------- 小工具 ---------- */
  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }
  function displayName(filename) {
    const s = String(filename);
    const i = s.lastIndexOf('.');
    return i > 0 ? s.slice(0, i) : s;
  }
  function thumbNameOf(filename) {
    const s = String(filename);
    const i = s.lastIndexOf('.');
    return (i > 0 ? s.slice(0, i) : s) + '.webp';
  }
  function toast(msg) {
    if (!toastRoot) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    toastRoot.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 2200);
  }

  /* ---------- 图库数据（只读） ---------- */
  function openLibraryDb() {
    return new Promise((resolve, reject) => {
      let req;
      try { req = indexedDB.open(LIB_DB); } catch (e) { reject(e); return; }
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('无法打开图库数据'));
      req.onblocked = () => reject(new Error('图库数据被占用'));
    });
  }
  function hasStore(db, name) {
    return !!(db && db.objectStoreNames && db.objectStoreNames.contains(name));
  }
  function getFromDb(db, store, key) {
    return new Promise((resolve, reject) => {
      if (!hasStore(db, store)) { resolve(null); return; }
      try {
        const tx = db.transaction(store, 'readonly');
        const req = tx.objectStore(store).get(key);
        req.onsuccess = () => resolve(req.result == null ? null : req.result);
        req.onerror = () => reject(req.error || new Error('读取失败'));
      } catch (e) { reject(e); }
    });
  }
  function getAllKeys(db, store) {
    return new Promise((resolve, reject) => {
      if (!hasStore(db, store)) { resolve([]); return; }
      try {
        const req = db.transaction(store, 'readonly').objectStore(store).getAllKeys();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error || new Error('读取失败'));
      } catch (e) { reject(e); }
    });
  }
  async function libRead(store, key) {
    const db = await openLibraryDb();
    try { return await getFromDb(db, store, key); }
    finally { db.close(); }
  }

  /* ---------- 画布自己的临时图片（不被图库/备份包含） ---------- */
  function isLocalRef(ref) { return String(ref).startsWith(LOCAL_PREFIX); }
  function extOfName(name) {
    const s = String(name || '');
    const i = s.lastIndexOf('.');
    return i > 0 ? s.slice(i).toLowerCase() : '';
  }
  function makeLocalKey() {
    let id;
    if (window.crypto && typeof window.crypto.randomUUID === 'function') id = window.crypto.randomUUID();
    else id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    return LOCAL_PREFIX + id;
  }
  function openCanvasDb() {
    return new Promise((resolve, reject) => {
      let req;
      try { req = indexedDB.open(CANVAS_DB, 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('files')) d.createObjectStore('files');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('无法打开画布图片存储'));
      req.onblocked = () => reject(new Error('画布图片存储被占用'));
    });
  }
  function canvasFilePut(key, blob) {
    return openCanvasDb().then((db) => new Promise((resolve, reject) => {
      try {
        const tx = db.transaction('files', 'readwrite');
        tx.objectStore('files').put(blob, key);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error || new Error('保存临时图片失败')); };
        tx.onabort = () => { db.close(); reject(tx.error || new Error('保存临时图片失败')); };
      } catch (e) { db.close(); reject(e); }
    }));
  }
  function canvasFileGetMany(keys) {
    if (!keys.length) return Promise.resolve([]);
    return openCanvasDb().then((db) => new Promise((resolve, reject) => {
      try {
        const tx = db.transaction('files', 'readonly');
        const store = tx.objectStore('files');
        const reqs = keys.map((k) => store.get(k));
        tx.oncomplete = () => {
          db.close();
          resolve(reqs.map((r) => (r.result == null ? null : r.result)));
        };
        tx.onerror = () => { db.close(); reject(tx.error || new Error('读取临时图片失败')); };
        tx.onabort = () => { db.close(); reject(tx.error || new Error('读取临时图片失败')); };
      } catch (e) { db.close(); reject(e); }
    }));
  }
  function canvasFileDel(key) {
    return openCanvasDb().then((db) => new Promise((resolve) => {
      try {
        const tx = db.transaction('files', 'readwrite');
        tx.objectStore('files').delete(key);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); resolve(); };
      } catch (e) { db.close(); resolve(); }
    }));
  }

  /* ---------- 惰性加载主图库数据层（只在“导入图库”且没有主页面响应时使用） ---------- */
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => { if (s.parentNode) s.parentNode.removeChild(s); reject(new Error(`脚本加载失败：${src}`)); };
      document.head.appendChild(s);
    });
  }
  function ensureDataLayer() {
    if (!dataLayerPromise) {
      dataLayerPromise = (async () => {
        if (typeof initSqlJs !== 'function') await loadScript('vendor/sql-wasm.js');
        if (typeof allocateFilename !== 'function') await loadScript('js/storage.js' + ASSET_QUERY);
        if (!SQL) SQL = await initSqlJs({ locateFile: (f) => `vendor/${f}` });
        await openIdb();
        await loadOrCreateDb();
        await loadConfigFromDb();
      })().catch((e) => { dataLayerPromise = null; throw e; });
    }
    return dataLayerPromise;
  }

  /* ---------- 主题 ---------- */
  function applyTheme(theme) {
    currentTheme = theme;
    const light = theme === 'light' || (theme !== 'dark' && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
    const mode = light ? 'light' : 'dark';
    document.documentElement.dataset.theme = mode;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', light ? '#f3f3f3' : '#1a1a1a');
    updateDots();
    updateTransformerColors();
  }
  async function loadTheme() {
    let theme = 'system';
    try {
      const raw = await libRead('kv', 'config');
      if (raw) {
        const cfg = JSON.parse(raw);
        if (cfg && (cfg.theme === 'light' || cfg.theme === 'dark' || cfg.theme === 'system')) theme = cfg.theme;
      }
    } catch (e) { /* 没有配置时跟随系统 */ }
    applyTheme(theme);
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: light)');
      if (mq.addEventListener) {
        mq.addEventListener('change', () => { if (currentTheme === 'system') applyTheme('system'); });
      }
    }
  }

  /* ---------- 画布与点阵背景 ---------- */
  function makeDotPattern() {
    const c = document.createElement('canvas');
    c.width = 26;
    c.height = 26;
    const ctx = c.getContext('2d');
    ctx.fillStyle = cssVar('--border', '#3a3a3a');
    ctx.beginPath();
    ctx.arc(2, 2, 1.2, 0, Math.PI * 2);
    ctx.fill();
    return c;
  }
  function setupBackground() {
    bgRect = new Konva.Rect({
      x: -100000, y: -100000, width: 200000, height: 200000,
      fillPatternImage: makeDotPattern(), fillPatternRepeat: 'repeat', listening: false,
    });
    bgLayer.add(bgRect);
    bgLayer.batchDraw();
  }
  function updateDots() {
    if (!bgRect) return;
    bgRect.fillPatternImage(makeDotPattern());
    if (bgLayer) bgLayer.batchDraw();
  }
  function updateTransformerColors() {
    if (!tr) return;
    const accent = cssVar('--accent', '#4a9eff');
    tr.borderStroke(accent);
    tr.anchorStroke(accent);
    tr.anchorFill(cssVar('--bg', '#1a1a1a'));
    if (layer) layer.batchDraw();
  }
  function createStage() {
    // 手机桌面版/高分屏下把画布位图限制为 1x，避免大画布每帧填充数倍像素导致卡顿。
    Konva.pixelRatio = 1;
    stage = new Konva.Stage({ container: 'stage', width: 1, height: 1 });
    bgLayer = new Konva.Layer({ listening: false });
    layer = new Konva.Layer();
    tr = new Konva.Transformer({
      rotateEnabled: true,
      keepRatio: true,
      rotationSnaps: [0, 90, 180, 270, 360],
      rotationSnapTolerance: 6,
      enabledAnchors: ['top-left', 'top-right', 'bottom-left', 'bottom-right'],
      borderStroke: cssVar('--accent', '#4a9eff'),
      borderStrokeWidth: 1.5,
      anchorStroke: cssVar('--accent', '#4a9eff'),
      anchorFill: cssVar('--bg', '#1a1a1a'),
      anchorSize: 10,
      anchorCornerRadius: 2,
      rotateAnchorOffset: 28,
      padding: 4,
      ignoreStroke: true,
      shadowEnabled: false,
      boundBoxFunc: (oldBox, newBox) => (
        Math.abs(newBox.width) < 24 || Math.abs(newBox.height) < 24 ? oldBox : newBox
      ),
    });
    stage.add(bgLayer);
    stage.add(layer);
    layer.add(tr);
    // 画布按原图显示，图片统一使用最邻近采样（不做平滑插值）。
    layer.imageSmoothingEnabled(false);
    bgLayer.imageSmoothingEnabled(false);
  }
  function resizeStage() {
    if (!stage) return;
    updateTransformerMode();
    const rect = container.getBoundingClientRect();
    stage.size({ width: Math.max(1, Math.round(rect.width)), height: Math.max(1, Math.round(rect.height)) });
    updateViewportCulling();
    layer.batchDraw();
    positionSelbar();
  }
  function updateTransformerMode() {
    if (!tr) return;
    const desktop = isDesktopUi();
    const mode = desktop ? 'corners' : 'handle';
    if (tr.rotateMode() !== mode) tr.rotateMode(mode);
    const padding = desktop ? 6 : 4;
    if (tr.padding() !== padding) tr.padding(padding);
    const anchorSize = desktop ? 12 : 10;
    if (tr.anchorSize() !== anchorSize) tr.anchorSize(anchorSize);
  }

  /* ---------- 画布列表与布局保存 ---------- */
  function getNodes() { return layer ? layer.find('.item') : []; }
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }
  function newCanvasId() {
    return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function readCanvasIndex() {
    try {
      const raw = localStorage.getItem(CANVAS_INDEX_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object' || !Array.isArray(data.canvases)) return null;
      return data;
    } catch (e) { return null; }
  }
  function saveCanvasStore() {
    if (!canvasStore) return;
    try { localStorage.setItem(CANVAS_INDEX_KEY, JSON.stringify(canvasStore)); }
    catch (e) { console.warn('保存画布列表失败', e); }
  }
  function canvasLayoutKey(id) { return CANVAS_LAYOUT_PREFIX + id; }
  function readLayoutFor(id) {
    try {
      const raw = localStorage.getItem(canvasLayoutKey(id));
      if (!raw) return null;
      const data = JSON.parse(raw);
      return data && typeof data === 'object' ? data : null;
    } catch (e) { return null; }
  }
  function readLayout() {
    return canvasStore ? readLayoutFor(canvasStore.activeId) : null;
  }
  function initCanvasStore() {
    let store = readCanvasIndex();
    if (store) store.canvases = store.canvases.filter((c) => c && c.id);
    if (!store || !store.canvases.length) {
      const id = newCanvasId();
      const now = Date.now();
      let legacy = null;
      try {
        const raw = localStorage.getItem(LAYOUT_KEY);
        if (raw) legacy = JSON.parse(raw);
      } catch (e) { legacy = null; }
      if (legacy && typeof legacy === 'object') {
        try { localStorage.setItem(canvasLayoutKey(id), JSON.stringify(legacy)); } catch (e) { /* ignore */ }
      }
      store = {
        v: 1,
        activeId: id,
        canvases: [{ id, name: '画布1', createdAt: now, updatedAt: now, thumb: null }],
      };
    } else if (!store.canvases.some((c) => c.id === store.activeId)) {
      store.activeId = store.canvases[0].id;
    }
    if (store.canvases.length === 1 && !localStorage.getItem(canvasLayoutKey(store.activeId))) {
      try {
        const raw = localStorage.getItem(LAYOUT_KEY);
        if (raw) localStorage.setItem(canvasLayoutKey(store.activeId), raw);
      } catch (e) { /* ignore */ }
    }
    for (const c of store.canvases) {
      if (!c.name) c.name = '画布';
      if (typeof c.thumb !== 'string') c.thumb = null;
    }
    canvasStore = store;
    saveCanvasStore();
  }
  function currentCanvasItem() {
    if (!canvasStore) return null;
    return canvasStore.canvases.find((c) => c.id === canvasStore.activeId) || null;
  }
  function updateCanvasButton() {
    if (!canvasCurrentName) return;
    const item = currentCanvasItem();
    canvasCurrentName.textContent = item ? item.name : '画布';
  }
  function nextCanvasName() {
    const names = new Set((canvasStore ? canvasStore.canvases : []).map((c) => c.name));
    let i = 1;
    while (names.has(`画布${i}`)) i++;
    return `画布${i}`;
  }
  function captureCanvasThumbnail() {
    if (!stage || !booted || crop.active || !getNodes().length) return null;
    const wasVisible = tr.visible();
    tr.visible(false);
    let url = null;
    try {
      const ratio = 160 / Math.max(1, stage.width());
      url = stage.toDataURL({ pixelRatio: ratio, mimeType: 'image/png' });
    } catch (e) { url = null; }
    finally {
      tr.visible(wasVisible);
      layer.batchDraw();
    }
    return url;
  }
  function refreshActiveCanvasThumb() {
    if (!canvasStore || !booted || crop.active) return;
    const item = currentCanvasItem();
    if (!item) return;
    const thumb = captureCanvasThumbnail();
    if (thumb === item.thumb) return;
    item.thumb = thumb;
    saveCanvasStore();
  }
  function finiteView(v) {
    return !!(v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.scale) && v.scale > 0);
  }
  function applyView(v) {
    if (!finiteView(v)) return;
    const s = clamp(v.scale, MIN_SCALE, MAX_SCALE);
    stage.scale({ x: s, y: s });
    stage.position({ x: v.x, y: v.y });
    updateViewportCulling();
    layer.batchDraw();
  }
  function updateViewportCulling() {
    if (!stage || !layer || crop.active) return;
    const margin = 120;
    const vw = stage.width();
    const vh = stage.height();
    let changed = false;
    for (const n of getNodes()) {
      if (n === selected || n === draggingNode) {
        if (!n.visible()) { n.visible(true); changed = true; }
        continue;
      }
      const t = n.getAbsoluteTransform();
      const w = n.width();
      const h = n.height();
      const pts = [
        t.point({ x: 0, y: 0 }),
        t.point({ x: w, y: 0 }),
        t.point({ x: w, y: h }),
        t.point({ x: 0, y: h }),
      ];
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      const visible = maxX >= -margin && minX <= vw + margin && maxY >= -margin && minY <= vh + margin;
      if (n.visible() !== visible) { n.visible(visible); changed = true; }
    }
    if (changed) layer.batchDraw();
  }
  function serialize() {
    return {
      v: 1,
      view: { x: stage.x(), y: stage.y(), scale: stage.scaleX() },
      nodes: getNodes().map((n) => {
        const out = {
          filename: n.getAttr('filename'),
          x: n.x(), y: n.y(), rotation: n.rotation(),
          scaleX: n.scaleX(), scaleY: n.scaleY(),
        };
        const c = n.crop ? n.crop() : null;
        if (c && [c.x, c.y, c.width, c.height].every(Number.isFinite) && c.width > 0 && c.height > 0) {
          out.crop = { x: c.x, y: c.y, width: c.width, height: c.height };
        }
        return out;
      }),
    };
  }
  function saveLayout() {
    if (!booted || !canvasStore) return;
    try { localStorage.setItem(canvasLayoutKey(canvasStore.activeId), JSON.stringify(serialize())); }
    catch (e) { /* 忽略存储失败 */ }
  }
  function scheduleSave() {
    if (!booted) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = null; saveLayout(); }, 180);
  }
  function flushSave() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    saveLayout();
  }

  /* ---------- 撤销 / 重做（只记录节点内容，不记录视图平移缩放） ---------- */
  const HISTORY_LIMIT = 60;
  function resetHistory() {
    historyStates = [JSON.stringify(serialize().nodes)];
    historyIndex = 0;
  }
  function commitHistory() {
    if (restoringHistory || !booted) return;
    const state = JSON.stringify(serialize().nodes);
    if (!historyStates.length) {
      historyStates = [state];
      historyIndex = 0;
      return;
    }
    if (historyStates[historyIndex] === state) return;
    historyStates = historyStates.slice(0, historyIndex + 1);
    historyStates.push(state);
    if (historyStates.length > HISTORY_LIMIT) {
      historyStates.splice(0, historyStates.length - HISTORY_LIMIT);
    }
    historyIndex = historyStates.length - 1;
    updateViewportCulling();
  }
  async function applyHistoryState() {
    if (restoringHistory) return;
    restoringHistory = true;
    try {
      if (crop.active) cancelCrop();
      closeContextMenu();
      closeCanvasMenu();
      closeMoreMenu();
      if (picker.open) closePicker();
      select(null);
      for (const n of getNodes()) n.destroy();
      refreshEmpty();
      let nodes = [];
      try { nodes = JSON.parse(historyStates[historyIndex] || '[]'); }
      catch (e) { nodes = []; }
      const restored = await restoreNodes(nodes);
      refreshEmpty();
      updateViewportCulling();
      layer.batchDraw();
      scheduleSave();
      positionSelbar();
      if (restored === null) toast('无法读取图库数据，撤销/重做未完成');
      else if (restored && restored.libraryFailed) toast('图库暂时无法读取，部分图片没有恢复');
      else if (restored && restored.missing) toast(`有 ${restored.missing} 张图片找不到，已跳过`);
    } finally {
      restoringHistory = false;
    }
  }
  async function undoCanvas() {
    if (restoringHistory || historyIndex <= 0) return;
    historyIndex--;
    await applyHistoryState();
  }
  async function redoCanvas() {
    if (restoringHistory || historyIndex >= historyStates.length - 1) return;
    historyIndex++;
    await applyHistoryState();
  }

  /* ---------- 图片节点 ---------- */
  function centerLayout(w, h, offsetIndex) {
    const vw = Math.max(1, stage.width());
    const vh = Math.max(1, stage.height());
    const zoom = Math.max(0.01, stage.scaleX());
    const raw = Math.min(1, (vw * 0.7) / (w * zoom), (vh * 0.7) / (h * zoom));
    const s = Number.isFinite(raw) && raw > 0 ? raw : 1;
    const cx = (vw / 2 - stage.x()) / stage.scaleX();
    const cy = (vh / 2 - stage.y()) / stage.scaleY();
    const off = ((offsetIndex || 0) * 24) / zoom;
    return {
      x: cx - (w * s) / 2 + off,
      y: cy - (h * s) / 2 + off,
      rotation: 0,
      scaleX: s,
      scaleY: s,
    };
  }
  function loadImageUrl(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('无法读取图片'));
      img.src = url;
    });
  }
  function normalizeCrop(cropInfo, srcW, srcH) {
    if (!cropInfo || typeof cropInfo !== 'object') return null;
    let x = Number(cropInfo.x);
    let y = Number(cropInfo.y);
    let width = Number(cropInfo.width);
    let height = Number(cropInfo.height);
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null;
    x = clamp(x, 0, Math.max(0, srcW - 1));
    y = clamp(y, 0, Math.max(0, srcH - 1));
    width = clamp(width, 1, srcW - x);
    height = clamp(height, 1, srcH - y);
    if (width < 1 || height < 1) return null;
    return { x, y, width, height };
  }
  async function createNodeFromBlob(filename, blob, layout, offsetIndex) {
    const url = URL.createObjectURL(blob);
    let img;
    try {
      img = await loadImageUrl(url);
    } catch (e) {
      URL.revokeObjectURL(url);
      throw e;
    }
    const srcW = img.naturalWidth || img.width || 1;
    const srcH = img.naturalHeight || img.height || 1;
    const cropInfo = layout ? normalizeCrop(layout.crop, srcW, srcH) : null;
    const w = cropInfo ? cropInfo.width : srcW;
    const h = cropInfo ? cropInfo.height : srcH;
    const pos = layout || centerLayout(w, h, offsetIndex);
    const node = new Konva.Image({
      name: 'item',
      image: img,
      width: w,
      height: h,
      x: Number.isFinite(pos.x) ? pos.x : 0,
      y: Number.isFinite(pos.y) ? pos.y : 0,
      rotation: Number.isFinite(pos.rotation) ? pos.rotation : 0,
      scaleX: Number.isFinite(pos.scaleX) ? pos.scaleX : 1,
      scaleY: Number.isFinite(pos.scaleY) ? pos.scaleY : 1,
      draggable: true,
      perfectDrawEnabled: false,
    });
    if (cropInfo) node.crop(cropInfo);
    node.setAttr('filename', filename);
    node.setAttr('objectUrl', url);
    node.on('dragstart', () => {
      if (gestureLocked) { node.stopDrag(); return; }
      draggingNode = node;
      select(node);
    });
    node.on('dragend', () => {
      if (draggingNode === node) draggingNode = null;
      scheduleSave();
      positionSelbar();
      commitHistory();
    });
    node.on('dragmove', positionSelbar);
    node.on('transform', positionSelbar);
    node.on('transformend', () => {
      scheduleSave();
      positionSelbar();
      commitHistory();
    });
    node.on('destroy', () => {
      const u = node.getAttr('objectUrl');
      if (u) URL.revokeObjectURL(u);
    });
    layer.add(node);
    tr.moveToTop();
    return node;
  }

  function select(node) {
    selected = node || null;
    tr.nodes(selected ? [selected] : []);
    if (selected) tr.moveToTop();
    refreshSelbar();
    updateViewportCulling();
    layer.batchDraw();
  }
  function isDesktopUi() {
    return window.innerWidth > 760;
  }
  function positionSelbar() {
    if (!selbar) return;
    if (!isDesktopUi()) {
      selbar.classList.remove('desktop-follow');
      selbar.style.left = '';
      selbar.style.top = '';
      selbar.style.bottom = '';
      selbar.style.transform = '';
      return;
    }
    if (!selected || !selected.getParent || !selected.getParent() || crop.active || ctxMenuOpen) return;
    if (selbar.classList.contains('hidden')) return;
    selbar.classList.add('desktop-follow');
    const stageW = stage.width();
    const stageH = stage.height();
    const rect = selected.getClientRect({ skipShadow: true, skipStroke: true });
    const barW = selbar.offsetWidth;
    const barH = selbar.offsetHeight;
    const margin = 8;
    const gap = 8;
    let left = rect.x + rect.width / 2 - barW / 2;
    left = clamp(left, margin, Math.max(margin, stageW - barW - margin));
    const spaceBelow = stageH - (rect.y + rect.height) - margin;
    const spaceAbove = rect.y - margin;
    let top;
    if (spaceBelow >= barH + gap) top = rect.y + rect.height + gap;
    else if (spaceAbove >= barH + gap) top = rect.y - barH - gap;
    else top = spaceBelow >= spaceAbove ? (stageH - barH - margin) : margin;
    top = clamp(top, margin, Math.max(margin, stageH - barH - margin));
    selbar.style.left = `${Math.round(left)}px`;
    selbar.style.top = `${Math.round(top)}px`;
    selbar.style.bottom = 'auto';
    selbar.style.transform = 'none';
  }
  function refreshSelbar() {
    const show = !!(selected && selected.getParent && selected.getParent()) && !crop.active && !ctxMenuOpen;
    selbar.classList.toggle('hidden', !show);
    btnTop.disabled = !show;
    btnUp.disabled = !show;
    btnDown.disabled = !show;
    btnCopy.disabled = !show;
    btnCrop.disabled = !show;
    btnDel.disabled = !show;
    positionSelbar();
  }
  function itemFromTarget(target) {
    if (!target) return null;
    if (target.hasName && target.hasName('item')) return target;
    if (target.findAncestor) return target.findAncestor('.item');
    return null;
  }
  function closeContextMenu() {
    if (!ctxMenuOpen) return;
    ctxMenuOpen = false;
    if (ctxMenu) ctxMenu.classList.add('hidden');
    refreshSelbar();
  }
  function openContextMenu(node, clientX, clientY) {
    if (!isDesktopUi() || crop.active) return;
    closeCanvasMenu();
    closeMoreMenu();
    ctxMenuOpen = true;
    if (node && selected !== node) select(node);
    else refreshSelbar();
    if (!ctxMenu) return;
    ctxMenu.classList.remove('hidden');
    const w = ctxMenu.offsetWidth;
    const h = ctxMenu.offsetHeight;
    const margin = 8;
    let left = clientX;
    let top = clientY;
    if (left + w > window.innerWidth - margin) left = window.innerWidth - w - margin;
    if (top + h > window.innerHeight - margin) top = window.innerHeight - h - margin;
    left = Math.max(margin, left);
    top = Math.max(margin, top);
    ctxMenu.style.left = `${Math.round(left)}px`;
    ctxMenu.style.top = `${Math.round(top)}px`;
  }
  function refreshEmpty() {
    emptyEl.classList.toggle('hidden', getNodes().length > 0);
  }
  function deleteSelected() {
    if (!selected) return;
    const node = selected;
    if (draggingNode === node) draggingNode = null;
    select(null);
    node.destroy();
    refreshEmpty();
    scheduleSave();
    layer.batchDraw();
    commitHistory();
  }
  function moveSelected(dir) {
    if (!selected) return;
    if (dir > 0) selected.moveUp();
    else selected.moveDown();
    tr.moveToTop();
    layer.batchDraw();
    scheduleSave();
    commitHistory();
  }
  function bringSelectedToTop() {
    if (!selected) return;
    selected.moveToTop();
    tr.moveToTop();
    layer.batchDraw();
    scheduleSave();
    commitHistory();
  }
  async function duplicateSelected() {
    if (!selected) return;
    const src = selected;
    const ref = src.getAttr('filename');
    const url = src.getAttr('objectUrl');
    let blob = null;
    try { blob = await fetch(url).then((r) => r.blob()); }
    catch (e) { toast('复制失败'); return; }
    const zoom = Math.max(0.01, stage.scaleX());
    const c = src.crop ? src.crop() : null;
    const layout = {
      x: src.x() + 24 / zoom,
      y: src.y() + 24 / zoom,
      rotation: src.rotation(),
      scaleX: src.scaleX(),
      scaleY: src.scaleY(),
      crop: c && c.width > 0 && c.height > 0 ? { x: c.x, y: c.y, width: c.width, height: c.height } : null,
    };
    let newRef = ref;
    if (isLocalRef(ref)) {
      newRef = makeLocalKey();
      try { await canvasFilePut(newRef, blob); }
      catch (e) { toast('复制失败'); return; }
    }
    try {
      const node = await createNodeFromBlob(newRef, blob, layout, 0);
      select(node);
      refreshEmpty();
      scheduleSave();
      layer.batchDraw();
      commitHistory();
    } catch (e) {
      if (newRef !== ref) canvasFileDel(newRef);
      toast('复制失败');
    }
  }
  function startCrop() {
    if (!selected || crop.active) return;
    const node = selected;
    const img = node.image && node.image();
    if (!img) return;
    const srcW = img.naturalWidth || img.width || 1;
    const srcH = img.naturalHeight || img.height || 1;
    const c = node.crop && node.crop();
    const current = (c && [c.x, c.y, c.width, c.height].every(Number.isFinite) && c.width > 0 && c.height > 0)
      ? { x: c.x, y: c.y, w: c.width, h: c.height }
      : { x: 0, y: 0, w: srcW, h: srcH };
    crop.active = true;
    crop.node = node;
    crop.current = current;
    crop.area = { w: srcW, h: srcH };
    crop.bounds = { x: current.x, y: current.y, w: current.w, h: current.h };
    tr.nodes([]);
    crop.others = getNodes().filter((n) => n !== node);
    for (const n of crop.others) n.draggable(false);
    node.visible(false);
    refreshSelbar();
    if (cropbar) cropbar.classList.remove('hidden');

    const accent = cssVar('--accent', '#4a9eff');
    const bg = cssVar('--bg', '#1a1a1a');
    crop.group = new Konva.Group({
      name: 'crop-overlay',
      x: node.x(), y: node.y(), rotation: node.rotation(),
      scaleX: node.scaleX(), scaleY: node.scaleY(), listening: false,
    });
    crop.preview = new Konva.Image({
      name: 'crop-preview', image: img, opacity: 0.35, listening: false,
      x: -current.x, y: -current.y, width: srcW, height: srcH,
      perfectDrawEnabled: false,
    });
    crop.inner = new Konva.Image({
      name: 'crop-inner', image: img, listening: false,
      x: 0, y: 0, width: current.w, height: current.h,
      perfectDrawEnabled: false,
    });
    crop.border = new Konva.Rect({
      name: 'crop-border',
      x: 0, y: 0, width: current.w, height: current.h,
      stroke: accent, strokeWidth: 1, listening: false,
    });
    crop.group.add(crop.preview, crop.inner, crop.border);
    layer.add(crop.group);
    crop.handles = [];
    for (let i = 0; i < 4; i++) {
      const handle = new Konva.Rect({
        name: 'crop-handle',
        x: 0, y: 0, width: 14, height: 14, offsetX: 7, offsetY: 7,
        fill: bg, stroke: accent, strokeWidth: 1.5, cornerRadius: 2,
        draggable: true,
      });
      handle.on('dragstart', () => { crop.draggingHandle = handle; });
      handle.on('dragmove', () => onCropHandleMove(i, handle));
      handle.on('dragend', () => {
        if (crop.draggingHandle === handle) crop.draggingHandle = null;
        refreshCropUI();
      });
      layer.add(handle);
      crop.handles.push(handle);
    }
    refreshCropUI();
  }
  function refreshCropUI() {
    if (!crop.active || !crop.node) return;
    const b = crop.bounds;
    const c = crop.current;
    const node = crop.node;
    const stageZoom = Math.max(0.01, stage.scaleX());
    if (crop.inner) {
      crop.inner.crop({ x: b.x, y: b.y, width: b.w, height: b.h });
      crop.inner.position({ x: b.x - c.x, y: b.y - c.y });
      crop.inner.size({ width: b.w, height: b.h });
    }
    if (crop.border) {
      crop.border.position({ x: b.x - c.x, y: b.y - c.y });
      crop.border.size({ width: b.w, height: b.h });
      crop.border.strokeWidth(1.5 / Math.max(0.01, Math.abs(node.scaleX()) * stageZoom));
    }
    const corners = [
      { x: b.x - c.x, y: b.y - c.y },
      { x: b.x + b.w - c.x, y: b.y - c.y },
      { x: b.x + b.w - c.x, y: b.y + b.h - c.y },
      { x: b.x - c.x, y: b.y + b.h - c.y },
    ];
    const size = 14 / stageZoom;
    corners.forEach((pt, i) => {
      const h = crop.handles[i];
      if (!h) return;
      const pos = node.getTransform().point(pt);
      h.size({ width: size, height: size });
      h.offset({ x: size / 2, y: size / 2 });
      h.position({ x: pos.x, y: pos.y });
      h.strokeWidth(1.5 / stageZoom);
    });
    layer.batchDraw();
  }
  function onCropHandleMove(index, handle) {
    if (!crop.active || !crop.node) return;
    const node = crop.node;
    const c = crop.current;
    const inv = node.getTransform().copy().invert();
    const local = inv.point({ x: handle.x(), y: handle.y() });
    const source = { x: local.x + c.x, y: local.y + c.y };
    const b = crop.bounds;
    const area = crop.area;
    let left = b.x, top = b.y, right = b.x + b.w, bottom = b.y + b.h;
    const min = Math.min(8, area.w, area.h);
    if (index === 0) {
      left = clamp(source.x, 0, right - min);
      top = clamp(source.y, 0, bottom - min);
    } else if (index === 1) {
      right = clamp(source.x, left + min, area.w);
      top = clamp(source.y, 0, bottom - min);
    } else if (index === 2) {
      right = clamp(source.x, left + min, area.w);
      bottom = clamp(source.y, top + min, area.h);
    } else {
      left = clamp(source.x, 0, right - min);
      bottom = clamp(source.y, top + min, area.h);
    }
    crop.bounds = { x: left, y: top, w: right - left, h: bottom - top };
    refreshCropUI();
  }
  function applyCrop() {
    if (!crop.active || !crop.node) return;
    const node = crop.node;
    const b = crop.bounds;
    const c = crop.current;
    const world = node.getTransform().point({ x: b.x - c.x, y: b.y - c.y });
    exitCrop();
    node.x(world.x);
    node.y(world.y);
    node.width(b.w);
    node.height(b.h);
    node.crop({ x: b.x, y: b.y, width: b.w, height: b.h });
    select(node);
    scheduleSave();
    layer.batchDraw();
    commitHistory();
  }
  function cancelCrop() {
    if (!crop.active) return;
    const node = crop.node;
    exitCrop();
    if (node && node.getParent()) select(node);
  }
  function exitCrop() {
    if (!crop.active) return;
    if (crop.group) { crop.group.destroy(); crop.group = null; }
    for (const h of crop.handles) {
      try { h.destroy(); } catch (e) { /* ignore */ }
    }
    for (const n of crop.others) {
      if (n.getParent()) n.draggable(true);
    }
    crop.others = [];
    crop.handles = [];
    crop.draggingHandle = null;
    crop.preview = null;
    crop.inner = null;
    crop.border = null;
    const node = crop.node;
    crop.active = false;
    crop.node = null;
    if (node) {
      node.visible(true);
      node.draggable(true);
    }
    if (cropbar) cropbar.classList.add('hidden');
    refreshSelbar();
    updateViewportCulling();
    layer.batchDraw();
    setTimeout(consumePendingCanvasAdds, 0);
  }
  function fitView() {
    if (crop.active) cancelCrop();
    const nodes = getNodes();
    if (!nodes.length) { layer.batchDraw(); return; }
    const W = stage.width();
    const H = stage.height();
    stage.scale({ x: 1, y: 1 });
    stage.position({ x: 0, y: 0 });
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const n of nodes) {
      const r = n.getClientRect({ skipShadow: true, skipStroke: true });
      x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y);
      x2 = Math.max(x2, r.x + r.width); y2 = Math.max(y2, r.y + r.height);
    }
    const w = Math.max(1, x2 - x1);
    const h = Math.max(1, y2 - y1);
    const pad = Math.min(W, H) < 520 ? 20 : 48;
    const s = clamp(Math.min((W - pad * 2) / w, (H - pad * 2) / h), 0.1, 1.5);
    stage.scale({ x: s, y: s });
    stage.position({ x: (W - w * s) / 2 - x1 * s, y: (H - h * s) / 2 - y1 * s });
    updateViewportCulling();
    layer.batchDraw();
    positionSelbar();
    scheduleSave();
  }

  async function restoreNodes(nodes) {
    const refs = nodes.map((n) => (n && n.filename ? n.filename : '')).filter(Boolean);
    const libRefs = [...new Set(refs.filter((f) => !isLocalRef(f)))];
    const localRefs = [...new Set(refs.filter(isLocalRef))];
    const blobMap = new Map();
    let libraryFailed = false;

    if (libRefs.length) {
      let db = null;
      try {
        db = await openLibraryDb();
        if (hasStore(db, 'images')) {
          const blobs = await Promise.all(libRefs.map((f) => getFromDb(db, 'images', f)));
          libRefs.forEach((f, i) => { if (blobs[i]) blobMap.set(f, blobs[i]); });
        }
      } catch (e) {
        libraryFailed = true;
      } finally {
        if (db) db.close();
      }
    }
    if (localRefs.length) {
      try {
        const blobs = await canvasFileGetMany(localRefs);
        localRefs.forEach((f, i) => { if (blobs[i]) blobMap.set(f, blobs[i]); });
      } catch (e) { /* 本地图片读不到时按缺失处理 */ }
    }

    let count = 0;
    let missing = 0;
    for (const n of nodes) {
      if (!n || !n.filename) continue;
      const blob = blobMap.get(n.filename);
      if (!blob) { missing++; continue; }
      try {
        await createNodeFromBlob(n.filename, blob, {
          x: n.x, y: n.y, rotation: n.rotation, scaleX: n.scaleX, scaleY: n.scaleY,
          crop: n.crop,
        }, 0);
        count++;
      } catch (e) { missing++; }
    }
    return { count, missing, libraryFailed };
  }
  async function addFilesToCanvas(files) {
    if (!files.length) return;
    let added = 0;
    let db = null;
    try {
      db = await openLibraryDb();
      if (!hasStore(db, 'images')) { toast('图库里还没有图片'); return; }
      for (const file of files) {
        const blob = await getFromDb(db, 'images', file);
        if (!blob) { toast(`找不到图片：${displayName(file)}`); continue; }
        try {
          await createNodeFromBlob(file, blob, null, added);
          added++;
        } catch (e) {
          toast(`无法读取图片：${displayName(file)}`);
        }
      }
    } catch (e) {
      toast('无法打开图库数据');
    } finally {
      if (db) db.close();
    }
    if (added) {
      refreshEmpty();
      scheduleSave();
      layer.batchDraw();
      commitHistory();
    }
    return added;
  }

  async function consumePendingCanvasAdds() {
    if (!booted || pendingCanvasAddBusy || crop.active) return;
    if (typeof tukuCanvasPendingTake !== 'function') return;
    let totalAdded = 0;
    while (true) {
      const files = tukuCanvasPendingTake();
      if (!files.length) break;
      pendingCanvasAddBusy = true;
      try {
        const added = await addFilesToCanvas(files);
        totalAdded += Number(added) || 0;
      } catch (e) {
        console.error(e);
      } finally {
        pendingCanvasAddBusy = false;
      }
      if (!booted || crop.active) break;
    }
    if (totalAdded) toast(`已添加 ${totalAdded} 张图片到参考画布`);
  }

  async function addTempLocalFiles(items) {
    let added = 0;
    for (const item of items) {
      const key = makeLocalKey();
      try {
        await canvasFilePut(key, item.file);
        await createNodeFromBlob(key, item.file, null, added);
        added++;
      } catch (e) {
        await canvasFileDel(key);
        toast(`无法添加：${item.file.name}`);
      }
    }
    if (added) {
      refreshEmpty();
      scheduleSave();
      layer.batchDraw();
      toast(`已添加 ${added} 张临时图片`);
      commitHistory();
    }
  }

  async function directImportToLibrary(items) {
    await ensureDataLayer();
    const results = [];
    for (const item of items) {
      let fn = null;
      try {
        const blob = item.file;
        const size = await imageSize(blob);
        const preferred = item.preferredName ? String(item.preferredName) : '';
        if (preferred) {
          if (await filenameInUse(preferred)) {
            results.push({ ok: true, filename: preferred });
            continue;
          }
          fn = preferred;
        } else {
          fn = await allocateFilename(blob.name || item.name || 'image', new Date());
        }
        await idbPut('images', fn, blob);
        runSql('BEGIN');
        runSql('INSERT INTO images (filename, width, height, description, favorite) VALUES (?, ?, ?, ?, 0)', [fn, size.width, size.height, '']);
        if (item.meta) applyImageMeta(lastId(), item.meta);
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
    return results;
  }

  function requestMainImport(items) {
    return new Promise((resolve) => {
      if (!('BroadcastChannel' in window)) { resolve({ handled: false }); return; }
      let ch;
      try { ch = new BroadcastChannel('tuku-canvas-bridge'); }
      catch (e) { resolve({ handled: false }); return; }
      const id = `imp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      let acked = false;
      let done = false;
      let ackTimer = null;
      let resultTimer = null;
      const finish = (val) => {
        if (done) return;
        done = true;
        if (ackTimer) clearTimeout(ackTimer);
        if (resultTimer) clearTimeout(resultTimer);
        try { ch.close(); } catch (e) { /* ignore */ }
        resolve(val);
      };
      ackTimer = setTimeout(() => { if (!acked) finish({ handled: false }); }, 400);
      ch.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg || msg.id !== id) return;
        if (msg.type === 'tuku-import-local-ack') {
          if (acked) return;
          acked = true;
          clearTimeout(ackTimer);
          resultTimer = setTimeout(() => finish({ handled: true, error: '导入图库超时' }), 120000);
        } else if (msg.type === 'tuku-import-local-result') {
          finish({ handled: true, results: Array.isArray(msg.results) ? msg.results : [] });
        }
      };
      try {
        ch.postMessage({
          type: 'tuku-import-local',
          id,
          files: items.map((item) => ({
            name: item.file.name,
            preferredName: item.preferredName || '',
            meta: item.meta || null,
            blob: item.file,
          })),
        });
      } catch (e) {
        finish({ handled: false });
      }
    });
  }

  async function importLocalFilesToLibrary(items) {
    const bridge = await requestMainImport(items);
    let results = null;
    if (bridge.handled) {
      if (bridge.error) { toast(bridge.error); return; }
      results = bridge.results;
    } else {
      try { results = await directImportToLibrary(items); }
      catch (e) { toast(`导入图库失败：${e && e.message ? e.message : e}`); return; }
    }
    let ok = 0;
    let failed = 0;
    for (let i = 0; i < items.length; i++) {
      const r = results[i];
      if (!r || !r.ok || !r.filename) { failed++; continue; }
      try {
        await createNodeFromBlob(r.filename, items[i].file, null, ok);
        ok++;
      } catch (e) { failed++; }
    }
    if (ok) {
      refreshEmpty();
      scheduleSave();
      layer.batchDraw();
      commitHistory();
    }
    if (failed) toast(`已导入图库 ${ok} 张，${failed} 张失败`);
    else if (ok) toast(`已导入图库 ${ok} 张`);
  }

  async function addLocalItems(items, mode) {
    if (!items.length) return;
    if (mode === 'library') {
      toast('正在导入图库…');
      await importLocalFilesToLibrary(items);
    } else {
      await addTempLocalFiles(items);
    }
  }

  /* ---------- 从图库添加（复用主图库找图） ---------- */
  const searchPanel = {
    built: false,
    loading: null,
    controller: null,
    root: null,
    resultsEl: null,
    recById: new Map(),
    selectedIds: new Set(),
  };
  function updatePickerOk() {
    if (picker.tab === 'local') {
      const n = picker.localFiles.length;
      if (picker.localMode === 'library') {
        pickerOk.disabled = n === 0;
        pickerOk.textContent = n ? `导入图库 (${n})` : '导入图库';
      } else {
        pickerOk.disabled = n === 0;
        pickerOk.textContent = n ? `添加 (${n})` : '添加';
      }
    } else {
      const n = searchPanel.selectedIds.size;
      pickerOk.disabled = n === 0;
      pickerOk.textContent = n ? `添加 (${n})` : '添加';
    }
  }
  function setPickerTab(tab) {
    picker.tab = tab === 'local' ? 'local' : 'library';
    const isLocal = picker.tab === 'local';
    if (tabLibrary) {
      tabLibrary.classList.toggle('active', !isLocal);
      tabLibrary.setAttribute('aria-selected', String(!isLocal));
    }
    if (tabLocal) {
      tabLocal.classList.toggle('active', isLocal);
      tabLocal.setAttribute('aria-selected', String(isLocal));
    }
    if (panelLibrary) panelLibrary.classList.toggle('hidden', isLocal);
    if (panelLocal) panelLocal.classList.toggle('hidden', !isLocal);
    updatePickerOk();
  }
  function clearSearchSelectionUI() {
    if (!searchPanel.resultsEl) return;
    searchPanel.resultsEl.querySelectorAll('.card.selected').forEach((card) => {
      card.classList.remove('selected');
      const box = card.querySelector('.sel-box');
      if (box) box.textContent = '☐';
    });
  }
  function localFileKey(file) {
    return `${file.name || ''}|${file.size || 0}|${file.lastModified || 0}`;
  }
  function renderLocalPreview() {
    const items = picker.localFiles;
    if (!items.length) {
      picker.localIndex = 0;
      if (localPreviewImg) {
        localPreviewImg.style.display = 'none';
        localPreviewImg.removeAttribute('src');
      }
      if (localPreviewEmpty) localPreviewEmpty.style.display = '';
      if (localCount) localCount.textContent = '未选择图片';
    } else {
      if (picker.localIndex >= items.length) picker.localIndex = items.length - 1;
      if (picker.localIndex < 0) picker.localIndex = 0;
      const cur = items[picker.localIndex];
      if (localPreviewImg) {
        localPreviewImg.style.display = 'block';
        localPreviewImg.src = cur.url;
      }
      if (localPreviewEmpty) localPreviewEmpty.style.display = 'none';
      if (localCount) localCount.textContent = `共 ${items.length} 张，当前第 ${picker.localIndex + 1} 张`;
    }
    if (localPrev) localPrev.disabled = picker.localIndex <= 0;
    if (localNext) localNext.disabled = picker.localIndex >= items.length - 1;
    if (localRemove) localRemove.disabled = !items.length;
    updatePickerOk();
  }
  function addLocalFiles(fileList) {
    const seen = new Set(picker.localFiles.map((it) => localFileKey(it.file)));
    const before = picker.localFiles.length;
    let skipped = 0;
    for (const file of fileList) {
      if (!LOCAL_EXTS.has(extOfName(file.name))) { skipped++; continue; }
      const key = localFileKey(file);
      if (seen.has(key)) { skipped++; continue; }
      seen.add(key);
      picker.localFiles.push({ file, url: URL.createObjectURL(file) });
    }
    if (!before && picker.localFiles.length) picker.localIndex = 0;
    if (skipped) toast(`已跳过 ${skipped} 个不支持或重复的文件`);
    renderLocalPreview();
  }
  async function ensureSearchReady() {
    await ensureDataLayer();
    if (typeof createGrid !== 'function') await loadScript('js/widgets.js' + ASSET_QUERY);
    if (typeof semanticSubscribe !== 'function') await loadScript('js/semantic.js' + ASSET_QUERY);
    if (typeof searchImagesSemantic !== 'function') await loadScript('js/semantic_search.js' + ASSET_QUERY);
    if (typeof createSearchController !== 'function') await loadScript('js/pages/search.js' + ASSET_QUERY);
  }
  function buildSearchPanel() {
    const root = document.getElementById('search-root');
    if (!root) return;
    root.innerHTML = `${searchFormHtml('cv')}<div id="cv-results" class="gallery mode-small"></div>`;
    searchPanel.root = root;
    searchPanel.resultsEl = root.querySelector('#cv-results');
    searchPanel.built = true;
    searchPanel.selectedIds = new Set();
    searchPanel.controller = createSearchController(root, {
      prefix: 'cv',
      onResults: (records) => {
        searchPanel.recById = new Map(records.map((r) => [r.id, r]));
        searchPanel.selectedIds.clear();
        if (searchPanel.resultsEl) {
          createGrid(searchPanel.resultsEl, records, {
            mode: state.viewMode,
            selectionMode: true,
            selectedIds: searchPanel.selectedIds,
            emptyText: '没有符合条件的图片',
            onSelectionChange: updatePickerOk,
          });
        }
        updatePickerOk();
      },
      onError: (e) => {
        if (searchPanel.resultsEl) {
          createGrid(searchPanel.resultsEl, [], {
            mode: state.viewMode,
            emptyText: `搜索失败：${e && e.message ? e.message : e}`,
          });
        }
        updatePickerOk();
      },
    });
  }
  async function initSearchPanel() {
    if (searchPanel.built) return true;
    if (searchPanel.loading) return searchPanel.loading;
    searchPanel.loading = (async () => {
      try {
        await ensureSearchReady();
        buildSearchPanel();
        return true;
      } catch (e) {
        console.error(e);
        const root = document.getElementById('search-root');
        if (root) {
          root.innerHTML = '';
          const div = document.createElement('div');
          div.className = 'muted';
          div.textContent = `找图加载失败：${e && e.message ? e.message : e}`;
          root.appendChild(div);
        }
        return false;
      } finally {
        searchPanel.loading = null;
      }
    })();
    return searchPanel.loading;
  }
  async function openPicker() {
    if (picker.open) return;
    if (crop.active) cancelCrop();
    closeContextMenu();
    closeCanvasMenu();
    closeMoreMenu();
    picker.open = true;
    for (const item of picker.localFiles) {
      try { URL.revokeObjectURL(item.url); } catch (e) { /* ignore */ }
    }
    picker.localFiles = [];
    picker.localIndex = 0;
    picker.localMode = 'local';
    picker.tab = 'library';
    if (localFile) localFile.value = '';
    const radios = document.querySelectorAll('input[name="local-mode"]');
    radios.forEach((r) => { r.checked = r.value === 'local'; });
    setPickerTab('library');
    renderLocalPreview();
    pickerBackdrop.classList.remove('hidden');
    updatePickerOk();
    const ok = await initSearchPanel();
    if (!picker.open) return;
    if (!ok) return;
    try {
      await loadOrCreateDb();
      await loadConfigFromDb();
    } catch (e) { /* 刷新数据失败时使用已加载的数据 */ }
    searchPanel.selectedIds.clear();
    clearSearchSelectionUI();
    updatePickerOk();
    if (searchPanel.controller) searchPanel.controller.run();
  }
  function closePicker() {
    if (!picker.open) return;
    picker.open = false;
    for (const item of picker.localFiles) {
      try { URL.revokeObjectURL(item.url); } catch (e) { /* ignore */ }
    }
    picker.localFiles = [];
    picker.localIndex = 0;
    if (localFile) localFile.value = '';
    searchPanel.selectedIds.clear();
    clearSearchSelectionUI();
    pickerBackdrop.classList.add('hidden');
    renderLocalPreview();
  }
  async function confirmPick() {
    if (picker.tab === 'local') {
      const items = picker.localFiles.slice();
      const mode = picker.localMode;
      if (!items.length) return;
      closePicker();
      await addLocalItems(items, mode);
      return;
    }
    const files = [];
    for (const id of searchPanel.selectedIds) {
      const rec = searchPanel.recById.get(id);
      if (rec && rec.filename) files.push(rec.filename);
    }
    if (!files.length) return;
    closePicker();
    await addFilesToCanvas(files);
  }

  /* ---------- 指针与手势 ---------- */
  function isBlankPointer(e) {
    if (!stage) return true;
    const rect = container.getBoundingClientRect();
    const hit = stage.getIntersection({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    if (crop.active) return !(hit && hit.hasName && hit.hasName('crop-handle'));
    return !hit || hit === stage;
  }
  function beginTwoFingerGesture() {
    gestureLocked = true;
    panState = null;
    pinchState = null;
    container.style.cursor = 'default';
    if (draggingNode) {
      try { draggingNode.stopDrag(); } catch (e) { /* ignore */ }
      draggingNode = null;
    }
    if (crop.draggingHandle) {
      try { crop.draggingHandle.stopDrag(); } catch (e) { /* ignore */ }
      crop.draggingHandle = null;
    }
    if (!crop.active && selected) {
      savedSelection = selected;
      tr.nodes([]);
      layer.batchDraw();
    }
    const p = [...pointers.values()];
    if (p.length < 2) return;
    pinchState = {
      d: Math.max(1, dist(p[0], p[1])),
      m: mid(p[0], p[1]),
      scale: stage.scaleX(),
      x: stage.x(),
      y: stage.y(),
    };
  }
  function applyPinch() {
    const p = [...pointers.values()];
    if (p.length < 2 || !pinchState) return;
    const d = Math.max(1, dist(p[0], p[1]));
    const m = mid(p[0], p[1]);
    const rect = container.getBoundingClientRect();
    const newScale = clamp(pinchState.scale * (d / Math.max(1, pinchState.d)), MIN_SCALE, MAX_SCALE);
    const wx = (pinchState.m.x - rect.left - pinchState.x) / pinchState.scale;
    const wy = (pinchState.m.y - rect.top - pinchState.y) / pinchState.scale;
    stage.scale({ x: newScale, y: newScale });
    stage.position({ x: m.x - rect.left - wx * newScale, y: m.y - rect.top - wy * newScale });
    if (crop.active) refreshCropUI();
    updateViewportCulling();
    positionSelbar();
    scheduleSave();
  }
  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      gestureLocked = false;
      if (isBlankPointer(e)) {
        panState = { id: e.pointerId, sx: e.clientX, sy: e.clientY, tx: stage.x(), ty: stage.y() };
        container.style.cursor = 'grabbing';
      } else {
        panState = null;
      }
    } else if (pointers.size === 2) {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      beginTwoFingerGesture();
    } else {
      e.stopPropagation();
    }
  }
  function onPointerMove(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (gestureLocked) {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      if (pointers.size >= 2 && pinchState) applyPinch();
      return;
    }
    if (panState && panState.id === e.pointerId) {
      stage.position({
        x: panState.tx + (e.clientX - panState.sx),
        y: panState.ty + (e.clientY - panState.sy),
      });
      updateViewportCulling();
      positionSelbar();
      scheduleSave();
    }
  }
  function onPointerUp(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      if (gestureLocked) {
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 0);
        gestureLocked = false;
        if (savedSelection && savedSelection.getParent && savedSelection.getParent()) select(savedSelection);
        savedSelection = null;
      }
      pinchState = null;
      panState = null;
      container.style.cursor = 'default';
      scheduleSave();
    } else if (pointers.size === 1) {
      pinchState = null;
      panState = null;
    }
  }
  function onWheel(e) {
    e.preventDefault();
    closeContextMenu();
    closeCanvasMenu();
    closeMoreMenu();
    const rect = container.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const oldScale = stage.scaleX();
    const point = { x: (px - stage.x()) / oldScale, y: (py - stage.y()) / oldScale };
    const dir = e.deltaY > 0 ? -1 : 1;
    const newScale = clamp(oldScale * (dir > 0 ? 1.09 : 1 / 1.09), MIN_SCALE, MAX_SCALE);
    stage.scale({ x: newScale, y: newScale });
    stage.position({ x: px - point.x * newScale, y: py - point.y * newScale });
    if (crop.active) refreshCropUI();
    updateViewportCulling();
    positionSelbar();
    scheduleSave();
  }
  function onStageClick(e) {
    if (suppressClick || gestureLocked || crop.active) return;
    const node = itemFromTarget(e.target);
    if (node) select(node);
    else if (e.target === stage) select(null);
  }
  function onStageContextMenu(e) {
    if (e.evt && e.evt.preventDefault) e.evt.preventDefault();
    closeContextMenu();
    if (!isDesktopUi() || crop.active) return;
    const node = itemFromTarget(e.target);
    if (!node) return;
    openContextMenu(node, e.evt.clientX, e.evt.clientY);
  }
  function onKeyDown(e) {
    if (exportDialogOpen) {
      if (e.key === 'Escape') { e.preventDefault(); closeExportDialog(); }
      return;
    }
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if ((e.ctrlKey || e.metaKey) && !crop.active && !picker.open) {
      const key = (e.key || '').toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redoCanvas();
        else undoCanvas();
        return;
      }
      if (key === 'y') {
        e.preventDefault();
        redoCanvas();
        return;
      }
    }
    if (moreMenuOpen) {
      if (e.key === 'Escape') { e.preventDefault(); closeMoreMenu(); }
      return;
    }
    if (canvasMenuOpen) {
      if (e.key === 'Escape') { e.preventDefault(); closeCanvasMenu(); }
      return;
    }
    if (ctxMenuOpen) {
      if (e.key === 'Escape') { e.preventDefault(); closeContextMenu(); }
      return;
    }
    if (crop.active) {
      if (e.key === 'Escape') { e.preventDefault(); cancelCrop(); }
      else if (e.key === 'Enter') { e.preventDefault(); applyCrop(); }
      return;
    }
    if (e.key === 'Escape') {
      if (picker.open) { closePicker(); return; }
      if (selected) select(null);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (picker.open || !selected) return;
      e.preventDefault();
      deleteSelected();
    }
  }

  /* ---------- 事件绑定 ---------- */
  function bindEvents() {
    btnAdd.addEventListener('click', openPicker);
    btnFit.addEventListener('click', fitView);
    btnCanvasMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      if (canvasMenuOpen) closeCanvasMenu();
      else openCanvasMenu();
    });
    canvasNewBtn.addEventListener('click', (e) => {
      e.preventDefault();
      createCanvas();
    });
    canvasMenuList.addEventListener('click', onCanvasMenuListClick);
    btnMoreMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      if (moreMenuOpen) closeMoreMenu();
      else openMoreMenu();
    });
    moreExport.addEventListener('click', (e) => {
      e.preventDefault();
      openExportDialog();
    });
    moreImport.addEventListener('click', (e) => {
      e.preventDefault();
      closeMoreMenu();
      importCanvasFile.click();
    });
    importCanvasFile.addEventListener('change', async () => {
      const file = importCanvasFile.files && importCanvasFile.files[0];
      importCanvasFile.value = '';
      if (!file || canvasImportBusy) return;
      canvasImportBusy = true;
      toast('正在导入画布…');
      try {
        const result = await importCanvasFileToCanvas(file);
        toast(result.missing
          ? `已导入画布「${result.name}」，${result.missing} 张图片缺失`
          : `已导入画布「${result.name}」`);
      } catch (e) {
        console.error(e);
        toast(`导入失败：${e && e.message ? e.message : e}`);
      } finally {
        canvasImportBusy = false;
      }
    });
    exportOk.addEventListener('click', confirmExport);
    exportCancel.addEventListener('click', closeExportDialog);
    exportClose.addEventListener('click', closeExportDialog);
    exportBackdrop.addEventListener('click', (e) => {
      if (e.target === exportBackdrop) closeExportDialog();
    });
    document.querySelectorAll('input[name="export-mode"]').forEach((r) => {
      r.addEventListener('change', updateExportHint);
    });
    btnTop.addEventListener('click', bringSelectedToTop);
    btnUp.addEventListener('click', () => moveSelected(1));
    btnDown.addEventListener('click', () => moveSelected(-1));
    btnCopy.addEventListener('click', duplicateSelected);
    btnCrop.addEventListener('click', startCrop);
    btnDel.addEventListener('click', deleteSelected);
    cropCancel.addEventListener('click', cancelCrop);
    cropApply.addEventListener('click', applyCrop);
    if (ctxMenu) {
      ctxMenu.addEventListener('click', (e) => {
        const btn = e.target.closest ? e.target.closest('[data-ctx]') : null;
        if (!btn) return;
        const action = btn.getAttribute('data-ctx');
        closeContextMenu();
        if (!selected) return;
        if (action === 'top') bringSelectedToTop();
        else if (action === 'up') moveSelected(1);
        else if (action === 'down') moveSelected(-1);
        else if (action === 'copy') duplicateSelected();
        else if (action === 'crop') startCrop();
        else if (action === 'delete') deleteSelected();
      });
    }

    document.getElementById('picker-close').addEventListener('click', closePicker);
    document.getElementById('picker-cancel').addEventListener('click', closePicker);
    pickerOk.addEventListener('click', confirmPick);
    tabLibrary.addEventListener('click', () => setPickerTab('library'));
    tabLocal.addEventListener('click', () => setPickerTab('local'));
    localPick.addEventListener('click', () => localFile.click());
    localFile.addEventListener('change', () => {
      addLocalFiles(Array.from(localFile.files || []));
      localFile.value = '';
    });
    localPrev.addEventListener('click', () => {
      if (picker.localIndex <= 0) return;
      picker.localIndex--;
      renderLocalPreview();
    });
    localNext.addEventListener('click', () => {
      if (picker.localIndex >= picker.localFiles.length - 1) return;
      picker.localIndex++;
      renderLocalPreview();
    });
    localRemove.addEventListener('click', () => {
      const cur = picker.localFiles[picker.localIndex];
      if (!cur) return;
      URL.revokeObjectURL(cur.url);
      picker.localFiles.splice(picker.localIndex, 1);
      if (picker.localIndex >= picker.localFiles.length) picker.localIndex = Math.max(0, picker.localFiles.length - 1);
      renderLocalPreview();
    });
    document.querySelectorAll('input[name="local-mode"]').forEach((r) => {
      r.addEventListener('change', () => {
        if (!r.checked) return;
        picker.localMode = r.value === 'library' ? 'library' : 'local';
        updatePickerOk();
      });
    });
    pickerBackdrop.addEventListener('click', (e) => {
      if (e.target === pickerBackdrop) closePicker();
    });

    container.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerUp, true);
    container.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', () => {
      closeContextMenu();
      closeMoreMenu();
      if (canvasMenuOpen) positionCanvasMenu();
      updateViewportCulling();
    });
    window.addEventListener('storage', (e) => {
      if (typeof TUKU_CANVAS_PENDING_KEY !== 'undefined' && e.key === TUKU_CANVAS_PENDING_KEY) {
        consumePendingCanvasAdds();
      }
    });
    window.addEventListener('focus', () => consumePendingCanvasAdds());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) consumePendingCanvasAdds();
    });
    document.addEventListener('pointerdown', (e) => {
      if (ctxMenuOpen && ctxMenu && !ctxMenu.contains(e.target)) closeContextMenu();
      if (canvasMenuOpen && canvasMenu && !canvasMenu.contains(e.target) &&
          btnCanvasMenu && !btnCanvasMenu.contains(e.target)) closeCanvasMenu();
      if (moreMenuOpen && moreMenu && !moreMenu.contains(e.target) &&
          btnMoreMenu && !btnMoreMenu.contains(e.target)) closeMoreMenu();
    }, true);
    window.addEventListener('pagehide', flushSave);
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
    stage.on('click tap', onStageClick);
    stage.on('contextmenu', onStageContextMenu);

    if (window.ResizeObserver) {
      new ResizeObserver(() => resizeStage()).observe(container);
    }
  }

  function resetView() {
    stage.scale({ x: 1, y: 1 });
    stage.position({ x: 0, y: 0 });
    layer.batchDraw();
  }
  async function applyLayoutData(data) {
    if (data && Array.isArray(data.nodes) && data.nodes.length) {
      const restored = await restoreNodes(data.nodes);
      if (restored === null) toast('无法读取图库数据，画布暂时没有恢复');
      else if (restored.libraryFailed && restored.missing) toast('图库暂时无法读取，部分图片没有恢复');
      else if (restored.libraryFailed) toast('图库暂时无法读取');
      else if (restored.missing) toast(`有 ${restored.missing} 张图片在图库中找不到，已跳过`);
      if (finiteView(data.view)) applyView(data.view);
      else if (restored && restored.count) fitView();
      else resetView();
    } else if (data && finiteView(data.view)) {
      applyView(data.view);
    } else {
      resetView();
    }
    updateViewportCulling();
    layer.batchDraw();
    refreshEmpty();
    resetHistory();
  }

  /* ---------- 多画布列表 ---------- */
  const ICON_EDIT = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>';
  const ICON_DELETE = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/></svg>';
  const ICON_IMAGE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.4"/><path d="M21 15l-5-5L5 21"/></svg>';

  function clearStageForCanvas() {
    if (crop.active) cancelCrop();
    closeContextMenu();
    select(null);
    draggingNode = null;
    for (const n of getNodes()) n.destroy();
    refreshEmpty();
    layer.batchDraw();
  }
  async function switchCanvas(id) {
    if (!canvasStore) return;
    if (id === canvasStore.activeId) { closeCanvasMenu(); return; }
    const target = canvasStore.canvases.find((c) => c.id === id);
    if (!target) return;
    if (crop.active) cancelCrop();
    closeContextMenu();
    if (picker.open) closePicker();
    if (canvasEditingId) commitCanvasRename();
    flushSave();
    const oldItem = currentCanvasItem();
    if (oldItem) {
      oldItem.thumb = captureCanvasThumbnail();
      oldItem.updatedAt = Date.now();
    }
    canvasStore.activeId = id;
    saveCanvasStore();
    updateCanvasButton();
    closeCanvasMenu();
    clearStageForCanvas();
    await applyLayoutData(readLayout());
    refreshEmpty();
  }
  async function createCanvas() {
    if (!canvasStore) return;
    if (crop.active) cancelCrop();
    closeContextMenu();
    if (picker.open) closePicker();
    if (canvasEditingId) commitCanvasRename();
    flushSave();
    const oldItem = currentCanvasItem();
    if (oldItem) {
      oldItem.thumb = captureCanvasThumbnail();
      oldItem.updatedAt = Date.now();
    }
    const now = Date.now();
    const id = newCanvasId();
    const item = { id, name: nextCanvasName(), createdAt: now, updatedAt: now, thumb: null };
    canvasStore.canvases.push(item);
    canvasStore.activeId = id;
    saveCanvasStore();
    updateCanvasButton();
    closeCanvasMenu();
    clearStageForCanvas();
    await applyLayoutData(null);
    refreshEmpty();
  }
  function cleanupDeletedCanvasFiles(layout, deletedId) {
    const refs = new Set();
    if (layout && Array.isArray(layout.nodes)) {
      for (const n of layout.nodes) if (n && isLocalRef(n.filename)) refs.add(n.filename);
    }
    if (!refs.size) return;
    const usedElsewhere = new Set();
    for (const c of (canvasStore ? canvasStore.canvases : [])) {
      if (c.id === deletedId) continue;
      const lay = readLayoutFor(c.id);
      if (!lay || !Array.isArray(lay.nodes)) continue;
      for (const n of lay.nodes) {
        if (n && n.filename && refs.has(n.filename)) usedElsewhere.add(n.filename);
      }
    }
    for (const ref of refs) if (!usedElsewhere.has(ref)) canvasFileDel(ref);
  }
  async function deleteCanvas(id) {
    if (!canvasStore) return;
    const idx = canvasStore.canvases.findIndex((c) => c.id === id);
    if (idx < 0) return;
    if (canvasStore.canvases.length <= 1) { toast('至少保留一个画布'); return; }
    const item = canvasStore.canvases[idx];
    const ok = window.confirm(`确定删除画布「${item.name}」吗？\n画布里的临时图片也会一起删除，图库原图不受影响。`);
    if (!ok) return;
    const wasActive = id === canvasStore.activeId;
    if (canvasEditingId === id) canvasEditingId = null;
    if (crop.active && wasActive) cancelCrop();
    const deletedLayout = readLayoutFor(id);
    try { localStorage.removeItem(canvasLayoutKey(id)); } catch (e) { /* ignore */ }
    canvasStore.canvases.splice(idx, 1);
    if (wasActive) {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      canvasStore.activeId = canvasStore.canvases[Math.min(idx, canvasStore.canvases.length - 1)].id;
    }
    saveCanvasStore();
    updateCanvasButton();
    cleanupDeletedCanvasFiles(deletedLayout, id);
    if (wasActive) {
      closeContextMenu();
      closeCanvasMenu();
      clearStageForCanvas();
      await applyLayoutData(readLayout());
      refreshEmpty();
    } else {
      renderCanvasMenuList();
      positionCanvasMenu();
    }
  }
  function renderCanvasMenuList() {
    if (!canvasMenuList || !canvasStore) return;
    const rows = canvasStore.canvases.map((item) => {
      const active = item.id === canvasStore.activeId;
      const editing = item.id === canvasEditingId;
      const thumb = item.thumb && item.thumb.startsWith('data:')
        ? `<img src="${escapeHtml(item.thumb)}" alt="" draggable="false">`
        : ICON_IMAGE;
      const namePart = editing
        ? `<input class="canvas-name-input" maxlength="40" value="${escapeHtml(item.name)}">`
        : `<span class="canvas-name">${escapeHtml(item.name)}</span>`;
      const actions = editing ? '' : `<span class="canvas-item-actions">
          <button type="button" class="canvas-icon-btn" data-act="rename" title="重命名" aria-label="重命名">${ICON_EDIT}</button>
          <button type="button" class="canvas-icon-btn danger" data-act="delete" title="删除" aria-label="删除">${ICON_DELETE}</button>
        </span>`;
      return `<div class="canvas-item${active ? ' active' : ''}" data-id="${escapeHtml(item.id)}">
        <span class="canvas-thumb">${thumb}</span>${namePart}${actions}
      </div>`;
    });
    canvasMenuList.innerHTML = rows.join('');
    if (canvasEditingId) {
      const input = canvasMenuList.querySelector('.canvas-name-input');
      if (input) {
        input.focus();
        input.select();
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); commitCanvasRename(); }
          else if (e.key === 'Escape') { e.preventDefault(); canvasEditingId = null; renderCanvasMenuList(); }
        });
        input.addEventListener('blur', () => {
          if (canvasEditingId) commitCanvasRename();
        });
      }
    }
  }
  function startCanvasRename(id) {
    canvasEditingId = id;
    renderCanvasMenuList();
  }
  function commitCanvasRename() {
    if (!canvasEditingId) return;
    const id = canvasEditingId;
    const item = canvasStore ? canvasStore.canvases.find((c) => c.id === id) : null;
    const input = canvasMenuList ? canvasMenuList.querySelector('.canvas-name-input') : null;
    canvasEditingId = null;
    if (item && input) {
      const name = input.value.trim().slice(0, 40);
      if (name && name !== item.name) {
        item.name = name;
        item.updatedAt = Date.now();
        saveCanvasStore();
        updateCanvasButton();
      }
    }
    renderCanvasMenuList();
  }
  function positionCanvasMenu() {
    if (!canvasMenu || !btnCanvasMenu) return;
    const r = btnCanvasMenu.getBoundingClientRect();
    const w = canvasMenu.offsetWidth;
    const h = canvasMenu.offsetHeight;
    const margin = 8;
    let left = r.left;
    if (left + w > window.innerWidth - margin) left = window.innerWidth - w - margin;
    left = Math.max(margin, left);
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - margin) top = Math.max(margin, window.innerHeight - h - margin);
    canvasMenu.style.left = `${Math.round(left)}px`;
    canvasMenu.style.top = `${Math.round(top)}px`;
  }
  function openCanvasMenu() {
    if (!canvasStore) return;
    closeContextMenu();
    closeMoreMenu();
    if (picker.open) closePicker();
    if (canvasMenuOpen) { positionCanvasMenu(); return; }
    refreshActiveCanvasThumb();
    canvasMenuOpen = true;
    canvasEditingId = null;
    renderCanvasMenuList();
    canvasMenu.classList.remove('hidden');
    if (btnCanvasMenu) btnCanvasMenu.setAttribute('aria-expanded', 'true');
    positionCanvasMenu();
  }
  function closeCanvasMenu() {
    if (!canvasMenuOpen) return;
    if (canvasEditingId) commitCanvasRename();
    canvasMenuOpen = false;
    canvasEditingId = null;
    if (canvasMenu) canvasMenu.classList.add('hidden');
    if (btnCanvasMenu) btnCanvasMenu.setAttribute('aria-expanded', 'false');
  }
  function onCanvasMenuListClick(e) {
    if (!canvasStore) return;
    const input = e.target.closest ? e.target.closest('.canvas-name-input') : null;
    if (input) return;
    const act = e.target.closest ? e.target.closest('[data-act]') : null;
    const row = e.target.closest ? e.target.closest('.canvas-item') : null;
    if (!row) return;
    const id = row.getAttribute('data-id');
    if (!id) return;
    if (act) {
      e.preventDefault();
      e.stopPropagation();
      const action = act.getAttribute('data-act');
      if (action === 'rename') startCanvasRename(id);
      else if (action === 'delete') deleteCanvas(id);
      return;
    }
    if (canvasEditingId) return;
    switchCanvas(id);
  }

  /* ---------- “…”菜单与导出 ---------- */
  function positionMoreMenu() {
    if (!moreMenu || !btnMoreMenu) return;
    const r = btnMoreMenu.getBoundingClientRect();
    const w = moreMenu.offsetWidth;
    const h = moreMenu.offsetHeight;
    const margin = 8;
    let left = r.right - w;
    left = Math.max(margin, Math.min(left, window.innerWidth - w - margin));
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - margin) top = Math.max(margin, window.innerHeight - h - margin);
    moreMenu.style.left = `${Math.round(left)}px`;
    moreMenu.style.top = `${Math.round(top)}px`;
  }
  function openMoreMenu() {
    if (moreMenuOpen) { positionMoreMenu(); return; }
    closeCanvasMenu();
    closeContextMenu();
    if (picker.open) closePicker();
    moreMenuOpen = true;
    if (moreMenu) moreMenu.classList.remove('hidden');
    if (btnMoreMenu) btnMoreMenu.setAttribute('aria-expanded', 'true');
    positionMoreMenu();
  }
  function closeMoreMenu() {
    if (!moreMenuOpen) return;
    moreMenuOpen = false;
    if (moreMenu) moreMenu.classList.add('hidden');
    if (btnMoreMenu) btnMoreMenu.setAttribute('aria-expanded', 'false');
  }
  async function ensureFflate() {
    if (window.fflate) return window.fflate;
    await loadScript('vendor/fflate.js');
    if (!window.fflate) throw new Error('ZIP 组件加载失败');
    return window.fflate;
  }
  function requestMainLibraryMeta(query) {
    return new Promise((resolve) => {
      if (!('BroadcastChannel' in window)) { resolve(null); return; }
      let ch;
      try { ch = new BroadcastChannel('tuku-canvas-bridge'); }
      catch (e) { resolve(null); return; }
      const id = `meta-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      let done = false;
      let acked = false;
      let initialTimer = null;
      let resultTimer = null;
      const finish = (val) => {
        if (done) return;
        done = true;
        if (initialTimer) clearTimeout(initialTimer);
        if (resultTimer) clearTimeout(resultTimer);
        try { ch.close(); } catch (e) { /* ignore */ }
        resolve(val);
      };
      initialTimer = setTimeout(() => { if (!acked) finish(null); }, 700);
      ch.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg || msg.id !== id) return;
        if (msg.type === 'tuku-library-meta-ack') {
          if (acked) return;
          acked = true;
          if (initialTimer) clearTimeout(initialTimer);
          resultTimer = setTimeout(() => finish(null), 15000);
        } else if (msg.type === 'tuku-library-meta-result') {
          if (msg.error) { finish(null); return; }
          finish({
            libraryId: msg.libraryId || '',
            rows: Array.isArray(msg.rows) ? msg.rows : [],
            allIds: Array.isArray(msg.allIds) ? msg.allIds : [],
          });
        }
      };
      try {
        ch.postMessage({ type: 'tuku-library-meta', id, ...query });
      } catch (e) {
        finish(null);
      }
    });
  }
  async function getLibraryMeta(query) {
    const viaMain = await requestMainLibraryMeta(query);
    if (viaMain) return viaMain;
    await ensureDataLayer();
    return collectLibraryMeta(query);
  }
  function dataUrlToBytes(url) {
    try {
      const i = String(url).indexOf(',');
      if (i < 0) return null;
      const bin = atob(String(url).slice(i + 1));
      const out = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
      return out;
    } catch (e) { return null; }
  }
  function safeFilePart(value) {
    let s = String(value == null ? '画布' : value)
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim();
    if (!s) s = '画布';
    return s.slice(0, 40);
  }
  function exportTimestamp(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  }
  function blobExt(blob, ref) {
    const type = blob && blob.type ? String(blob.type).toLowerCase() : '';
    if (type.includes('jpeg')) return 'jpg';
    if (type.includes('png')) return 'png';
    if (type.includes('webp')) return 'webp';
    if (type.includes('gif')) return 'gif';
    if (type.includes('bmp')) return 'bmp';
    const m = String(ref || '').match(/\.([a-zA-Z0-9]+)$/);
    return m ? m[1].toLowerCase() : 'img';
  }
  function downloadBlobFile(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function selectedExportMode() {
    const checked = document.querySelector('input[name="export-mode"]:checked');
    return checked && checked.value === 'temp' ? 'temp' : 'all';
  }
  function updateExportHint() {
    if (!exportHint) return;
    const item = currentCanvasItem();
    const name = item ? item.name : '画布';
    const mode = selectedExportMode();
    exportHint.textContent = mode === 'all'
      ? `当前画布：${name}\n完整包：图库原图、临时图片，以及图库图片的标签、描述、收藏都会打包，换设备或发给别人也能恢复。`
      : `当前画布：${name}\n轻量包：只打包临时图片，图库图片记录编号并按文件名引用，需要对方图库里有同一批图片。`;
  }
  function openExportDialog() {
    if (!canvasStore) return;
    if (crop.active) cancelCrop();
    closeMoreMenu();
    closeCanvasMenu();
    closeContextMenu();
    if (picker.open) closePicker();
    const radios = document.querySelectorAll('input[name="export-mode"]');
    radios.forEach((r) => { r.checked = r.value === 'all'; });
    exportDialogOpen = true;
    exportBusy = false;
    if (exportOk) {
      exportOk.disabled = false;
      exportOk.textContent = '导出 .tkz';
    }
    updateExportHint();
    if (exportBackdrop) exportBackdrop.classList.remove('hidden');
  }
  function closeExportDialog() {
    if (!exportDialogOpen) return;
    exportDialogOpen = false;
    if (exportBackdrop) exportBackdrop.classList.add('hidden');
  }
  async function exportCurrentCanvas(imageMode) {
    const fflate = await ensureFflate();
    const layout = serialize();
    const item = currentCanvasItem();
    const refs = [];
    const seen = new Set();
    for (const n of layout.nodes) {
      const ref = n && n.filename;
      if (!ref || seen.has(ref)) continue;
      seen.add(ref);
      refs.push({ ref, source: isLocalRef(ref) ? 'temp' : 'library' });
    }
    const libRefs = refs.filter((r) => r.source === 'library').map((r) => r.ref);
    const tempRefs = refs.filter((r) => r.source === 'temp').map((r) => r.ref);
    let libMeta = { libraryId: '', rows: [], allIds: [] };
    if (libRefs.length) {
      try { libMeta = await getLibraryMeta({ filenames: libRefs }); }
      catch (e) { /* 读不到图库元数据时仍导出图片和文件名 */ }
    }
    const metaByFilename = new Map();
    for (const row of (Array.isArray(libMeta.rows) ? libMeta.rows : [])) {
      if (row && row.filename) metaByFilename.set(row.filename, row);
    }
    const blobMap = new Map();
    if (libRefs.length) {
      let db = null;
      try {
        db = await openLibraryDb();
        if (hasStore(db, 'images')) {
          const blobs = await Promise.all(libRefs.map((ref) => getFromDb(db, 'images', ref)));
          libRefs.forEach((ref, i) => { if (blobs[i]) blobMap.set(ref, blobs[i]); });
        }
      } catch (e) { /* 图片读取失败时按缺失处理 */ }
      finally { if (db) db.close(); }
    }
    if (tempRefs.length) {
      try {
        const blobs = await canvasFileGetMany(tempRefs);
        tempRefs.forEach((ref, i) => { if (blobs[i]) blobMap.set(ref, blobs[i]); });
      } catch (e) { /* 图片读取失败时按缺失处理 */ }
    }
    const files = {};
    const libraryImages = [];
    const tempImages = [];
    let missing = 0;
    let seq = 0;
    for (const ref of libRefs) {
      const row = metaByFilename.get(ref);
      const entry = { ref };
      if (row) {
        entry.id = row.id;
        if (imageMode === 'all') {
          entry.meta = {
            description: row.description == null ? '' : String(row.description),
            favorite: !!row.favorite,
            tags: Array.isArray(row.tags) ? row.tags.slice() : [],
            width: Number(row.width) || 0,
            height: Number(row.height) || 0,
          };
        }
      }
      if (imageMode === 'all') {
        const blob = blobMap.get(ref);
        if (blob) {
          seq++;
          const ext = blobExt(blob, ref);
          const path = `pic/${String(seq).padStart(3, '0')}.${ext}`;
          files[path] = new Uint8Array(await blob.arrayBuffer());
          entry.path = path;
        } else {
          missing++;
        }
      }
      libraryImages.push(entry);
    }
    for (const ref of tempRefs) {
      const entry = { ref };
      const blob = blobMap.get(ref);
      if (blob) {
        seq++;
        const ext = blobExt(blob, ref);
        const path = `pic/${String(seq).padStart(3, '0')}.${ext}`;
        files[path] = new Uint8Array(await blob.arrayBuffer());
        entry.path = path;
      } else {
        missing++;
      }
      tempImages.push(entry);
    }
    const thumb = captureCanvasThumbnail();
    if (thumb && thumb.startsWith('data:image/png;base64,')) {
      const bytes = dataUrlToBytes(thumb);
      if (bytes) files['thumb.png'] = bytes;
    }
    const manifest = { format: 'tuku', kind: 'canvas', version: 1 };
    const canvasData = {
      name: item ? item.name : '画布',
      createdAt: item ? item.createdAt : Date.now(),
      exportedAt: new Date().toISOString(),
      imageMode,
      images: { library: libraryImages, temp: tempImages },
      view: layout.view,
      nodes: layout.nodes,
    };
    if (libMeta.libraryId) canvasData.sourceLibraryId = libMeta.libraryId;
    if (missing) canvasData.missingImages = missing;
    files['tuku.json'] = fflate.strToU8(JSON.stringify(manifest, null, 2) + '\n');
    files['canvas.json'] = fflate.strToU8(JSON.stringify(canvasData, null, 2) + '\n');
    const zip = fflate.zipSync(files, { level: 0 });
    const name = safeFilePart(item ? item.name : '画布');
    const filename = `涂库画布_${name}_${exportTimestamp(new Date())}.tkz`;
    downloadBlobFile(new Blob([zip], { type: 'application/zip' }), filename);
    return { filename, missing, imageCount: seq };
  }
  async function confirmExport() {
    if (exportBusy) return;
    exportBusy = true;
    if (exportOk) {
      exportOk.disabled = true;
      exportOk.textContent = '导出中…';
    }
    try {
      const result = await exportCurrentCanvas(selectedExportMode());
      closeExportDialog();
      toast(result.missing ? `已导出，${result.missing} 张图片未能打包` : '已导出 .tkz');
    } catch (e) {
      console.error(e);
      toast(`导出失败：${e && e.message ? e.message : e}`);
    } finally {
      exportBusy = false;
      if (exportOk) {
        exportOk.disabled = false;
        exportOk.textContent = '导出 .tkz';
      }
    }
  }

  /* ---------- 导入 .tkz 画布包 ---------- */
  function safeZipPath(path) {
    let out = String(path || '')
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .replace(/^\/+/, '');
    if (!out || out.split('/').includes('..')) return null;
    return out;
  }
  function imageTypeFromPath(path) {
    const ext = String(path || '').toLowerCase().split('.').pop();
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'png') return 'image/png';
    if (ext === 'webp') return 'image/webp';
    if (ext === 'gif') return 'image/gif';
    if (ext === 'bmp') return 'image/bmp';
    return 'application/octet-stream';
  }
  async function getLibraryImageKeySet() {
    let db = null;
    try {
      db = await openLibraryDb();
      if (!hasStore(db, 'images')) return new Set();
      const keys = await getAllKeys(db, 'images');
      return new Set(keys.map(String));
    } catch (e) {
      return new Set();
    } finally {
      if (db) db.close();
    }
  }
  function uniqueCanvasName(base) {
    const names = new Set((canvasStore ? canvasStore.canvases : []).map((c) => c.name));
    if (!names.has(base)) return base;
    let i = 2;
    while (names.has(`${base} (${i})`)) i++;
    return `${base} (${i})`;
  }
  async function importBlobsToLibrary(entries) {
    const items = entries.map((e) => ({
      file: new File([e.blob], e.name, { type: e.blob.type || 'image/png' }),
      preferredName: e.preferredName || '',
      meta: e.meta || null,
    }));
    const bridge = await requestMainImport(items);
    if (bridge.handled) {
      if (bridge.error) throw new Error(bridge.error);
      return bridge.results;
    }
    return await directImportToLibrary(items);
  }
  async function importCanvasFileToCanvas(file) {
    const fflate = await ensureFflate();
    let bytes;
    try { bytes = new Uint8Array(await file.arrayBuffer()); }
    catch (e) { throw new Error('无法读取文件'); }
    let files;
    try { files = fflate.unzipSync(bytes); }
    catch (e) { throw new Error('无法打开 .tkz 文件'); }
    const keys = Object.keys(files);
    const manifestKey = keys.includes('tuku.json')
      ? 'tuku.json'
      : keys.find((k) => k.endsWith('/tuku.json'));
    if (!manifestKey) throw new Error('不是涂库画布包（缺少 tuku.json）');
    const prefix = manifestKey === 'tuku.json' ? '' : manifestKey.slice(0, manifestKey.length - 'tuku.json'.length);
    let manifest;
    try { manifest = JSON.parse(fflate.strFromU8(files[manifestKey])); }
    catch (e) { throw new Error('tuku.json 格式无效'); }
    if (!manifest || manifest.format !== 'tuku') throw new Error('不是涂库文件');
    if (manifest.kind !== 'canvas') {
      throw new Error(manifest.kind === 'library' ? '这是图库备份包，不是画布包' : '暂不支持这种涂库包');
    }
    const formatVersion = Number(manifest.version);
    if (!Number.isFinite(formatVersion) || formatVersion < 1) throw new Error('tuku.json 版本无效');
    if (formatVersion > 1) throw new Error('这个画布包来自更新版本的涂库');
    const canvasKey = prefix + 'canvas.json';
    if (!files[canvasKey]) throw new Error('画布包缺少 canvas.json');
    let data;
    try { data = JSON.parse(fflate.strFromU8(files[canvasKey])); }
    catch (e) { throw new Error('canvas.json 格式无效'); }
    if (!data || typeof data !== 'object') throw new Error('canvas.json 格式无效');

    const entryByRef = new Map();
    const addEntry = (entry, source) => {
      if (!entry || typeof entry.ref !== 'string' || !entry.ref) return;
      if (entryByRef.has(entry.ref)) return;
      entryByRef.set(entry.ref, { ...entry, source });
    };
    const pkgImages = data.images;
    if (pkgImages && typeof pkgImages === 'object' && !Array.isArray(pkgImages)) {
      for (const entry of (Array.isArray(pkgImages.library) ? pkgImages.library : [])) addEntry(entry, 'library');
      for (const entry of (Array.isArray(pkgImages.temp) ? pkgImages.temp : [])) addEntry(entry, 'temp');
    } else if (Array.isArray(pkgImages)) {
      for (const entry of pkgImages) {
        if (!entry || typeof entry.ref !== 'string') continue;
        const source = isLocalRef(entry.ref) ? 'temp' : (entry.source === 'temp' ? 'temp' : 'library');
        addEntry(entry, source);
      }
    }
    const rawNodes = Array.isArray(data.nodes)
      ? data.nodes.filter((n) => n && typeof n.filename === 'string')
      : [];
    const refs = [];
    const seen = new Set();
    for (const n of rawNodes) {
      if (seen.has(n.filename)) continue;
      seen.add(n.filename);
      refs.push(n.filename);
    }
    const blobFor = (entry) => {
      if (!entry || typeof entry.path !== 'string') return null;
      const path = safeZipPath(entry.path);
      if (!path) return null;
      const imageBytes = files[prefix + path];
      if (!imageBytes) return null;
      return new Blob([imageBytes], { type: imageTypeFromPath(path) });
    };

    const needsLibrary = refs.some((ref) => !isLocalRef(ref));
    let localMeta = { libraryId: '', rows: [], allIds: [] };
    let localQueryOk = false;
    if (needsLibrary) {
      try {
        localMeta = await getLibraryMeta({ allIds: true });
        localQueryOk = true;
      } catch (e) { /* 元数据读不到时退回文件名匹配 */ }
    }
    const localById = new Map();
    const localNames = new Set();
    for (const row of (Array.isArray(localMeta.allIds) ? localMeta.allIds : [])) {
      if (!row || !row.filename) continue;
      localById.set(Number(row.id), String(row.filename));
      localNames.add(String(row.filename));
    }
    if (needsLibrary && !localQueryOk) {
      try {
        const keys = await getLibraryImageKeySet();
        for (const k of keys) localNames.add(k);
      } catch (e) { /* ignore */ }
    }
    const sameLibrary = !!(data.sourceLibraryId && localMeta.libraryId &&
      String(data.sourceLibraryId) === String(localMeta.libraryId));
    const refMap = new Map();
    const libraryImports = [];
    let missing = 0;
    for (const ref of refs) {
      const entry = entryByRef.get(ref);
      if (isLocalRef(ref)) {
        const blob = entry ? blobFor(entry) : null;
        if (!blob) { missing++; continue; }
        try {
          const newRef = makeLocalKey();
          await canvasFilePut(newRef, blob);
          refMap.set(ref, newRef);
        } catch (e) { missing++; }
        continue;
      }
      let target = '';
      if (entry) {
        if (sameLibrary && entry.id != null && Number.isFinite(Number(entry.id))) {
          const byId = localById.get(Number(entry.id));
          if (byId) target = byId;
        }
        if (!target && localNames.has(entry.ref)) target = entry.ref;
      } else if (localNames.has(ref)) {
        target = ref;
      }
      if (target) {
        refMap.set(ref, target);
        continue;
      }
      const blob = entry ? blobFor(entry) : null;
      if (!blob) { missing++; continue; }
      libraryImports.push({
        ref,
        blob,
        meta: entry && entry.meta && typeof entry.meta === 'object' ? entry.meta : null,
      });
    }
    if (libraryImports.length) {
      let results = [];
      try {
        results = await importBlobsToLibrary(libraryImports.map((it) => ({
          name: (it.ref.split('/').pop() || it.ref),
          preferredName: it.ref,
          meta: it.meta,
          blob: it.blob,
        })));
      } catch (e) {
        results = [];
      }
      for (let i = 0; i < libraryImports.length; i++) {
        const r = results[i];
        if (r && r.ok && r.filename) {
          refMap.set(libraryImports[i].ref, r.filename);
        } else {
          try {
            const newRef = makeLocalKey();
            await canvasFilePut(newRef, libraryImports[i].blob);
            refMap.set(libraryImports[i].ref, newRef);
          } catch (e) { missing++; }
        }
      }
    }
    const newNodes = [];
    for (const n of rawNodes) {
      const newRef = refMap.get(n.filename);
      if (!newRef) continue;
      newNodes.push({ ...n, filename: newRef });
    }
    const baseName = String(data.name == null ? '' : data.name).trim().slice(0, 40) || '导入的画布';
    const name = uniqueCanvasName(baseName);
    const layout = { v: 1, nodes: newNodes };
    if (finiteView(data.view)) layout.view = { x: data.view.x, y: data.view.y, scale: data.view.scale };
    if (crop.active) cancelCrop();
    closeMoreMenu();
    closeCanvasMenu();
    closeContextMenu();
    if (picker.open) closePicker();
    flushSave();
    const oldItem = currentCanvasItem();
    if (oldItem) {
      oldItem.thumb = captureCanvasThumbnail();
      oldItem.updatedAt = Date.now();
    }
    const now = Date.now();
    const id = newCanvasId();
    const createdAt = Number.isFinite(Number(data.createdAt)) ? Number(data.createdAt) : now;
    const item = { id, name, createdAt, updatedAt: now, thumb: null };
    canvasStore.canvases.push(item);
    canvasStore.activeId = id;
    try { localStorage.setItem(canvasLayoutKey(id), JSON.stringify(layout)); } catch (e) { /* ignore */ }
    saveCanvasStore();
    updateCanvasButton();
    clearStageForCanvas();
    await applyLayoutData(readLayout());
    refreshEmpty();
    return { name, missing };
  }

  async function cleanupUnusedCanvasFiles() {
    if (!canvasStore) return;
    const used = new Set();
    for (const c of canvasStore.canvases) {
      const layout = readLayoutFor(c.id);
      if (!layout || !Array.isArray(layout.nodes)) continue;
      for (const n of layout.nodes) {
        if (n && isLocalRef(n.filename)) used.add(n.filename);
      }
    }
    let db = null;
    try {
      db = await openCanvasDb();
      await new Promise((resolve, reject) => {
        try {
          const tx = db.transaction('files', 'readwrite');
          const store = tx.objectStore('files');
          const req = store.getAllKeys();
          req.onsuccess = () => {
            for (const key of req.result || []) {
              if (!used.has(String(key))) store.delete(key);
            }
          };
          req.onerror = () => reject(req.error || new Error('读取临时图片失败'));
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('清理临时图片失败'));
          tx.onabort = () => reject(tx.error || new Error('清理临时图片失败'));
        } catch (e) { reject(e); }
      });
    } catch (e) { /* 清理失败不影响画布打开 */ }
    finally { if (db) db.close(); }
  }

  /* ---------- 启动 ---------- */
  async function boot() {
    try { if (!window.name) window.name = TUKU_CANVAS_TAB_NAME; } catch (e) { /* ignore */ }
    await loadTheme();
    initCanvasStore();
    await cleanupUnusedCanvasFiles();
    createStage();
    bindEvents();
    resizeStage();
    setupBackground();
    updateTransformerColors();
    updateCanvasButton();
    refreshEmpty();
    refreshSelbar();

    await applyLayoutData(readLayout());
    booted = true;
    refreshEmpty();
    layer.batchDraw();
    consumePendingCanvasAdds();
  }

  boot();
})();
