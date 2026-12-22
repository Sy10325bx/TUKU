/* 导入文件页 */
'use strict';

function openImportModal() {
  const m = openModal({
    title: '导入文件',
    wide: true,
    body: `<div class="import-layout">
      <div class="import-preview-col">
        <div class="import-preview"><img id="imp-preview-img" alt=""><span id="imp-preview-empty" class="muted">未选择图片</span></div>
        <div id="imp-count" class="muted"></div>
        <div class="row gap"><button id="imp-prev" class="btn small">上一张</button><button id="imp-next" class="btn small">下一张</button><button id="imp-remove" class="btn small danger">删除本张</button></div>
      </div>
      <div class="import-form-col">
        <div class="field"><label>选择文件</label><div class="row gap"><button id="imp-pick" class="btn">添加文件</button><input id="imp-file" type="file" accept="image/*" multiple hidden></div></div>
        <div class="field"><label>标签</label><div id="imp-tags" class="chips"></div><input id="imp-tag-input" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="输入后回车添加，可用逗号分隔"></div>
        <div class="field"><label>批量标签（本次选择的所有图片都会加上这里的标签）</label><div id="imp-batch-tags" class="chips"></div><input id="imp-batch-input" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <div class="field"><label>描述</label><textarea id="imp-desc" rows="3"></textarea></div>
        <div class="field"><label>面部朝向（可多选）</label><div id="imp-faces" class="face-grid"></div></div>
        <div class="modal-actions"><button id="imp-back" class="btn">返回图库</button><button id="imp-ok" class="btn primary">确认导入</button></div>
      </div>
    </div>`,
    onClose: () => { for (const item of items) URL.revokeObjectURL(item.url); },
  });
  let items = [];
  let batchTags = [];
  let idx = 0;
  const previewImg = $('#imp-preview-img', m.bodyEl);
  const previewEmpty = $('#imp-preview-empty', m.bodyEl);
  const countEl = $('#imp-count', m.bodyEl);
  const descEl = $('#imp-desc', m.bodyEl);
  const tagsEl = $('#imp-tags', m.bodyEl);
  const batchEl = $('#imp-batch-tags', m.bodyEl);
  const facesEl = $('#imp-faces', m.bodyEl);
  const tagInput = $('#imp-tag-input', m.bodyEl);
  const batchInput = $('#imp-batch-input', m.bodyEl);
  const prevBtn = $('#imp-prev', m.bodyEl);
  const nextBtn = $('#imp-next', m.bodyEl);
  const removeBtn = $('#imp-remove', m.bodyEl);
  const okBtn = $('#imp-ok', m.bodyEl);
  const current = () => items[idx] || null;
  function renderImport() {
    const cur = current();
    if (!cur) {
      previewImg.style.display = 'none';
      previewImg.removeAttribute('src');
      previewEmpty.style.display = '';
      countEl.textContent = '未选择图片';
      descEl.value = '';
      descEl.disabled = true; tagInput.disabled = true; batchInput.disabled = false;
      tagsEl.innerHTML = ''; facesEl.innerHTML = '';
    } else {
      previewImg.style.display = 'block';
      previewEmpty.style.display = 'none';
      previewImg.src = cur.url;
      countEl.textContent = `共 ${items.length} 张，当前第 ${idx + 1} 张`;
      descEl.disabled = false; tagInput.disabled = false;
      descEl.value = cur.description;
      renderChips(tagsEl, cur.tags, (name) => { cur.tags = cur.tags.filter((t) => t !== name); renderImport(); });
      facesEl.innerHTML = FACE_TAGS.map((n) => `<button type="button" class="face-btn ${cur.faces.includes(n) ? 'active' : ''}" data-face="${escAttr(n)}">${esc(n)}</button>`).join('');
      $$('[data-face]', facesEl).forEach((b) => b.addEventListener('click', () => {
        const n = b.dataset.face;
        if (cur.faces.includes(n)) cur.faces = cur.faces.filter((x) => x !== n); else cur.faces.push(n);
        renderImport();
      }));
    }
    renderChips(batchEl, batchTags, (name) => { batchTags = batchTags.filter((t) => t !== name); renderImport(); });
    prevBtn.disabled = idx <= 0;
    nextBtn.disabled = idx >= items.length - 1;
    removeBtn.disabled = !cur;
    okBtn.disabled = !items.length;
  }
  function addFiles(fileList) {
    const files = Array.from(fileList || []);
    let added = 0, skipped = 0;
    for (const file of files) {
      if (!IMAGE_EXTS.has(extOf(file.name).toLowerCase())) { skipped++; continue; }
      items.push({ file, url: URL.createObjectURL(file), tags: [], faces: [], description: '' });
      added++;
    }
    if (items.length && idx >= items.length) idx = items.length - 1;
    renderImport();
    if (skipped) toast(`已忽略 ${skipped} 个不支持的格式`);
    if (added && items.length === 1) idx = 0;
  }
  $('#imp-pick', m.bodyEl).addEventListener('click', () => $('#imp-file', m.bodyEl).click());
  $('#imp-file', m.bodyEl).addEventListener('change', (e) => {
    addFiles(e.target.files);
    e.target.value = '';
  });
  descEl.addEventListener('input', () => { const cur = current(); if (cur) cur.description = descEl.value; });
  const addCurrentTags = () => {
    const cur = current();
    if (!cur) return;
    for (const name of parseTagInput(tagInput.value)) {
      if (FACE_TAGS.includes(name)) { if (!cur.faces.includes(name)) cur.faces.push(name); }
      else if (!cur.tags.includes(name)) cur.tags.push(name);
    }
    tagInput.value = '';
    renderImport();
  };
  tagInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addCurrentTags(); } });
  const addBatchTags = () => {
    for (const n of parseTagInput(batchInput.value)) if (!batchTags.includes(n)) batchTags.push(n);
    batchInput.value = '';
    renderImport();
  };
  batchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addBatchTags();
    }
  });
  attachSuggest(tagInput, (name) => { tagInput.value = name; addCurrentTags(); });
  attachSuggest(batchInput, (name) => { batchInput.value = name; addBatchTags(); });
  prevBtn.addEventListener('click', () => { if (idx > 0) { idx--; renderImport(); } });
  nextBtn.addEventListener('click', () => { if (idx < items.length - 1) { idx++; renderImport(); } });
  removeBtn.addEventListener('click', () => {
    const cur = current();
    if (!cur) return;
    URL.revokeObjectURL(cur.url);
    items.splice(idx, 1);
    if (idx >= items.length) idx = Math.max(0, items.length - 1);
    renderImport();
  });
  $('#imp-back', m.bodyEl).addEventListener('click', m.close);
  okBtn.addEventListener('click', async () => {
    if (!items.length) return;
    okBtn.disabled = true;
    okBtn.textContent = '导入中…';
    let ok = 0;
    const errors = [];
    for (const item of items) {
      let fn = null;
      try {
        const { width, height } = await imageSize(item.file);
        fn = await allocateFilename(item.file.name, new Date());
        await idbPut('images', fn, item.file);
        runSql('BEGIN');
        runSql('INSERT INTO images (filename, width, height, description, favorite) VALUES (?, ?, ?, ?, 0)', [fn, width, height, item.description || '']);
        const imageId = lastId();
        const allNames = Array.from(new Set([...item.tags, ...batchTags, ...item.faces]));
        setImageTags(imageId, allNames);
        runSql('COMMIT');
        persistDB();
        ok++;
      } catch (e) {
        try { runSql('ROLLBACK'); } catch (e2) {}
        if (fn) { try { await idbDel('images', fn); } catch (e3) {} }
        errors.push(`${item.file.name}：${e.message}`);
      }
    }
    try { await flushDB(); } catch (e) { console.warn(e); }
    refreshTagOptions();
    renderSidebar();
    m.close();
    reloadGallery();
    toast(`成功导入 ${ok} 张`);
    if (errors.length) showInfo('导入未完成', `成功 ${ok} 张，失败 ${errors.length} 张：\n${errors.join('\n')}`);
  });
  renderImport();
}
