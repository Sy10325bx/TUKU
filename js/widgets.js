/* 涂库网页版 · 可复用界面组件（侧栏、图片流、弹层等） */
'use strict';
/* 涂库网页版 · 界面与交互 */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escAttr(value) { return esc(value); }
function safeHtmlText(text) { return esc(text).replace(/\n/g, '<br>'); }

/* ---------- 弹层与提示 ---------- */
function openModal({ title, body, wide = false, onClose = null }) {
  const root = $('#modal-root');
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}"><div class="modal-head"><h3>${esc(title)}</h3><button class="modal-x" aria-label="关闭">×</button></div><div class="modal-body">${body}</div></div>`;
  root.appendChild(wrap);
  const bodyEl = wrap.querySelector('.modal-body');
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    wrap.remove();
    if (onClose) onClose();
  };
  wrap.querySelector('.modal-x').addEventListener('click', close);
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  return { wrap, bodyEl, close };
}
function toast(message, ms = 2200) {
  const root = $('#toast-root');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => el.remove(), ms);
}
function showInfo(title, text) {
  const m = openModal({
    title,
    body: `<div class="info-text">${safeHtmlText(text)}</div><div class="modal-actions"><button class="btn primary" data-close-btn>关闭</button></div>`,
  });
  m.bodyEl.querySelector('[data-close-btn]').addEventListener('click', m.close);
}
function chooseAction(title, text, options) {
  return new Promise((resolve) => {
    const m = openModal({
      title,
      body: `<div class="info-text">${safeHtmlText(text)}</div><div class="modal-actions">${options.map((o, i) => `<button class="btn ${o.danger ? 'danger' : ''}" data-choice="${i}">${esc(o.label)}</button>`).join('')}</div>`,
      onClose: () => resolve(null),
    });
    m.bodyEl.querySelectorAll('[data-choice]').forEach((b) => {
      b.addEventListener('click', () => {
        resolve(options[Number(b.dataset.choice)].value);
        m.close();
      });
    });
  });
}
function formatBytes(n) {
  if (!n && n !== 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i ? 1 : 0)} ${units[i]}`;
}
function renderChips(el, names, onRemove = null) {
  if (!el) return;
  el.innerHTML = names.length
    ? names.map((n) => `<span class="chip">${esc(n)}${onRemove ? `<button type="button" data-chip-remove="${escAttr(n)}" title="移除">×</button>` : ''}</span>`).join('')
    : (onRemove ? '<span class="muted">还没有标签</span>' : '');
  if (onRemove) {
    el.querySelectorAll('[data-chip-remove]').forEach((b) => b.addEventListener('click', () => onRemove(b.dataset.chipRemove)));
  }
}
function refreshTagOptions() {
  const dl = $('#tag-options');
  if (!dl) return;
  dl.innerHTML = listUsableTagNames().map((n) => `<option value="${escAttr(n)}"></option>`).join('');
}
function attachSuggest(input, onPick, opts = {}) {
  if (!input) return { hide() {} };
  const includeDraft = !!opts.includeDraft;
  const includeSystem = !!opts.includeSystem;
  let listEl = null;
  let groups = [];
  let options = [];
  let active = -1;
  const isOpen = () => !!(listEl && listEl.classList.contains('open'));
  const hide = () => {
    if (listEl) listEl.classList.remove('open');
    active = -1;
  };
  const position = () => {
    if (!isOpen()) return;
    const r = input.getBoundingClientRect();
    const vv = window.visualViewport;
    const viewTop = vv ? vv.offsetTop : 0;
    const viewLeft = vv ? vv.offsetLeft : 0;
    const viewWidth = vv ? vv.width : window.innerWidth;
    const viewHeight = vv ? vv.height : window.innerHeight;
    const viewBottom = viewTop + viewHeight;
    const width = Math.max(r.width, 160);
    const left = Math.max(viewLeft + 4, Math.min(r.left, viewLeft + viewWidth - width - 4));
    listEl.style.width = `${Math.min(width, viewWidth - 12)}px`;
    listEl.style.left = `${left}px`;
    const below = viewBottom - r.bottom - 12;
    const above = r.top - viewTop - 12;
    const maxH = Math.max(80, Math.min(240, Math.max(below, above)));
    listEl.style.maxHeight = `${maxH}px`;
    const height = Math.min(listEl.scrollHeight, maxH);
    const top = (below >= Math.min(120, height) || below >= above)
      ? r.bottom + 4
      : Math.max(viewTop + 4, r.top - height - 4);
    listEl.style.top = `${top}px`;
  };
  const schedulePosition = () => requestAnimationFrame(position);
  const ensureVisible = () => {
    if (!isOpen()) return;
    const r = input.getBoundingClientRect();
    const vv = window.visualViewport;
    const viewTop = vv ? vv.offsetTop : 0;
    const viewBottom = viewTop + (vv ? vv.height : window.innerHeight);
    if (r.top < viewTop + 4 || r.bottom > viewBottom - 4) {
      input.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
    schedulePosition();
  };
  const scrollActiveIntoView = () => {
    if (!isOpen()) return;
    const item = listEl.querySelector('.suggest-item.active');
    if (!item) return;
    const listRect = listEl.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (itemRect.top < listRect.top + 4) listEl.scrollTop += itemRect.top - listRect.top - 4;
    else if (itemRect.bottom > listRect.bottom - 4) listEl.scrollTop += itemRect.bottom - listRect.bottom + 4;
  };
  const setActive = (next) => {
    if (!options.length) { active = -1; return; }
    active = ((next % options.length) + options.length) % options.length;
    if (!listEl) return;
    $$('.suggest-item', listEl).forEach((el, i) => el.classList.toggle('active', i === active));
    scrollActiveIntoView();
  };
  const render = (query) => {
    const q = String(query || '').trim().toLowerCase();
    const allGroups = listSuggestTagGroups({ includeDraft, includeSystem });
    groups = [];
    for (const g of allGroups) {
      let tags = g.tags.slice();
      if (q) {
        tags = tags.filter((n) => n.toLowerCase().includes(q));
        tags = tags
          .map((name, index) => ({ name, index, exact: name.toLowerCase() === q }))
          .sort((a, b) => (Number(b.exact) - Number(a.exact)) || (a.index - b.index))
          .map((x) => x.name);
      }
      const seen = new Set();
      tags = tags.filter((name) => {
        const key = name.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (tags.length) groups.push({ name: g.name, tags });
    }
    options = [];
    for (const g of groups) options.push(...g.tags);
    active = -1;
    if (!options.length) { hide(); return; }
    if (!listEl) {
      listEl = document.createElement('div');
      listEl.className = 'suggest-list';
      document.body.appendChild(listEl);
      // 按下时保住输入框焦点，不让键盘收起；真正的选择放到 click，触摸拖动可以滚动列表
      listEl.addEventListener('mousedown', (e) => e.preventDefault());
      listEl.addEventListener('click', (e) => {
        const item = e.target.closest('[data-suggest]');
        if (!item) return;
        const name = item.dataset.suggest;
        hide();
        onPick(name);
      });
    }
    let html = '';
    let index = 0;
    for (const g of groups) {
      html += `<div class="suggest-header">—— ${esc(g.name)} ——</div>`;
      for (const name of g.tags) {
        html += `<div class="suggest-item${index === active ? ' active' : ''}" data-suggest="${escAttr(name)}">${esc(name)}</div>`;
        index++;
      }
    }
    listEl.innerHTML = html;
    listEl.scrollTop = 0;
    listEl.classList.add('open');
    position();
  };
  input.addEventListener('focus', () => {
    render(input.value);
    // 等输入法弹出、视口高度变化后再贴一次输入框
    setTimeout(ensureVisible, 150);
    setTimeout(ensureVisible, 450);
  });
  input.addEventListener('click', () => { if (!isOpen()) render(input.value); });
  input.addEventListener('input', () => { active = -1; render(input.value); });
  input.addEventListener('keydown', (e) => {
    if (!listEl || !listEl.classList.contains('open')) return;
    if (e.key === 'ArrowDown' && options.length) {
      e.preventDefault();
      setActive(active < 0 ? 0 : active + 1);
    } else if (e.key === 'ArrowUp' && options.length) {
      e.preventDefault();
      setActive(active < 0 ? options.length - 1 : active - 1);
    } else if (e.key === 'Enter') {
      if (active >= 0 && options[active]) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const name = options[active];
        hide();
        onPick(name);
      } else {
        hide();
      }
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      hide();
    }
  }, true);
  document.addEventListener('pointerdown', (e) => {
    if (e.target !== input && !(listEl && listEl.contains(e.target))) hide();
  });
  window.addEventListener('resize', ensureVisible);
  window.addEventListener('scroll', schedulePosition, true);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', ensureVisible);
    window.visualViewport.addEventListener('scroll', schedulePosition);
  }
  return { hide };
}
function parseTagInput(raw) {
  return String(raw || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
}


function closeMobileSidebar() { document.body.classList.remove('sidebar-open'); }
function renderSidebar() {
  const el = $('#sidebar');
  if (!el) return;
  const keepScroll = el.scrollTop;
  const tree = sidebarTree();
  let html = '<div class="side-title">标签</div>';
  for (const [key, label] of [['all', '全部'], ['star', '星标']]) {
    html += `<div class="side-row ${state.checked.length === 0 && state.activeFilter === key ? 'active' : ''}" data-filter="${key}">${label}</div>`;
  }
  html += '<div class="side-sep"></div>';
  for (const cat of tree) {
    const collapsed = state.collapsedCats.has(cat.name);
    html += `<div class="cat-row" data-cat="${escAttr(cat.name)}"><span class="chev">${collapsed ? '▸' : '▾'}</span><span>${esc(cat.name)}</span></div>`;
    if (!collapsed) {
      if (cat.name === '面部朝向') {
        html += `<div class="face-grid sidebar-face-grid" title="可多选">${cat.tags.map((t) => {
          const on = state.checked.includes(t.name);
          return `<button type="button" class="face-btn ${on ? 'active' : ''}" data-face-tag="${escAttr(t.name)}" title="可多选">${esc(t.name)}</button>`;
        }).join('')}</div>`;
      } else {
        if (!cat.tags.length) html += '<div class="tag-empty">（空）</div>';
        for (const t of cat.tags) {
          const on = state.checked.includes(t.name);
          html += `<div class="tag-row ${on ? 'checked' : ''}" data-tag="${escAttr(t.name)}"><span class="check">${on ? '☑' : '☐'}</span><span>${esc(t.name)}</span></div>`;
        }
      }
    }
  }
  html += '<div class="side-sep"></div>';
  html += `<div class="side-row ${state.checked.length === 0 && state.activeFilter === 'none' ? 'active' : ''}" data-filter="none">未分类</div>`;
  el.innerHTML = html;
  $$('[data-filter]', el).forEach((x) => x.addEventListener('click', () => selectFilter(x.dataset.filter)));
  $$('.cat-row', el).forEach((x) => x.addEventListener('click', () => toggleCategory(x.dataset.cat)));
  $$('.tag-row', el).forEach((x) => x.addEventListener('click', () => toggleTag(x.dataset.tag)));
  $$('.sidebar-face-grid [data-face-tag]', el).forEach((x) => x.addEventListener('click', () => toggleTag(x.dataset.faceTag)));
  el.scrollTop = keepScroll;
}
function toggleCategory(name) {
  if (state.collapsedCats.has(name)) state.collapsedCats.delete(name);
  else state.collapsedCats.add(name);
  renderSidebar();
}
function selectFilter(key) {
  const had = state.checked.length > 0;
  const hadSearch = !!state.search;
  if (had) state.checked = [];
  if (hadSearch) state.search = null;
  if (!hadSearch && key === state.activeFilter && !had) { closeMobileSidebar(); return; }
  state.activeFilter = key;
  resetBatchSelection(true);
  closeMobileSidebar();
  renderSidebar();
  reloadGallery();
}
function toggleTag(name) {
  state.search = null;
  if (state.checked.includes(name)) state.checked = state.checked.filter((t) => t !== name);
  else state.checked.push(name);
  state.activeFilter = 'all';
  resetBatchSelection(true);
  renderSidebar();
  reloadGallery();
}
function applyTagFilter(tag) {
  const name = String(tag || '').trim();
  if (!name) return;
  state.search = null;
  if (!state.checked.includes(name)) state.checked.push(name);
  state.activeFilter = 'all';
  resetBatchSelection(true);
  renderSidebar();
  reloadGallery();
}

let galleryObserver = null;
function ensureObserver() {
  if (galleryObserver || !('IntersectionObserver' in window)) return galleryObserver;
  galleryObserver = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) {
        galleryObserver.unobserve(e.target);
        loadThumbFor(e.target);
      }
    }
  }, { rootMargin: '200px' });
  return galleryObserver;
}
async function loadThumbFor(img) {
  try {
    const url = await getThumbUrl(img.dataset.file, img.dataset.fit === '1');
    if (url) { img.src = url; img.classList.add('loaded'); }
    else { const wrap = img.closest('.thumb-wrap'); if (wrap) wrap.classList.add('missing'); img.remove(); }
  } catch (e) {
    console.warn('缩略图加载失败', e);
    const wrap = img.closest('.thumb-wrap');
    if (wrap) wrap.classList.add('missing');
    img.remove();
  }
}
function createGrid(container, records, opts = {}) {
  if (!container) return;
  const mode = opts.mode || state.viewMode;
  container.className = `gallery mode-${mode}`;
  container.innerHTML = '';
  if (!records.length) {
    container.innerHTML = `<div class="empty">${esc(opts.emptyText || '没有图片')}</div>`;
    return;
  }
  const obs = ensureObserver();
  const isMasonry = mode === 'masonry';
  let masonryCols = null;
  let masonryHeights = null;
  if (isMasonry) {
    const width = container.clientWidth || window.innerWidth;
    const gap = width < 600 ? 8 : 10;
    const minCol = 220;
    const count = Math.max(2, Math.min(6, Math.floor((width + gap) / (minCol + gap))));
    const wrap = document.createElement('div');
    wrap.className = 'masonry-columns';
    wrap.style.gap = `${gap}px`;
    masonryCols = [];
    masonryHeights = [];
    for (let i = 0; i < count; i++) {
      const col = document.createElement('div');
      col.className = 'masonry-col';
      col.style.gap = `${gap}px`;
      wrap.appendChild(col);
      masonryCols.push(col);
      masonryHeights.push(0);
    }
    container.appendChild(wrap);
  }
  for (const rec of records) {
    const card = document.createElement('div');
    const isDetail = mode === 'detail';
    card.className = `card${isDetail ? ' detail' : ''}`;
    card.dataset.id = rec.id;
    const ratio = rec.width && rec.height ? rec.width / rec.height : 1;
    const selection = !!opts.selectionMode;
    const selected = selection && opts.selectedIds && opts.selectedIds.has(rec.id);
    if (selected) card.classList.add('selected');
    card.innerHTML = `
      <div class="thumb-wrap"${isMasonry ? ` style="aspect-ratio:${ratio}"` : ''}>
        <img class="thumb" data-file="${escAttr(rec.filename)}" data-fit="${isMasonry ? '1' : '0'}" alt="">
        ${selection ? `<span class="sel-box" title="选择">${selected ? '☑' : '☐'}</span>` : `
          <button class="card-star" data-act="star" title="${rec.favorite ? '取消星标' : '星标'}">${rec.favorite ? '★' : '☆'}</button>
          <button class="card-add" data-act="canvas" title="添加到参考画布" aria-label="添加到参考画布">＋</button>
          <div class="card-actions">
            <button data-act="download" title="下载原图">下载</button>
            <button data-act="edit" title="编辑信息">编辑</button>
            <button data-act="delete" title="删除图片">删除</button>
          </div>`}
      </div>
      ${isDetail ? `<div class="card-meta"><div class="card-title">${esc(displayTitle(rec.filename))}</div><div class="muted">导入时间：${esc(importedDisplay(rec.filename))}</div><div class="muted">分辨率：${rec.width} × ${rec.height}</div></div>` : ''}
      ${isMasonry ? `<div class="masonry-caption">${esc(displayTitle(rec.filename))}</div>` : ''}`;
    const img = card.querySelector('.thumb');
    if (obs) obs.observe(img); else loadThumbFor(img);
    if (selection) {
      card.addEventListener('click', () => {
        if (opts.selectedIds.has(rec.id)) opts.selectedIds.delete(rec.id);
        else opts.selectedIds.add(rec.id);
        const now = opts.selectedIds.has(rec.id);
        card.classList.toggle('selected', now);
        const box = card.querySelector('.sel-box');
        if (box) box.textContent = now ? '☑' : '☐';
        if (opts.onSelectionChange) opts.onSelectionChange();
      });
    } else {
      card.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        openDetail(rec, opts.refresh || reloadGallery);
      });
      $$('[data-act]', card).forEach((btn) => btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const act = btn.dataset.act;
        if (act === 'star') {
          const next = !rec.favorite;
          toggleFavorite(rec.id, next);
          rec.favorite = next ? 1 : 0;
          btn.textContent = next ? '★' : '☆';
          btn.title = next ? '取消星标' : '星标';
          if (opts.refresh) opts.refresh();
        } else if (act === 'canvas') {
          tukuOpenCanvasTab([rec.filename]);
        } else if (act === 'download') {
          downloadImage(rec);
        } else if (act === 'edit') {
          openEdit(rec, opts.refresh || reloadGallery);
        } else if (act === 'delete') {
          if (confirm('确定删除这张图片吗？\n删除后无法恢复！')) {
            await deleteImageRecords([rec]);
            toast('已删除');
            if (opts.refresh) opts.refresh();
          }
        }
      }));
    }
    if (isMasonry) {
      let target = 0;
      for (let i = 1; i < masonryHeights.length; i++) if (masonryHeights[i] < masonryHeights[target]) target = i;
      masonryCols[target].appendChild(card);
      masonryHeights[target] += (1 / ratio) + 0.16;
    } else {
      container.appendChild(card);
    }
  }
}
async function downloadImage(rec) {
  const blob = await idbGet('images', rec.filename);
  if (!blob) { alert('原图缺失，无法下载。'); return; }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${displayTitle(rec.filename)}${extOf(rec.filename)}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
