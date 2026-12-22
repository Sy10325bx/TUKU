/* 涂库网页版 · 语义搜索（标签 + 描述）：模型缓存、下载与 Worker 管理 */
'use strict';

const SEMANTIC_MODEL_CACHE = 'tuku-semantic-model-v1';
const SEMANTIC_RUNTIME_CACHE = 'tuku-semantic-runtime-v1';
const SEMANTIC_MODEL_BASE = 'models/bge-small-zh-v1.5/';
const SEMANTIC_QUERY_PREFIX = '为这个句子生成表示以用于检索相关文章：';
const SEMANTIC_MODEL_FILES = [
  ['config.json', 716],
  ['tokenizer.json', 439125],
  ['tokenizer_config.json', 367],
  ['special_tokens_map.json', 125],
  ['vocab.txt', 109540],
  ['onnx/model_quantized.onnx', 24010842],
];
const semanticRuntime = {
  status: 'idle',
  progress: 0,
  error: '',
  modelCached: false,
  workerReady: false,
  worker: null,
  workerPromise: null,
  downloadPromise: null,
  embedChain: Promise.resolve(),
  seq: 0,
  pending: new Map(),
  listeners: new Set(),
};

function semanticModelBaseUrl() {
  return new URL(SEMANTIC_MODEL_BASE, location.href).href;
}
function semanticModelUrls() {
  const base = semanticModelBaseUrl();
  return SEMANTIC_MODEL_FILES.map(([path, size]) => ({ url: new URL(path, base).href, path, size }));
}
function semanticGetStatus() {
  return {
    status: semanticRuntime.status,
    progress: semanticRuntime.progress,
    error: semanticRuntime.error,
    modelCached: semanticRuntime.modelCached,
    workerReady: semanticRuntime.workerReady,
    enabled: !!(config.semantic && config.semantic.enabled),
    asked: !!(config.semantic && config.semantic.asked),
  };
}
function semanticSubscribe(fn) {
  semanticRuntime.listeners.add(fn);
  return () => semanticRuntime.listeners.delete(fn);
}
function semanticNotify() {
  const status = semanticGetStatus();
  for (const fn of [...semanticRuntime.listeners]) {
    try { fn(status); } catch (e) { console.warn('semantic listener', e); }
  }
}
function semanticSetStatus(status, patch = {}) {
  semanticRuntime.status = status;
  Object.assign(semanticRuntime, patch);
  semanticNotify();
}
function semanticIsUsable() {
  return !!(config.semantic && config.semantic.enabled && semanticRuntime.modelCached);
}
async function semanticIsModelCached() {
  if (!('caches' in window)) return false;
  try {
    const cache = await caches.open(SEMANTIC_MODEL_CACHE);
    for (const item of semanticModelUrls()) {
      if (!(await cache.match(item.url))) return false;
    }
    return true;
  } catch (e) {
    console.warn('读取模型缓存失败', e);
    return false;
  }
}
async function semanticCheckModel() {
  semanticRuntime.modelCached = await semanticIsModelCached();
  semanticRuntime.error = '';
  if (config.semantic.enabled) {
    semanticRuntime.status = semanticRuntime.modelCached ? 'ready' : 'missing';
  } else {
    semanticRuntime.status = 'idle';
  }
  semanticNotify();
  return semanticRuntime.modelCached;
}

/* ---------- 模型下载（写入独立 Cache Storage） ---------- */
async function semanticDownloadModel(onProgress) {
  if (!('caches' in window)) throw new Error('当前浏览器不支持 Cache Storage');
  const cache = await caches.open(SEMANTIC_MODEL_CACHE);
  const entries = semanticModelUrls();
  const total = entries.reduce((sum, e) => sum + (e.size || 0), 0) || 1;
  let done = 0;
  onProgress && onProgress(0, total);
  for (const entry of entries) {
    const hit = await cache.match(entry.url);
    if (hit) {
      done += entry.size || 0;
      onProgress && onProgress(done, total);
      continue;
    }
    const resp = await fetch(entry.url);
    if (!resp.ok) throw new Error(`模型文件下载失败：${entry.path}（${resp.status}）`);
    let bytes;
    if (resp.body && resp.body.getReader) {
      const reader = resp.body.getReader();
      const chunks = [];
      let loaded = 0;
      while (true) {
        const { done: end, value } = await reader.read();
        if (end) break;
        chunks.push(value);
        loaded += value.length;
        onProgress && onProgress(done + loaded, total);
      }
      bytes = new Blob(chunks, { type: resp.headers.get('content-type') || 'application/octet-stream' });
      await cache.put(entry.url, new Response(bytes, {
        status: 200,
        headers: { 'Content-Type': resp.headers.get('content-type') || 'application/octet-stream' },
      }));
      done += entry.size || loaded;
    } else {
      const buf = await resp.arrayBuffer();
      await cache.put(entry.url, new Response(buf, {
        status: 200,
        headers: { 'Content-Type': resp.headers.get('content-type') || 'application/octet-stream' },
      }));
      done += entry.size || buf.byteLength;
    }
    onProgress && onProgress(done, total);
  }
  semanticRuntime.modelCached = true;
  return true;
}

