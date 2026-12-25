/* 图片管理（网页版整合在主界面的批量模式） */
'use strict';

function renderBatchBar() {
  const bar = $('#batch-bar');
  if (!bar) return;
  bar.classList.toggle('hidden', !state.batchMode);
  if (!state.batchMode) return;
  const count = $('#batch-count');
  if (count) count.textContent = `已选 ${state.selectedIds.size} 张`;
  const allBtn = $('#batch-all');
  if (allBtn) {
    const all = state.records.length > 0 && state.records.every((r) => state.selectedIds.has(r.id));
    allBtn.textContent = all ? '取消全选' : '全选';
  }
  renderChips($('#batch-pending'), state.pendingTags, (name) => {
    state.pendingTags = state.pendingTags.filter((t) => t !== name);
    discardUnusedDraftTags();
    renderBatchBar();
  });
}
function resetBatchSelection(keepPending = false) {
  if (state.selectedIds.size || (!keepPending && state.pendingTags.length)) {
    state.selectedIds.clear();
    if (!keepPending) state.pendingTags = [];
    renderBatchBar();
  }
}
function enterBatchMode(force) {
  const wasMode = state.batchMode;
  state.batchMode = typeof force === 'boolean' ? force : !state.batchMode;
  state.selectedIds.clear();
  state.pendingTags = [];
  if (wasMode && !state.batchMode) discardUnusedDraftTags();
  renderModeBar();
  renderBatchBar();
  renderGallery();
}
function selectAllBatch() {
  const all = state.records.length > 0 && state.records.every((r) => state.selectedIds.has(r.id));
  if (all) for (const r of state.records) state.selectedIds.delete(r.id);
  else for (const r of state.records) state.selectedIds.add(r.id);
  renderBatchBar();
  renderGallery();
}
function stageBatchTag() {
  const input = $('#batch-tag-input');
  if (!input) return;
  const names = parseTagInput(input.value);
  if (!names.length) return;
  for (const n of names) {
    if (!FACE_TAGS.includes(n)) createDraftTag(n);
    if (!state.pendingTags.includes(n)) state.pendingTags.push(n);
  }
  input.value = '';
  renderBatchBar();
}
function applyBatchTags() {
  if (!state.selectedIds.size) { toast('请先勾选要添加标签的图片'); return; }
  if (!state.pendingTags.length) { toast('请先输入要添加的标签'); return; }
  for (const name of state.pendingTags) if (!FACE_TAGS.includes(name)) createDraftTag(name);
  addTagNamesToImages([...state.selectedIds], state.pendingTags);
  for (const name of state.pendingTags) {
    const tag = getTagByName(name);
    if (tag && tag.is_draft) runSql('UPDATE tags SET is_draft = 0 WHERE id = ?', [tag.id]);
  }
  discardUnusedDraftTags();
  state.pendingTags = [];
  refreshTagOptions();
  renderSidebar();
  renderBatchBar();
  toast('已添加标签');
  reloadGallery();
}
async function batchDelete() {
  if (!state.selectedIds.size) { toast('请先勾选要处理的图片'); return; }
  const ids = [...state.selectedIds];
  const records = listImages('all').filter((r) => state.selectedIds.has(r.id));
  if (state.checked.length === 1 && state.activeFilter === 'all') {
    const tagName = state.checked[0];
    const choice = await chooseAction('批量删除', `当前在「${tagName}」下，已选 ${ids.length} 张。\n请选择要做的操作：`, [
      { label: '仅去掉此标签', value: 'untag' },
      { label: '彻底删除文件', value: 'delete', danger: true },
      { label: '取消', value: 'cancel' },
    ]);
    if (choice === 'untag') {
      removeTagFromImages(ids, tagName);
      state.selectedIds.clear();
      state.pendingTags = [];
      reloadGallery();
      toast('已去掉标签');
      return;
    }
    if (choice !== 'delete') return;
  } else if (!confirm(`确定删除 ${ids.length} 张图片吗？\n删除后无法恢复！`)) {
    return;
  }
  await deleteImageRecords(records);
  state.selectedIds.clear();
  state.pendingTags = [];
  reloadGallery();
  toast('已删除');
}
