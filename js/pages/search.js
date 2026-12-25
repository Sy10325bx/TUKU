/* 找图页：精确标签匹配 + 标签/描述语义匹配，加权排序 */
'use strict';

function searchFormHtml(prefix) {
  const id = (name) => `${prefix}-${name}`;
  return `<div class="search-form">
    <div class="field"><label>标签筛选</label><div id="${id('chips')}" class="chips"></div><input id="${id('tag-input')}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="回车输入或点选已有标签"></div>
    <div class="field"><label>语义搜索</label><input id="${id('text-input')}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="描述想找的参考图（语义增强未开启时不太好用）"><div id="${id('semantic-status')}" class="muted"></div></div>
    <details class="advanced-options">
      <summary>高级选项</summary>
      <div class="field">
        <div class="row between"><span class="label">排序权重</span><span id="${id('weight-label')}" class="muted"></span></div>
        <input id="${id('weight')}" type="range" min="0" max="100" step="5" aria-label="标签与语义排序权重">
      </div>
    </details>
    <div class="row between">
      <span id="${id('progress')}" class="muted"></span>
      <button id="${id('run')}" class="btn primary">找图</button>
    </div>
  </div>`;
}

function createSearchController(root, options = {}) {
  const prefix = options.prefix || 's';
  const byName = (name) => root.querySelector(`#${prefix}-${name}`);
  const chipsEl = byName('chips');
  const tagInput = byName('tag-input');
  const textInput = byName('text-input');
  const weightInput = byName('weight');
  const weightLabel = byName('weight-label');
  const statusEl = byName('semantic-status');
  const progressEl = byName('progress');
  const runBtn = byName('run');
  let selected = Array.isArray(options.initialTags) ? options.initialTags.slice() : [];
  let running = false;
  let queuedRun = false;
  let unsubscribeSemantic = null;
  if (options.initialText) textInput.value = options.initialText;
  const usable = new Set(listUsableTagNames());
  const isActive = options.isActive || (() => root.isConnected);
  const renderTags = () => renderChips(chipsEl, selected, (name) => {
    selected = selected.filter((t) => t !== name);
    renderTags();
  });
  let tagSuggest = null;
  const addTag = () => {
    for (const name of parseTagInput(tagInput.value)) {
      if (!usable.has(name)) { toast('只能选用已有标签'); continue; }
      if (!selected.includes(name)) selected.push(name);
    }
    if (tagSuggest) tagSuggest.hide();
    tagInput.value = '';
    renderTags();
  };
  tagInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } });
  tagSuggest = attachSuggest(tagInput, (name) => { tagInput.value = name; addTag(); }, { includeDraft: false, includeSystem: true });
  const showWeight = () => {
    const value = Math.round(Math.min(1, Math.max(0, Number(config.semantic.tagWeight) || 0)) * 100);
    weightInput.value = String(value);
    weightLabel.textContent = `标签 ${value}% / 语义 ${100 - value}%`;
  };
  weightInput.addEventListener('input', () => {
    const value = Number(weightInput.value);
    weightLabel.textContent = `标签 ${value}% / 语义 ${100 - value}%`;
  });
  weightInput.addEventListener('change', async () => {
    config.semantic.tagWeight = Number(weightInput.value) / 100;
    await saveConfig();
    if (options.autoRunOnWeightChange !== false) run();
  });
  const updateStatus = () => {
    if (statusEl) statusEl.textContent = `语义搜索：${semanticStatusText()}`;
  };
  updateStatus();
  unsubscribeSemantic = semanticSubscribe(updateStatus);
  const showProgress = (info) => {
    if (!progressEl) return;
    if (!info) { progressEl.textContent = ''; return; }
    if (info.stage === 'done' || info.stage === 'keyword') { progressEl.textContent = ''; return; }
    if (info.stage === 'embedding') progressEl.textContent = `正在计算标签/描述向量 ${info.done}/${info.total}…`;
    else if (info.stage === 'query') progressEl.textContent = '正在计算搜索词向量…';
    else if (info.stage === 'scoring') progressEl.textContent = '正在整理结果…';
    else progressEl.textContent = '正在准备标签/描述索引…';
  };
  const run = async () => {
    if (running) { queuedRun = true; return; }
    running = true;
    if (runBtn) runBtn.disabled = true;
    showProgress({ stage: 'preparing', done: 0, total: 1 });
    try {
      const records = await searchImagesSemantic({
        tags: selected.slice(),
        query: textInput.value,
        onProgress: showProgress,
      });
      if (!isActive()) return;
      if (options.onResults) {
        options.onResults(records, { tags: selected.slice(), query: textInput.value.trim() });
      }
    } catch (e) {
      console.error(e);
      if (isActive() && options.onError) options.onError(e);
    } finally {
      running = false;
      if (runBtn) runBtn.disabled = false;
      showProgress(null);
      if (queuedRun && isActive()) {
        queuedRun = false;
        run();
      } else {
        queuedRun = false;
      }
    }
  };
  if (runBtn) runBtn.addEventListener('click', run);
  textInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
  renderTags();
  showWeight();
  return {
    run,
    getCriteria: () => ({ tags: selected.slice(), query: textInput.value.trim() }),
    focusText: () => { if (textInput) { textInput.focus(); if (textInput.select) textInput.select(); } },
    destroy: () => { if (unsubscribeSemantic) unsubscribeSemantic(); unsubscribeSemantic = null; },
  };
}