/* ---------- Worker ---------- */
function semanticWorkerMessage(event) {
  const msg = event.data || {};
  if (msg.type === 'ready' || msg.type === 'embedded' || msg.type === 'error') {
    const pending = semanticRuntime.pending.get(msg.id);
    if (!pending) return;
    semanticRuntime.pending.delete(msg.id);
    if (msg.type === 'error') pending.reject(new Error(msg.message || '语义计算失败'));
    else if (msg.type === 'ready') pending.resolve(true);
    else pending.resolve(msg.vectors);
  } else if (msg.type === 'progress') {
    const pending = semanticRuntime.pending.get(msg.id);
    if (pending && pending.onProgress) pending.onProgress(msg.done, msg.total);
  }
}
function semanticCreateWorker() {
  const worker = new Worker(new URL('js/workers/semantic.worker.js?v=25', location.href), { type: 'module' });
  worker.onmessage = semanticWorkerMessage;
  worker.onerror = (event) => {
    const message = event && event.message ? event.message : '语义运行时加载失败';
    for (const [, pending] of semanticRuntime.pending) pending.reject(new Error(message));
    semanticRuntime.pending.clear();
    semanticRuntime.workerReady = false;
    semanticRuntime.workerPromise = null;
    semanticRuntime.worker = null;
    semanticSetStatus('error', { error: message });
    try { worker.terminate(); } catch (e) { /* ignore */ }
  };
  return worker;
}
function semanticRequest(type, payload, onProgress) {
  return new Promise((resolve, reject) => {
    if (!semanticRuntime.worker) { reject(new Error('语义 Worker 尚未初始化')); return; }
    const id = ++semanticRuntime.seq;
    semanticRuntime.pending.set(id, { resolve, reject, onProgress });
    semanticRuntime.worker.postMessage({ type, ...payload, id });
  });
}
function semanticEnsureWorker() {
  if (semanticRuntime.workerReady) return Promise.resolve();
  if (semanticRuntime.workerPromise) return semanticRuntime.workerPromise;
  semanticRuntime.workerPromise = (async () => {
    if (!semanticRuntime.worker) semanticRuntime.worker = semanticCreateWorker();
    await semanticRequest('init', { modelBase: semanticModelBaseUrl() });
    semanticRuntime.workerReady = true;
    semanticNotify();
  })().catch((err) => {
    if (semanticRuntime.worker) {
      try { semanticRuntime.worker.terminate(); } catch (e) { /* ignore */ }
    }
    semanticRuntime.worker = null;
    semanticRuntime.workerReady = false;
    semanticRuntime.workerPromise = null;
    throw err;
  });
  return semanticRuntime.workerPromise;
}
function semanticEmbed(texts, onProgress) {
  const run = async () => {
    await semanticEnsureWorker();
    return semanticRequest('embed', { texts }, onProgress);
  };
  const p = semanticRuntime.embedChain.catch(() => {}).then(run);
  semanticRuntime.embedChain = p;
  return p;
}
function semanticTerminateWorker() {
  if (semanticRuntime.worker) {
    try { semanticRuntime.worker.terminate(); } catch (e) { /* ignore */ }
  }
  semanticRuntime.worker = null;
  semanticRuntime.workerReady = false;
  semanticRuntime.workerPromise = null;
  for (const [, pending] of semanticRuntime.pending) pending.reject(new Error('语义 Worker 已停止'));
  semanticRuntime.pending.clear();
  semanticRuntime.embedChain = Promise.resolve();
}

