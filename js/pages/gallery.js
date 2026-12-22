/* 主界面图库页 */
'use strict';

const VIEW_OPTIONS = [['masonry', '大图'], ['small', '小图'], ['detail', '详情']];
let galleryReloadSeq = 0;
function renderModeBar() {
  const modes = $('#view-modes');
  if (modes) {
    modes.innerHTML = VIEW_OPTIONS.map(([k, l]) => `<button class="mode-btn ${state.viewMode === k ? 'active' : ''}" data-mode="${k}">${l}</button>`).join('');
    $$('[data-mode]', modes).forEach((b) => b.addEventListener('click', () => setViewMode(b.dataset.mode)));
  }
  const info = $('#gallery-info');
  if (info) info.textContent = `${state.records.length} 张`;
  const clearSearchBtn = $('#btn-clear-search');
  if (clearSearchBtn) clearSearchBtn.classList.toggle('hidden', !state.search);
  const topInput = $('#top-search-input');
  if (topInput) topInput.value = state.search ? (state.search.query || state.search.tags.join('、')) : '';
  const batchBtn = $('#btn-batch');
  if (batchBtn) batchBtn.textContent = state.batchMode ? '退出批量' : '批量管理';
}
function setViewMode(mode) {
  if (!VIEW_OPTIONS.some(([k]) => k === mode) || state.viewMode === mode) return;
  state.viewMode = mode;
  config.view_mode = mode;
  saveConfig();
  renderModeBar();
  renderGallery();
}
function emptyMessage() {
  if (state.search) return '没有符合条件的图片';
  if (state.checked.length) return '没有符合的图片';
  if (state.activeFilter === 'star') return '还没有星标图片';
  if (state.activeFilter === 'none') return '没有未分类图片';
  if (!totalImages()) return '图库是空的。';
  return '没有图片';
}
function applyMainSearch(criteria, records) {
  const tags = Array.isArray(criteria.tags) ? criteria.tags.slice() : [];
  const query = String(criteria.query || '').trim();
  if (!tags.length && !query) {
    clearMainSearch();
    return;
  }
  galleryReloadSeq++;
  state.search = { tags, query };
  state.checked = [];
  state.activeFilter = 'search';
  state.records = records;
  state.selectedIds.clear();
  state.pendingTags = [];
  renderModeBar();
  renderGallery();
  renderBatchBar();
}
function clearMainSearch() {
  if (!state.search) return;
  state.search = null;
  state.checked = [];
  state.activeFilter = 'all';
  state.selectedIds.clear();
  state.pendingTags = [];
  reloadGallery();
}
async function reloadGallery() {
  const seq = ++galleryReloadSeq;
  if (state.search) {
    let records;
    try {
      records = await searchImagesSemantic({ tags: state.search.tags.slice(), query: state.search.query });
    } catch (e) {
      console.error(e);
      if (seq !== galleryReloadSeq) return;
      state.records = [];
      toast(`搜索失败：${e.message}`);
      renderModeBar();
      renderGallery();
      renderBatchBar();
      return;
    }
    if (seq !== galleryReloadSeq) return;
    state.records = records;
  } else {
    state.records = state.checked.length ? searchImages(state.checked, '') : listImages(state.activeFilter);
  }
  renderModeBar();
  renderGallery();
  renderBatchBar();
}
function renderGallery() {
  createGrid($('#gallery'), state.records, {
    mode: state.viewMode,
    emptyText: emptyMessage(),
    selectionMode: state.batchMode,
    selectedIds: state.selectedIds,
    onSelectionChange: renderBatchBar,
    refresh: reloadGallery,
  });
}
