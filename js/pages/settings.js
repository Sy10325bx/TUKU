/* 设置子窗口：工具 / 存储 / 语义 / 数据 / 应用信息 */
'use strict';

function themeChoiceButtons() {
  return [['system', '跟随系统'], ['dark', '暗色'], ['light', '亮色']]
    .map(([k, l]) => `<button class="choice-btn ${config.theme === k ? 'active' : ''}" data-theme-choice="${k}">${l}</button>`).join('');
}
function viewChoiceButtons() {
  return [['masonry', '大图'], ['small', '小图'], ['detail', '详情']]
    .map(([k, l]) => `<button class="choice-btn ${config.view_mode === k ? 'active' : ''}" data-view-choice="${k}">${l}</button>`).join('');
}

function openSettings() {
  let unsubscribeSemanticSettings = null;
  const m = openModal({
    title: '设置',
    wide: true,
    body: `<div class="settings-layout">
      <nav class="settings-nav">
        <button data-tab="tools" class="active">工具</button>
        <button data-tab="storage">存储</button>
        <button data-tab="semantic">语义</button>
        <button data-tab="data">数据</button>
        <button data-tab="about">应用信息</button>
      </nav>
      <div class="settings-panels">
        <section data-panel="tools">
          <h4>工具</h4>
          <div class="row wrap gap">
            <button class="btn" id="set-img-manage">图片管理</button>
            <button class="btn" id="set-tag-manage">标签管理</button>
          </div>
          <h4>显示</h4>
          <div class="field"><div class="label">颜色</div><div class="choice-row">${themeChoiceButtons()}</div></div>
          <div class="field"><div class="label">视图</div><div class="choice-row">${viewChoiceButtons()}</div></div>
        </section>
        <section data-panel="storage" class="hidden">
          <h4>存储</h4>
          <p class="muted">原图、数据库和缩略图均保存在本浏览器。清理浏览器数据会丢失所有数据，请及时导出备份。</p>
          <div id="storage-usage" class="muted"></div>
          <h4>缩略图质量</h4>
          <div class="choice-row" id="quality-choices">
            <button class="choice-btn ${config.thumb_quality === 'medium' ? 'active' : ''}" data-quality="medium">中（推荐） 500px</button>
            <button class="choice-btn ${config.thumb_quality === 'low' ? 'active' : ''}" data-quality="low">低 300px</button>
          </div>
          <p class="muted">切换时将重新生成缩略图</p>
          <div class="row wrap gap">
            <button class="btn" id="set-clear-thumbs">清空缩略图缓存</button>
            <button class="btn" id="set-purge">清理失效记录</button>
          </div>
          <p class="muted">清空后本页面将被关闭，再次打开将会重新生成</p>
        </section>
        <section data-panel="semantic" class="hidden">
          <h4>语义搜索</h4>
          <p class="muted">语义搜索首次启用需要下载约 40MB的数据；之后缓存在本机，在浏览器本地运行，不会有任何上传操作。</p>
          <div id="semantic-settings-status" class="semantic-status"></div>
          <div class="row wrap gap">
            <button class="btn primary" id="set-semantic-enable">启用并下载</button>
            <button class="btn" id="set-semantic-disable">停用语义增强</button>
            <button class="btn danger" id="set-semantic-clear">清除语义缓存</button>
          </div>
          <p class="muted">清除语义缓存会删除相关数据，但不会影响图库图片、标签和数据库。</p>
        </section>
        <section data-panel="data" class="hidden">
          <h4>备份</h4>
          <div class="row wrap gap">
            <button class="btn primary" id="set-export">导出用户数据</button>
            <button class="btn" id="set-import">导入用户数据</button>
          </div>
          <input id="set-import-file" type="file" accept=".zip,application/zip" hidden>
          <h4>重置</h4>
          <button class="btn danger" id="set-reset">重置所有设置</button>
          <p class="muted">不会删除图库里的图片、标签和数据库。</p>
        </section>
        <section data-panel="about" class="hidden">
          <h4 class="about-title">涂库</h4>
          <p class="muted">画师的在线参考图管理库 · 网页版 v${APP_VERSION}</p>
          <p>开发者：白虾</p>
          <p>项目地址：<a href="https://github.com/Sy10325bx/TUKU" target="_blank" rel="noreferrer">github.com/Sy10325bx/TUKU</a></p>
          <p><a href="https://space.bilibili.com/3461581268585148" target="_blank" rel="noreferrer">Bilibili</a></p>
        </section>
      </div>
    </div>`,
    onClose: () => { if (unsubscribeSemanticSettings) unsubscribeSemanticSettings(); },
  });
  const body = m.bodyEl;
  const semanticStatusEl = $('#semantic-settings-status', body);
  const renderSemanticSettings = () => {
    if (!semanticStatusEl) return;
    semanticStatusEl.textContent = `语义增强：${semanticStatusText()}`;
    const enableBtn = $('#set-semantic-enable', body);
    const disableBtn = $('#set-semantic-disable', body);
    const clearBtn = $('#set-semantic-clear', body);
    const s = semanticGetStatus();
    if (enableBtn) {
      enableBtn.disabled = s.enabled && s.modelCached && s.status !== 'error';
      if (!s.enabled) enableBtn.textContent = s.modelCached ? '启用语义搜索' : '启用并下载';
      else if (!s.modelCached) enableBtn.textContent = '下载模型';
      else if (s.status === 'error') enableBtn.textContent = '重试';
      else enableBtn.textContent = '已启用';
    }
    if (disableBtn) disableBtn.disabled = !s.enabled;
    if (clearBtn) clearBtn.disabled = s.status === 'downloading' || s.status === 'loading';
  };
  renderSemanticSettings();
  unsubscribeSemanticSettings = semanticSubscribe(renderSemanticSettings);
  $$('.settings-nav button', body).forEach((b) => b.addEventListener('click', () => {
    $$('.settings-nav button', body).forEach((x) => x.classList.toggle('active', x === b));
    $$('.settings-panels section', body).forEach((s) => s.classList.toggle('hidden', s.dataset.panel !== b.dataset.tab));
    if (b.dataset.tab === 'storage') fillUsage();
  }));
  const fillUsage = async () => {
    const el = $('#storage-usage', body);
    if (!el) return;
    if (navigator.storage && navigator.storage.estimate) {
      try {
        const est = await navigator.storage.estimate();
        el.textContent = `浏览器本地已用约 ${formatBytes(est.usage)} / 配额约 ${formatBytes(est.quota)}`;
      } catch (e) { el.textContent = '无法读取浏览器存储用量'; }
    } else {
      el.textContent = '当前浏览器不提供存储用量信息';
    }
  };
  fillUsage();
  $$('[data-theme-choice]', body).forEach((b) => b.addEventListener('click', async () => {
    config.theme = b.dataset.themeChoice;
    await saveConfig();
    applyTheme();
    $$('[data-theme-choice]', body).forEach((x) => x.classList.toggle('active', x.dataset.themeChoice === config.theme));
  }));
  $$('[data-view-choice]', body).forEach((b) => b.addEventListener('click', () => {
    setViewMode(b.dataset.viewChoice);
    $$('[data-view-choice]', body).forEach((x) => x.classList.toggle('active', x.dataset.viewChoice === config.view_mode));
  }));
  $('#set-img-manage', body).addEventListener('click', () => {
    m.close();
    enterBatchMode(true);
  });
  $('#set-tag-manage', body).addEventListener('click', () => {
    m.close();
    openTagManager(() => openSettings());
  });
  $$('[data-quality]', body).forEach((b) => b.addEventListener('click', async () => {
    const quality = b.dataset.quality;
    if (quality === config.thumb_quality) return;
    if (!confirm(`确定切换到「${quality === 'medium' ? '中（500px）' : '低（300px）'}」吗？\n会删除现有缩略图并重新生成。`)) return;
    config.thumb_quality = quality;
    await saveConfig();
    await clearThumbs();
    $$('[data-quality]', body).forEach((x) => x.classList.toggle('active', x.dataset.quality === quality));
    renderGallery();
    toast('缩略图将按新质量重新生成');
  }));
  $('#set-clear-thumbs', body).addEventListener('click', async () => {
    if (!confirm('确定删除全部缩略图吗？\n下次显示时会按当前质量重新生成。')) return;
    await clearThumbs();
    toast('缩略图缓存已清空');
    setTimeout(() => location.reload(), 700);
  });
  $('#set-purge', body).addEventListener('click', async () => {
    const recs = listImages('all');
    const missing = [];
    for (const rec of recs) if (!(await idbGet('images', rec.filename))) missing.push(rec);
    if (!missing.length) { alert('当前没有可清理的记录。'); return; }
    if (!confirm(`将清除当前原图丢失的记录（约 ${missing.length} 条）。\n\n会删掉这些图在涂库里的标签、描述、星标等信息，且不能撤销。\n确定要清理吗？`)) return;
    await deleteImageRecords(missing);
    reloadGallery();
    fillUsage();
    toast(`已清理 ${missing.length} 条失效记录。`);
  });
  $('#set-export', body).addEventListener('click', () => exportBackup());
  const importInput = $('#set-import-file', body);
  $('#set-import', body).addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', async () => {
    const file = importInput.files && importInput.files[0];
    importInput.value = '';
    if (file) await importBackupZip(file);
  });
  $('#set-reset', body).addEventListener('click', async () => {
    if (!confirm('将恢复为出厂设置：\n· 显示：大图\n· 颜色：跟随系统\n· 缩略图质量：中（500px）\n· 语义增强：关闭（数据保留）\n\n不会删除图库里的图片、标签和数据库。\n确定要重置吗？')) return;
    const oldQuality = config.thumb_quality;
    config = { ...DEFAULT_CONFIG, semantic: { ...DEFAULT_CONFIG.semantic } };
    state.viewMode = config.view_mode;
    await saveConfig();
    if (typeof semanticDisable === 'function') await semanticDisable();
    applyTheme();
    if (oldQuality !== config.thumb_quality) await clearThumbs();
    m.close();
    renderModeBar();
    reloadGallery();
    toast('设置已恢复为出厂默认');
  });
  $('#set-semantic-enable', body).addEventListener('click', async () => {
    await semanticEnableFromSettings();
    renderSemanticSettings();
  });
  $('#set-semantic-disable', body).addEventListener('click', async () => {
    await semanticDisable();
    renderSemanticSettings();
  });
  $('#set-semantic-clear', body).addEventListener('click', async () => {
    if (!confirm('确定清除语义模型、运行时和标签/描述向量缓存吗？\n不会删除图库图片、标签和数据库。')) return;
    await semanticClearCache();
    renderSemanticSettings();
    toast('语义缓存已清除');
  });
}