/* ---------- 启用 / 停用 / 下载 ---------- */
async function semanticWaitForSw() {
  if (!('serviceWorker' in navigator)) return;
  if (navigator.serviceWorker.controller) return;
  try {
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);
  } catch (e) { /* ignore */ }
}
async function semanticStartDownload() {
  if (semanticRuntime.downloadPromise) return semanticRuntime.downloadPromise;
  semanticRuntime.downloadPromise = (async () => {
    try {
      config.semantic.asked = true;
      config.semantic.enabled = true;
      await saveConfig();
      semanticRuntime.error = '';
      await semanticWaitForSw();
      const cached = await semanticIsModelCached();
      semanticRuntime.modelCached = cached;
      if (!cached) {
        semanticSetStatus('downloading', { progress: 0 });
        await semanticDownloadModel((done, total) => {
          const ratio = total ? Math.min(1, done / total) : 0;
          semanticRuntime.progress = ratio * 0.85;
          semanticNotify();
        });
      }
      semanticSetStatus('loading', { progress: 0.9 });
      await semanticEnsureWorker();
      semanticSetStatus('ready', { progress: 1 });
      return true;
    } catch (e) {
      semanticRuntime.error = e && e.message ? e.message : String(e);
      semanticRuntime.workerReady = false;
      semanticSetStatus('error', { error: semanticRuntime.error });
      throw e;
    } finally {
      semanticRuntime.downloadPromise = null;
    }
  })();
  return semanticRuntime.downloadPromise;
}
async function semanticDisable() {
  config.semantic.enabled = false;
  await saveConfig();
  semanticTerminateWorker();
  semanticRuntime.status = 'idle';
  semanticRuntime.progress = 0;
  semanticRuntime.error = '';
  semanticNotify();
}
async function semanticEnable() {
  config.semantic.asked = true;
  config.semantic.enabled = true;
  await saveConfig();
  semanticNotify();
  return true;
}
async function semanticClearCache() {
  semanticTerminateWorker();
  if ('caches' in window) {
    try {
      await caches.delete(SEMANTIC_MODEL_CACHE);
      await caches.delete(SEMANTIC_RUNTIME_CACHE);
    } catch (e) { console.warn('清除语义缓存失败', e); }
  }
  try { await idbClear('semantic_vectors'); } catch (e) { /* ignore */ }
  if (config && config.semantic) {
    config.semantic.enabled = false;
    await saveConfig();
  }
  semanticRuntime.modelCached = false;
  semanticRuntime.status = 'idle';
  semanticRuntime.progress = 0;
  semanticRuntime.error = '';
  semanticNotify();
}

