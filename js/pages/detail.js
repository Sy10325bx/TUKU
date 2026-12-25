/* 详情页 */
'use strict';

async function openDetail(rec, onChange) {
  const tags = imageTagRows(rec.id);
  const tagsHtml = tags.length
    ? tags.map((t) => `<button class="chip clickable" data-info-tag="${escAttr(t.name)}">${esc(t.name)}</button>`).join('')
    : '<span class="muted">还没有标签</span>';
  let objectUrl = null;
  const m = openModal({
    title: '详情',
    wide: true,
    body: `<div class="detail-layout">
      <div class="viewer-wrap">
        <div class="viewer-toolbar">
          <button class="btn small" data-rot="-90">左转</button>
          <button class="btn small" data-rot="90">右转</button>
          <span class="muted" id="det-hint">滚轮缩放，按住拖动</span>
          <button class="btn small" id="det-toggle">收起</button>
        </div>
        <div class="viewer" id="det-viewer"><img id="det-img" draggable="false" alt=""></div>
      </div>
      <div class="info" id="det-info">
        <div class="info-title">${esc(displayTitle(rec.filename))}</div>
        <div class="muted">导入时间：${esc(importedDisplay(rec.filename))}</div>
        <div class="muted">分辨率：${rec.width} × ${rec.height}</div>
        <div class="field"><div class="label">标签</div><div class="chips">${tagsHtml}</div></div>
        <div class="field"><div class="label">描述</div><div class="desc">${rec.description ? safeHtmlText(rec.description) : '—'}</div></div>
        <div class="info-actions">
          <button class="btn small" id="det-star">${rec.favorite ? '取消星标' : '星标'}</button>
          <button class="btn small" id="det-canvas" title="添加到参考画布">加入参考画布</button>
          <button class="btn small" id="det-download">下载原图</button>
          <button class="btn small" id="det-edit">编辑信息</button>
          <button class="btn small danger" id="det-delete">删除</button>
        </div>
      </div>
    </div>`,
    onClose: () => { if (objectUrl) URL.revokeObjectURL(objectUrl); },
  });
  const viewer = $('#det-viewer', m.bodyEl);
  const img = $('#det-img', m.bodyEl);
  const blob = await idbGet('images', rec.filename);
  if (!blob) {
    viewer.innerHTML = '<div class="missing">原图缺失</div>';
  } else {
    objectUrl = URL.createObjectURL(blob);
    img.src = objectUrl;
  }
  let scale = 1, tx = 0, ty = 0, rot = 0;
  const apply = () => { img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale}) rotate(${rot}deg)`; };
  const coarsePointer = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const touchMode = coarsePointer || window.innerWidth <= 760;
  if (!touchMode) {
    viewer.addEventListener('wheel', (e) => {
      e.preventDefault();
      scale = Math.min(12, Math.max(0.05, scale * (e.deltaY < 0 ? 1.12 : 0.89)));
      apply();
    }, { passive: false });
    let dragging = false, lastX = 0, lastY = 0;
    viewer.addEventListener('pointerdown', (e) => {
      if (!img.src) return;
      dragging = true;
      lastX = e.clientX; lastY = e.clientY;
      viewer.setPointerCapture && viewer.setPointerCapture(e.pointerId);
    });
    viewer.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      tx += e.clientX - lastX; ty += e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      apply();
    });
    const stopDrag = () => { dragging = false; };
    viewer.addEventListener('pointerup', stopDrag);
    viewer.addEventListener('pointercancel', stopDrag);
    viewer.addEventListener('pointerleave', stopDrag);
  }
  $$('[data-rot]', m.bodyEl).forEach((b) => b.addEventListener('click', () => { rot += Number(b.dataset.rot); apply(); }));
  $('#det-toggle', m.bodyEl).addEventListener('click', (e) => {
    const layout = $('.detail-layout', m.bodyEl);
    const collapsed = layout.classList.toggle('info-collapsed');
    e.target.textContent = collapsed ? '信息' : '收起';
  });
  $$('[data-info-tag]', m.bodyEl).forEach((b) => b.addEventListener('click', () => {
    m.close();
    applyTagFilter(b.dataset.infoTag);
  }));
  $('#det-star', m.bodyEl).addEventListener('click', (e) => {
    const next = !rec.favorite;
    toggleFavorite(rec.id, next);
    rec.favorite = next ? 1 : 0;
    e.target.textContent = next ? '取消星标' : '星标';
    if (onChange) onChange();
  });
  $('#det-download', m.bodyEl).addEventListener('click', () => downloadImage(rec));
  $('#det-canvas', m.bodyEl).addEventListener('click', () => tukuOpenCanvasTab([rec.filename]));
  $('#det-edit', m.bodyEl).addEventListener('click', () => {
    m.close();
    openEdit(rec, onChange || reloadGallery);
  });
  $('#det-delete', m.bodyEl).addEventListener('click', async () => {
    if (!confirm('确定从图库中删除这张图片吗？\n只会删除涂库里的副本和缩略图，不会动你原来的文件。')) return;
    await deleteImageRecords([rec]);
    m.close();
    toast('已删除');
    if (onChange) onChange();
  });
}
