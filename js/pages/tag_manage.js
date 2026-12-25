/* 标签管理页：分类 / 标签的增删改、移动与排序 */
'use strict';

function openTagManager(onClose) {
  let cats = [];
  let currentCatId = null;
  const checked = new Set();
  const m = openModal({
    title: '标签管理',
    wide: true,
    body: `<div class="tm-layout">
      <div class="tm-top">
        <label for="tm-cat-select">分类</label>
        <select id="tm-cat-select"></select>
        <button class="btn small" id="tm-newcat">新建分类</button>
        <button class="btn small" id="tm-cat-menu">分类操作</button>
      </div>
      <div class="tm-main">
        <div class="row between tm-head-row">
          <b id="tm-cat-title"></b>
          <button class="btn small" id="tm-newtag">新建标签</button>
        </div>
        <div id="tm-batch" class="tm-batch hidden">
          <span id="tm-batch-count" class="muted"></span>
          <button class="btn small" id="tm-batch-move">批量移动</button>
          <button class="btn small danger" id="tm-batch-del">批量删除</button>
        </div>
        <div id="tm-tags" class="tm-list"></div>
      </div>
    </div>`,
    onClose: () => { if (onClose) onClose(); },
  });
  const body = m.bodyEl;
  const selectEl = $('#tm-cat-select', body);
  const tagsEl = $('#tm-tags', body);
  const catMenuBtn = $('#tm-cat-menu', body);
  const batchEl = $('#tm-batch', body);
  const batchCount = $('#tm-batch-count', body);

  function currentCat() { return cats.find((c) => c.id === currentCatId) || null; }
  function loadCats(keepId = currentCatId) {
    cats = qAll("SELECT id, name, sort_order FROM tag_categories WHERE name != '面部朝向' ORDER BY CASE name WHEN '未分组' THEN 0 ELSE 1 END, sort_order, name");
    if (!cats.some((c) => c.id === keepId)) keepId = cats.length ? cats[0].id : null;
    currentCatId = keepId;
    renderCats();
    renderTags();
  }
  function renderCats() {
    selectEl.innerHTML = cats.map((c) => `<option value="${c.id}"${c.id === currentCatId ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
    const cat = currentCat();
    catMenuBtn.disabled = !cat || cat.name === '未分组';
    $('#tm-cat-title', body).textContent = cat ? cat.name : '未选择分类';
  }
  function updateBatch() {
    const n = checked.size;
    batchEl.classList.toggle('hidden', n === 0);
    batchCount.textContent = n ? `已选 ${n} 个标签` : '';
  }
  function renderTags() {
    const cat = currentCat();
    $('#tm-cat-title', body).textContent = cat ? cat.name : '未选择分类';
    const tags = cat ? qAll('SELECT id, name, is_system, sort_order FROM tags WHERE category_id = ? AND IFNULL(is_draft, 0) = 0 ORDER BY is_system DESC, sort_order, name', [cat.id]) : [];
    tagsEl.innerHTML = tags.length
      ? tags.map((t) => `<div class="tm-tag${checked.has(t.id) ? ' checked' : ''}">
          <span class="check" data-check="${t.id}">${checked.has(t.id) ? '☑' : '☐'}</span>
          <span class="tm-tag-name">${esc(t.name)}${t.is_system ? '（系统）' : ''}</span>
          <button class="tag-menu" data-tag-menu="${t.id}" title="标签操作" aria-label="标签操作">⋯</button>
        </div>`).join('')
      : '<div class="tm-empty muted">这个分类下还没有标签</div>';
    $$('[data-check]', tagsEl).forEach((el) => el.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = Number(el.dataset.check);
      if (checked.has(id)) checked.delete(id); else checked.add(id);
      renderTags();
    }));
    $$('[data-tag-menu]', tagsEl).forEach((btn) => btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openTagMenu(Number(btn.dataset.tagMenu));
    }));
    updateBatch();
  }
  function afterMutation(reload = true) {
    persistDB();
    const names = new Set(listUsableTagNames());
    state.checked = state.checked.filter((n) => names.has(n));
    checked.clear();
    refreshTagOptions();
    renderSidebar();
    reloadGallery();
    if (reload) loadCats();
  }
  function askName(title, label, initial = '') {
    const value = prompt(`${title}\n${label}`, initial);
    if (value == null) return null;
    const name = value.trim();
    if (!name) { alert('名字不能为空。'); return null; }
    return name;
  }
  function askCategory(title, excludeId = null) {
    const options = cats.filter((c) => c.id !== excludeId).map((c) => ({ label: c.name, value: String(c.id) }));
    if (!options.length) { alert('没有其他分类可移动。'); return null; }
    options.push({ label: '取消', value: 'cancel' });
    return chooseAction(title, '选择目标分类：', options).then((v) => (v && v !== 'cancel') ? cats.find((c) => String(c.id) === v) : null);
  }
  function nextSort(cid) {
    return qGet('SELECT IFNULL(MAX(sort_order), 0) AS m FROM tags WHERE category_id = ? AND is_system = 0', [cid]).m + 1;
  }
  function movableCats() {
    return cats.filter((c) => c.name !== '未分组').slice().sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0) || a.name.localeCompare(b.name));
  }

  async function openTagMenu(tagId) {
    const tag = qGet('SELECT * FROM tags WHERE id = ?', [tagId]);
    if (!tag) return;
    if (tag.is_system) { alert('系统标签不能修改。'); return; }
    const action = await chooseAction('标签操作', `标签：${tag.name}`, [
      { label: '重命名', value: 'rename' },
      { label: '移动到其它分类', value: 'move' },
      { label: '上移', value: 'up' },
      { label: '下移', value: 'down' },
      { label: '删除标签', value: 'delete', danger: true },
      { label: '取消', value: 'cancel' },
    ]);
    if (!action || action === 'cancel') return;
    if (action === 'rename') {
      const name = askName('重命名标签', '新的标签名称：', tag.name);
      if (!name) return;
      if (qGet('SELECT id FROM tags WHERE name = ? AND id <> ?', [name, tag.id])) { alert('标签名已存在。'); return; }
      runSql('UPDATE tags SET name = ? WHERE id = ?', [name, tag.id]);
      afterMutation();
    } else if (action === 'move') {
      const target = await askCategory('移动标签', tag.category_id);
      if (!target) return;
      runSql('UPDATE tags SET category_id = ?, sort_order = ? WHERE id = ?', [target.id, nextSort(target.id), tag.id]);
      afterMutation();
    } else if (action === 'up' || action === 'down') {
      const list = qAll('SELECT id, sort_order FROM tags WHERE category_id = ? AND is_system = 0 AND IFNULL(is_draft, 0) = 0 ORDER BY sort_order, name', [tag.category_id]);
      const i = list.findIndex((t) => t.id === tag.id);
      const j = i + (action === 'up' ? -1 : 1);
      if (i < 0 || j < 0 || j >= list.length) { toast('已经到头了'); return; }
      [list[i], list[j]] = [list[j], list[i]];
      list.forEach((t, idx) => runSql('UPDATE tags SET sort_order = ? WHERE id = ?', [idx + 1, t.id]));
      afterMutation();
    } else if (action === 'delete') {
      if (!confirm(`确定删除标签「${tag.name}」吗？\n会从所有图片上摘掉这个标签。`)) return;
      runSql('DELETE FROM tags WHERE id = ?', [tag.id]);
      afterMutation();
    }
  }

  async function openCatMenu() {
    const cat = currentCat();
    if (!cat) return;
    if (cat.name === '未分组') { alert('「未分组」不能重命名、删除或移动'); return; }
    const action = await chooseAction('分类操作', `分类：${cat.name}`, [
      { label: '重命名分类', value: 'rename' },
      { label: '删除分类', value: 'delete', danger: true },
      { label: '分类上移', value: 'up' },
      { label: '分类下移', value: 'down' },
      { label: '取消', value: 'cancel' },
    ]);
    if (!action || action === 'cancel') return;
    if (action === 'rename') {
      const name = askName('重命名分类', '新的分类名称：', cat.name);
      if (!name) return;
      if (qGet('SELECT id FROM tag_categories WHERE name = ? AND id <> ?', [name, cat.id])) { alert('分类名已存在。'); return; }
      runSql('UPDATE tag_categories SET name = ? WHERE id = ?', [name, cat.id]);
      afterMutation();
    } else if (action === 'delete') {
      if (!confirm(`确定删除分类「${cat.name}」吗？\n里面的标签会移到「未分组」。`)) return;
      const ungrouped = ungroupedCategoryId();
      for (const t of qAll('SELECT id FROM tags WHERE category_id = ?', [cat.id])) {
        runSql('UPDATE tags SET category_id = ?, sort_order = ? WHERE id = ?', [ungrouped, nextSort(ungrouped), t.id]);
      }
      runSql('DELETE FROM tag_categories WHERE id = ?', [cat.id]);
      currentCatId = ungrouped;
      afterMutation();
    } else if (action === 'up' || action === 'down') {
      const list = movableCats();
      const i = list.findIndex((c) => c.id === cat.id);
      const j = i + (action === 'up' ? -1 : 1);
      if (i < 0 || j < 0 || j >= list.length) { toast('已经到头了'); return; }
      [list[i], list[j]] = [list[j], list[i]];
      list.forEach((c, idx) => runSql('UPDATE tag_categories SET sort_order = ? WHERE id = ?', [idx + 1, c.id]));
      afterMutation();
    }
  }

  selectEl.addEventListener('change', () => {
    currentCatId = Number(selectEl.value);
    checked.clear();
    renderCats();
    renderTags();
  });
  catMenuBtn.addEventListener('click', openCatMenu);
  $('#tm-newcat', body).addEventListener('click', () => {
    const name = askName('新建分类', '分类名称：');
    if (!name) return;
    if (qGet('SELECT id FROM tag_categories WHERE name = ?', [name])) { alert('分类已存在。'); return; }
    const maxSort = qGet('SELECT IFNULL(MAX(sort_order), 0) AS m FROM tag_categories').m;
    runSql('INSERT INTO tag_categories (name, sort_order) VALUES (?, ?)', [name, maxSort + 1]);
    currentCatId = lastId();
    afterMutation();
  });
  $('#tm-newtag', body).addEventListener('click', () => {
    const cat = currentCat();
    if (!cat) { alert('请先选择一个分类。'); return; }
    const name = askName('新建标签', '标签名称：');
    if (!name) return;
    const ex = getTagByName(name);
    if (ex) {
      if (ex.is_system) { alert('不能使用系统标签名。'); return; }
      if (ex.category_id === cat.id) { toast('标签已在这个分类里'); return; }
      runSql('UPDATE tags SET category_id = ?, is_draft = 0, sort_order = ? WHERE id = ?', [cat.id, nextSort(cat.id), ex.id]);
    } else {
      runSql('INSERT INTO tags (name, is_system, is_draft, category_id, sort_order) VALUES (?, 0, 0, ?, ?)', [name, cat.id, nextSort(cat.id)]);
    }
    afterMutation();
  });
  $('#tm-batch-move', body).addEventListener('click', async () => {
    if (!checked.size) { alert('请先勾选要移动的标签。'); return; }
    const target = await askCategory('批量移动');
    if (!target) return;
    for (const id of checked) {
      const tag = qGet('SELECT * FROM tags WHERE id = ?', [id]);
      if (!tag || tag.is_system) continue;
      runSql('UPDATE tags SET category_id = ?, sort_order = ? WHERE id = ?', [target.id, nextSort(target.id), id]);
    }
    afterMutation();
  });
  $('#tm-batch-del', body).addEventListener('click', () => {
    if (!checked.size) { alert('请先勾选要删除的标签。'); return; }
    if (!confirm(`确定删除选中的 ${checked.size} 个标签吗？\n会从所有图片上摘掉这些标签。`)) return;
    for (const id of [...checked]) {
      const tag = qGet('SELECT is_system FROM tags WHERE id = ?', [id]);
      if (tag && !tag.is_system) runSql('DELETE FROM tags WHERE id = ?', [id]);
    }
    afterMutation();
  });
  loadCats();
}