/* ---------- 状态与提示 ---------- */
function semanticStatusText() {
  const s = semanticGetStatus();
  if (s.status === 'downloading') return `正在下载数据 ${Math.round((s.progress / 0.85) * 100)}%`;
  if (s.status === 'loading') return '正在加载…';
  if (s.status === 'ready') return s.workerReady ? '已就绪，可在找图中使用' : '数据已缓存，首次语义搜索时加载';
  if (s.status === 'missing') return '数据缺失，需要重新下载';
  if (s.status === 'error') return `语义搜索准备失败：${s.error || '未知错误'}`;
  return s.enabled ? '已启用' : '未启用（语义搜索会不太好用）';
}
function semanticShowProgressModal(promise) {
  if (semanticRuntime.progressModal) return semanticRuntime.progressModal;
  const m = openModal({
    title: '正在准备语义增强',
    body: `<div class="semantic-progress">
      <div id="sem-progress-label" class="muted">准备中…</div>
      <div class="progress-track"><div id="sem-progress-fill" class="progress-fill"></div></div>
      <div id="sem-progress-detail" class="muted"></div>
    </div>
    <div class="modal-actions"><button class="btn" id="sem-progress-bg">后台进行</button></div>`,
    onClose: () => {
      semanticRuntime.progressModal = null;
      if (semanticRuntime.progressUnsub) semanticRuntime.progressUnsub();
      semanticRuntime.progressUnsub = null;
    },
  });
  semanticRuntime.progressModal = m;
  const update = (s) => {
    if (!m.wrap.isConnected) return;
    const label = $('#sem-progress-label', m.bodyEl);
    const fill = $('#sem-progress-fill', m.bodyEl);
    const detail = $('#sem-progress-detail', m.bodyEl);
    if (!label) return;
    if (s.status === 'downloading' || s.status === 'loading') {
      label.textContent = s.status === 'downloading' ? '正在下载数据…' : '正在加载…';
      fill.style.width = `${Math.max(2, Math.round(s.progress * 100))}%`;
      detail.textContent = s.status === 'downloading' ? '首次需要下载约 24MB 数据和约 15MB 运行时，之后会缓存在本地。' : '请稍候……';
    } else if (s.status === 'ready') {
      label.textContent = '已就绪';
      fill.style.width = '100%';
      detail.textContent = '语义搜索已经自动开启。';
      setTimeout(() => { if (m.wrap.isConnected) m.close(); }, 500);
      toast('语义搜索已就绪');
    } else if (s.status === 'error') {
      label.textContent = '准备失败';
      detail.textContent = s.error || '未知错误';
    }
  };
  semanticRuntime.progressUnsub = semanticSubscribe(update);
  update(semanticGetStatus());
  promise.then(() => { /* update via subscription */ }).catch(() => { /* status already set */ });
  $('#sem-progress-bg', m.bodyEl).addEventListener('click', () => m.close());
  return m;
}
function semanticShowDataWarning() {
  if (config.data_warning_dismissed) return Promise.resolve();
  return new Promise((resolve) => {
    let finished = false;
    const finish = () => { if (finished) return; finished = true; resolve(); };
    const m = openModal({
      title: '警告',
      body: `<div class="info-text">所有的文件都储存在当前浏览器的本地存储和缓存中，请<br><br><strong class="warn-strong">不要清空浏览器缓存！</strong><br><strong class="warn-strong">不要清空浏览器缓存！</strong><br><strong class="warn-strong">不要清空浏览器缓存！</strong><br><br>如需清空，请先前往「<b>设置&gt;数据&gt;导出用户数据</b>」进行备份；清除缓存后，重新导入备份即可恢复。</div>
        <label class="check-row"><input type="checkbox" id="data-warning-never"> 不再提示</label>
        <div class="modal-actions"><button class="btn primary" id="data-warning-ok">我知道了</button></div>`,
      onClose: finish,
    });
    $('#data-warning-ok', m.bodyEl).addEventListener('click', async () => {
      if ($('#data-warning-never', m.bodyEl).checked) {
        config.data_warning_dismissed = true;
        await saveConfig();
      }
      m.close();
    });
  });
}
function semanticShowFirstRunPrompt() {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => { if (done) return; done = true; resolve(value); };
    const m = openModal({
      title: '启用语义增强？',
      body: `<div class="info-text">语义增强首次启用需要下载约 <b>40MB</b>数据。后续所有操作均在浏览器本地运行，图片、标签和描述均不会上传。不开启的话语义搜索不太好用。<br><br>稍后可在「设置 → 语义」中启用或停用。</div>
        <div class="modal-actions">
          <button class="btn" id="sem-first-decline">暂不启用</button>
          <button class="btn primary" id="sem-first-enable">启用并下载</button>
        </div>`,
      onClose: () => finish(null),
    });
    $('#sem-first-enable', m.bodyEl).addEventListener('click', async () => {
      config.semantic.asked = true;
      config.semantic.enabled = true;
      await saveConfig();
      finish('enable');
      m.close();
      semanticStartDownloadWithUI();
    });
    $('#sem-first-decline', m.bodyEl).addEventListener('click', async () => {
      config.semantic.asked = true;
      config.semantic.enabled = false;
      await saveConfig();
      finish('decline');
      m.close();
    });
  });
}
function semanticShowRedownloadPrompt() {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => { if (done) return; done = true; resolve(value); };
    const m = openModal({
      title: '语义增强需要重新下载数据',
      body: `<div class="info-text">语义增强已开启，但数据丢失。<br><br>需要重新下载约 <b>40MB</b>数据。要下载吗？</div>
        <div class="modal-actions">
          <button class="btn" id="sem-redownload-stop">停用语义增强</button>
          <button class="btn primary" id="sem-redownload-ok">重新下载</button>
        </div>`,
      onClose: () => finish(null),
    });
    $('#sem-redownload-ok', m.bodyEl).addEventListener('click', async () => {
      finish('download');
      m.close();
      semanticStartDownloadWithUI();
    });
    $('#sem-redownload-stop', m.bodyEl).addEventListener('click', async () => {
      config.semantic.enabled = false;
      await saveConfig();
      semanticTerminateWorker();
      semanticRuntime.status = 'idle';
      semanticRuntime.progress = 0;
      semanticRuntime.error = '';
      semanticNotify();
      finish('stop');
      m.close();
    });
  });
}
function semanticStartDownloadWithUI() {
  const p = semanticStartDownload();
  semanticShowProgressModal(p);
  return p;
}
async function tukuStartupNotices() {
  await semanticCheckModel();
  await semanticShowDataWarning();
  if (!config.semantic.asked) {
    await semanticShowFirstRunPrompt();
  } else if (config.semantic.enabled && !semanticRuntime.modelCached) {
    await semanticShowRedownloadPrompt();
  }
}

/* 设置页在用户点击启用时使用：如果模型缺失则开始下载，否则只打开 Worker */
async function semanticEnableFromSettings() {
  config.semantic.asked = true;
  config.semantic.enabled = true;
  await saveConfig();
  semanticNotify();
  semanticStartDownloadWithUI();
  return true;
}
