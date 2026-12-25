/* 编辑信息页 */
'use strict';

function openEdit(rec, onChange) {
  const rows = imageTagRows(rec.id);
  let customTags = rows.filter((t) => !t.is_system).map((t) => t.name);
  let faces = rows.filter((t) => t.is_system).map((t) => t.name);
  const m = openModal({
    title: '编辑信息',
    wide: true,
    body: `<div class="edit-layout">
      <div class="edit-preview"><img id="edit-preview-img" alt=""></div>
      <div class="edit-form">
        <div class="field"><label>标题</label><input id="edit-title" value="${escAttr(displayTitle(rec.filename))}"></div>
        <div class="field"><label>标签</label><div id="edit-tags" class="chips"></div><input id="edit-tag-input" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="输入后回车添加或匹配已有标签"></div>
        <div class="field"><label>描述</label><textarea id="edit-desc" rows="3">${esc(rec.description || '')}</textarea></div>
        <div class="field"><label>面部朝向（可多选）</label><div id="edit-faces" class="face-grid"></div></div>
        <div class="modal-actions"><button id="edit-cancel" class="btn">取消</button><button id="edit-save" class="btn primary">确认保存</button></div>
      </div>
    </div>`,
    onClose: () => discardUnusedDraftTags(),
  });
  const tagsEl = $('#edit-tags', m.bodyEl);
  const facesEl = $('#edit-faces', m.bodyEl);
  const renderTags = () => renderChips(tagsEl, customTags, (name) => { customTags = customTags.filter((t) => t !== name); renderTags(); });
  const renderFaces = () => {
    facesEl.innerHTML = FACE_TAGS.map((n) => `<button type="button" class="face-btn ${faces.includes(n) ? 'active' : ''}" data-face="${escAttr(n)}">${esc(n)}</button>`).join('');
    $$('[data-face]', facesEl).forEach((b) => b.addEventListener('click', () => {
      const n = b.dataset.face;
      if (faces.includes(n)) faces = faces.filter((x) => x !== n); else faces.push(n);
      renderFaces();
    }));
  };
  renderTags();
  renderFaces();
  getThumbUrl(rec.filename).then((url) => {
    const img = $('#edit-preview-img', m.bodyEl);
    if (img && url) img.src = url;
  });
  const tagInput = $('#edit-tag-input', m.bodyEl);
  let tagSuggest = null;
  const addTag = () => {
    for (const name of parseTagInput(tagInput.value)) {
      if (FACE_TAGS.includes(name)) { if (!faces.includes(name)) faces.push(name); }
      else {
        createDraftTag(name);
        if (!customTags.includes(name)) customTags.push(name);
      }
    }
    if (tagSuggest) tagSuggest.hide();
    tagInput.value = '';
    renderTags();
    renderFaces();
  };
  tagInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addTag(); }
  });
  tagSuggest = attachSuggest(tagInput, (name) => { tagInput.value = name; addTag(); }, { includeDraft: true, includeSystem: false });
  $('#edit-cancel', m.bodyEl).addEventListener('click', m.close);
  $('#edit-save', m.bodyEl).addEventListener('click', async () => {
    const title = sanitizeTitle($('#edit-title', m.bodyEl).value);
    if (!title) { alert('标题不能为空'); return; }
    const desc = $('#edit-desc', m.bodyEl).value;
    let newFilename = rec.filename;
    if (title !== displayTitle(rec.filename)) {
      const p = parseStoredFilename(rec.filename);
      const ext = extOf(p ? p.original : rec.filename);
      const candidate = p ? `${p.dateStr}_${p.timeStr}_${title}${ext}` : `${shortTimestamp(new Date())}_${title}${ext}`;
      if (candidate !== rec.filename && await filenameInUse(candidate, { excludeId: rec.id, excludeFilename: rec.filename })) {
        alert('修改文件名失败：同名文件已存在。');
        return;
      }
      const original = await idbGet('images', rec.filename);
      if (original) {
        await idbPut('images', candidate, original);
        await idbDel('images', rec.filename);
      }
      for (const store of ['thumbs', 'thumbs_fit']) {
        const thumb = await idbGet(store, thumbName(rec.filename));
        if (thumb) {
          await idbPut(store, thumbName(candidate), thumb);
          await idbDel(store, thumbName(rec.filename));
        }
      }
      revokeThumb(rec.filename);
      runSql('UPDATE images SET filename = ? WHERE id = ?', [candidate, rec.id]);
      newFilename = candidate;
    }
    runSql('UPDATE images SET description = ? WHERE id = ?', [desc, rec.id]);
    setImageTags(rec.id, [...customTags, ...faces]);
    {
      const draftIds = new Set(qAll('SELECT id FROM tags WHERE is_draft = 1').map((r) => r.id));
      for (const t of qAll('SELECT tag_id FROM image_tags WHERE image_id = ?', [rec.id])) {
        if (draftIds.has(t.tag_id)) runSql('UPDATE tags SET is_draft = 0 WHERE id = ?', [t.tag_id]);
      }
      discardUnusedDraftTags();
    }
    persistDB();
    refreshTagOptions();
    renderSidebar();
    m.close();
    toast('已保存');
    if (onChange) onChange();
    return newFilename;
  });
}