function openSearch(initialText = '') {
  let controller = null;
  const m = openModal({
    title: '找图',
    wide: true,
    body: `${searchFormHtml('s')}<div id="s-results" class="gallery mode-small"></div>`,
    onClose: () => { if (controller) controller.destroy(); },
  });
  controller = createSearchController(m.bodyEl, {
    prefix: 's',
    initialText,
    onResults: (records) => {
      const resultsEl = $('#s-results', m.bodyEl);
      if (!resultsEl) return;
      createGrid(resultsEl, records, {
        mode: state.viewMode,
        emptyText: '没有符合条件的图片',
        refresh: () => { controller.run(); reloadGallery(); },
      });
    },
    onError: (e) => {
      const resultsEl = $('#s-results', m.bodyEl);
      if (resultsEl) createGrid(resultsEl, [], { mode: state.viewMode, emptyText: `搜索失败：${e.message}` });
    },
  });
  controller.run();
  if (initialText) controller.focusText();
}

let desktopSearchPanel = null;

function closeDesktopSearchPanel() {
  if (desktopSearchPanel) desktopSearchPanel.close();
}

function openDesktopSearch() {
  if (window.innerWidth <= 760) return;
  if (desktopSearchPanel) return;
  const trigger = $('#top-search');
  if (!trigger) return;
  const triggerInput = $('#top-search-input');
  const initial = state.search || { tags: [], query: '' };
  const panel = document.createElement('div');
  panel.className = 'search-popover';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', '找图');
  panel.innerHTML = `<div class="modal-head"><h3>找图</h3><button class="modal-x" id="ds-close" aria-label="关闭">×</button></div><div class="modal-body">${searchFormHtml('ds')}</div>`;
  document.body.appendChild(panel);
  const toolbar = trigger.closest('.toolbar');
  const positionPanel = () => {
    const rect = trigger.getBoundingClientRect();
    const toolbarRect = toolbar ? toolbar.getBoundingClientRect() : rect;
    const panelWidth = Math.min(440, window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.right - panelWidth, window.innerWidth - panelWidth - 8));
    const top = Math.max(rect.bottom, toolbarRect.bottom) + 8;
    const vv = window.visualViewport;
    const viewHeight = vv ? vv.height : window.innerHeight;
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    panel.style.width = `${panelWidth}px`;
    panel.style.maxHeight = `${Math.max(140, viewHeight - top - 8)}px`;
  };
  positionPanel();
  if (triggerInput) triggerInput.setAttribute('aria-expanded', 'true');
  let controller = null;
  const close = () => {
    if (!panel.isConnected) return;
    panel.remove();
    if (controller) controller.destroy();
    document.removeEventListener('mousedown', onDocDown);
    document.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onResize);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', positionPanel);
      window.visualViewport.removeEventListener('scroll', positionPanel);
    }
    desktopSearchPanel = null;
    if (triggerInput) triggerInput.setAttribute('aria-expanded', 'false');
  };
  const onDocDown = (e) => {
    if (panel.contains(e.target) || trigger.contains(e.target) || (e.target.closest && e.target.closest('.suggest-list'))) return;
    close();
  };
  const onKeyDown = (e) => { if (e.key === 'Escape') close(); };
  const onResize = () => {
    if (window.innerWidth <= 760) { close(); return; }
    positionPanel();
  };
  controller = createSearchController(panel, {
    prefix: 'ds',
    initialTags: initial.tags,
    initialText: initial.query,
    autoRunOnWeightChange: false,
    onResults: (records, criteria) => applyMainSearch(criteria, records),
    onError: (e) => toast(`搜索失败：${e.message}`),
  });
  $('#ds-close', panel).addEventListener('click', close);
  document.addEventListener('mousedown', onDocDown);
  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResize);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', positionPanel);
    window.visualViewport.addEventListener('scroll', positionPanel);
  }
  desktopSearchPanel = { panel, controller, close };
}
