/* 用户数据 ZIP 导入导出 */
'use strict';

const BACKUP_FORMAT_SUPPORTED = 1;

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function exportBackup(partsInput = null) {
  const fflate = window.fflate;
  if (!fflate) { alert('ZIP 组件未加载。'); return; }
  if (!Array.isArray(partsInput)) {
    const m = openModal({
      title: '导出用户数据',
      body: `<div class="info-text">选择要导出的内容（至少选择一项）：</div>
        <label class="check-row"><input type="checkbox" class="export-part" value="images" checked> 原图</label>
        <label class="check-row"><input type="checkbox" class="export-part" value="database" checked> 库文件（数据库）</label>
        <label class="check-row"><input type="checkbox" class="export-part" value="config" checked> 用户设置</label>
        <div class="modal-actions"><button class="btn" id="export-cancel">取消</button><button class="btn primary" id="export-go">导出</button></div>`,
    });
    $('#export-cancel', m.bodyEl).addEventListener('click', m.close);
    $('#export-go', m.bodyEl).addEventListener('click', () => {
      const chosen = $$('.export-part', m.bodyEl).filter((el) => el.checked).map((el) => el.value);
      if (!chosen.length) { alert('至少选择一项导出内容。'); return; }
      m.close();
      exportBackup(chosen);
    });
    return;
  }
  const parts = partsInput.filter((p) => ['images', 'database', 'config'].includes(p));
  if (!parts.length) { alert('至少选择一项导出内容。'); return; }
  try {
    await flushDB();
    if (parts.includes('database')) {
      discardUnusedDraftTags();
      await flushDB();
    }
    const manifest = {
      format_version: 1,
      created_at: new Date().toISOString().slice(0, 19),
      parts,
    };
    const files = {};
    files['tuku-backup/manifest.json'] = fflate.strToU8(JSON.stringify(manifest, null, 2) + '\n');
    if (parts.includes('database')) files['tuku-backup/database.db'] = db.export();
    if (parts.includes('config')) files['tuku-backup/config.json'] = fflate.strToU8(JSON.stringify(currentConfigForExport(), null, 2) + '\n');
    if (parts.includes('images')) {
      for (const rec of listImages('all')) {
        const blob = await idbGet('images', rec.filename);
        if (blob) files[`tuku-backup/images/${rec.filename}`] = new Uint8Array(await blob.arrayBuffer());
      }
    }
    const zip = fflate.zipSync(files, { level: 0 });
    downloadBlob(new Blob([zip], { type: 'application/zip' }), `涂库备份_${shortTimestamp(new Date())}.zip`);
    toast('备份已开始下载');
  } catch (e) {
    console.error(e);
    alert(`导出失败：${e.message}`);
  }
}

function openImportBackupDialog(file) {
  let files;
  try {
    const bytes = new Uint8Array(file.buffer);
    files = window.fflate.unzipSync(bytes);
  } catch (e) {
    alert(`无法打开备份：${e.message}`);
    return;
  }
  const keys = Object.keys(files);
  const manifestKey = keys.find((k) => k === 'tuku-backup/manifest.json')
    || keys.find((k) => k.endsWith('/manifest.json'))
    || keys.find((k) => k === 'manifest.json');
  if (!manifestKey) { alert('不是涂库备份（缺少 manifest.json）。'); return; }
  const prefix = manifestKey.slice(0, manifestKey.length - 'manifest.json'.length);
  let manifest;
  try { manifest = JSON.parse(new TextDecoder().decode(files[manifestKey])); }
  catch (e) { alert('manifest 格式无效。'); return; }
  if (!manifest || typeof manifest.format_version !== 'number') { alert('manifest 格式无效。'); return; }
  // 向下兼容：旧版本备份继续使用当前 v1 解析；只拒绝来自更新版本的备份，并提示刷新到最新页面。
  if (manifest.format_version > BACKUP_FORMAT_SUPPORTED) {
    const v = openModal({
      title: '备份版本较新',
      body: `<div class="info-text">这个备份来自更新版本的涂库，当前页面可能还没更新。<br><br>请刷新页面后再导入。</div>
        <div class="info-text muted">备份格式 v${manifest.format_version}，当前页面支持 v${BACKUP_FORMAT_SUPPORTED}。</div>
        <div class="modal-actions"><button class="btn" id="backup-version-cancel">取消</button><button class="btn primary" id="backup-version-refresh">刷新页面</button></div>`,
    });
    $('#backup-version-cancel', v.bodyEl).addEventListener('click', v.close);
    $('#backup-version-refresh', v.bodyEl).addEventListener('click', () => location.reload());
    return;
  }
  const parts = Array.isArray(manifest.parts) ? manifest.parts : [];
  const dbBytes = files[prefix + 'database.db'];
  const configBytes = files[prefix + 'config.json'];
  const images = new Map();
  for (const key of keys) {
    if (key.startsWith(prefix + 'images/')) images.set(key.slice((prefix + 'images/').length), files[key]);
  }
  if (!dbBytes && !configBytes && !images.size) { alert('此备份没有可导入的数据。'); return; }
  const hasDb = !!dbBytes;
  const m = openModal({
    title: '导入用户数据',
    wide: true,
    body: `<div class="info-text">备份时间：${esc(manifest.created_at || '未知')}<br>包含：${esc(parts.join('、') || '未知')}<br>备份中的原图：${images.size} 个文件${hasDb ? '' : '<br><span class="muted">此备份未包含库文件，只导入包含的内容。</span>'}</div>
      ${hasDb || images.size ? `<div class="field"><label>重名项目处理</label>
        <label class="row gap"><input type="radio" name="imp-mode" value="merge" checked> 合并，跳过重名项目（沿用本来就有的）</label>
        <label class="row gap"><input type="radio" name="imp-mode" value="keep"> 合并，保留重名项目（都保留，在新导入的后面加上尾标）</label>
        <label class="row gap"><input type="radio" name="imp-mode" value="overwrite"> 覆盖（覆盖同名文件，保留其他所有文件）</label>
      </div>` : ''}
      <label class="row gap"><input type="checkbox" id="imp-config" ${configBytes ? 'checked' : ''} ${configBytes ? '' : 'disabled'}> 导入用户设置</label>
      <div class="modal-actions"><button class="btn" id="imp-cancel">取消</button><button class="btn primary" id="imp-go">开始导入</button></div>`,
  });
  $('#imp-cancel', m.bodyEl).addEventListener('click', m.close);
  $('#imp-go', m.bodyEl).addEventListener('click', async () => {
    const btn = $('#imp-go', m.bodyEl);
    btn.disabled = true;
    btn.textContent = '导入中…';
    try {
      const mode = ($('input[name="imp-mode"]:checked', m.bodyEl) || {}).value || 'merge';
      const opts = {
        imgMode: mode,
        tagMode: mode,
        importConfig: !!$('#imp-config', m.bodyEl).checked,
        fileName: file.name,
        configBytes,
      };
      const summary = await applyBackup(manifest, prefix, files, dbBytes, images, opts);
      m.close();
      refreshTagOptions();
      renderSidebar();
      reloadGallery();
      showInfo('导入完成', summary);
    } catch (e) {
      console.error(e);
      btn.disabled = false;
      btn.textContent = '开始导入';
      alert(`导入失败：${e.message}`);
    }
  });
}

async function importBackupZip(file) {
  if (!window.fflate) { alert('ZIP 组件未加载。'); return; }
  try {
    const buf = await file.arrayBuffer();
    openImportBackupDialog({ buffer: buf, name: file.name });
  } catch (e) {
    alert(`无法读取备份文件：${e.message}`);
  }
}

function importUniqueTagName(name) {
  let i = 2;
  while (true) {
    const candidate = `${name}（${i}）`;
    if (!qGet('SELECT 1 AS x FROM tags WHERE name = ?', [candidate])) return candidate;
    i++;
  }
}
async function importUniqueFilename(filename) {
  const stem = stemOf(filename);
  const ext = extOf(filename);
  let i = 2;
  while (true) {
    const candidate = `${stem}（${i}）${ext}`;
    const exists = await filenameInUse(candidate);
    if (!exists) return candidate;
    i++;
  }
}

async function applyBackup(manifest, prefix, files, dbBytes, images, opts) {
  const hasDb = !!dbBytes;
  const backup = hasDb ? new SQL.Database(dbBytes) : null;
  const bAll = (sql) => {
    if (!backup) return [];
    const st = backup.prepare(sql);
    try {
      const out = [];
      while (st.step()) out.push(st.getAsObject());
      return out;
    } finally { st.free(); }
  };
  try {
    const backupCats = bAll('SELECT id, name, sort_order FROM tag_categories');
    const backupTags = bAll('SELECT id, name, is_system, is_draft, category_id, sort_order FROM tags');
    const backupImages = bAll('SELECT * FROM images ORDER BY id');
    const backupAssocs = bAll('SELECT image_id, tag_id FROM image_tags');
    const backupByFilename = new Map(backupImages.map((bi) => [bi.filename, bi]));
    const assocByImage = new Map();
    for (const a of backupAssocs) {
      if (!assocByImage.has(a.image_id)) assocByImage.set(a.image_id, []);
      assocByImage.get(a.image_id).push(a.tag_id);
    }
    const usedBackupTagIds = new Set(backupAssocs.map((a) => a.tag_id));
    const oldQuality = config.thumb_quality;
    let categoriesAdded = 0, tagsAdded = 0, imagesAdded = 0, imagesSkipped = 0, imagesReplaced = 0;
    runSql('BEGIN');
    try {
      const catMap = new Map();
      for (const cat of backupCats) {
        let local = qGet('SELECT id FROM tag_categories WHERE name = ?', [cat.name]);
        let id;
        if (local) id = local.id;
        else {
          runSql('INSERT INTO tag_categories (name, sort_order) VALUES (?, ?)', [cat.name, cat.sort_order || 0]);
          id = lastId();
          categoriesAdded++;
        }
        catMap.set(cat.id, id);
      }
      const faceCat = qGet("SELECT id FROM tag_categories WHERE name = '面部朝向'");
      const tagMap = new Map();
      for (const bt of backupTags) {
        const local = qGet('SELECT * FROM tags WHERE name = ?', [bt.name]);
        if (local) {
          if (opts.tagMode === 'keep' && !bt.is_system && !local.is_system && usedBackupTagIds.has(bt.id)) {
            let cid = bt.category_id != null ? (catMap.get(bt.category_id) ?? null) : null;
            if (cid == null) cid = ungroupedCategoryId();
            const newName = importUniqueTagName(bt.name);
            runSql('INSERT INTO tags (name, is_system, is_draft, category_id, sort_order) VALUES (?, 0, 0, ?, ?)', [newName, cid, bt.sort_order || 0]);
            tagMap.set(bt.id, lastId());
            tagsAdded++;
          } else {
            tagMap.set(bt.id, local.id);
            if (opts.tagMode === 'overwrite') {
              const cid = bt.category_id != null ? (catMap.get(bt.category_id) ?? null) : null;
              runSql('UPDATE tags SET is_system = ?, is_draft = 0, category_id = ?, sort_order = ? WHERE id = ?', [bt.is_system ? 1 : 0, cid, bt.sort_order || 0, local.id]);
            } else if (local.is_draft) {
              runSql('UPDATE tags SET is_draft = 0 WHERE id = ?', [local.id]);
            }
          }
        } else {
          let cid = bt.category_id != null ? catMap.get(bt.category_id) : null;
          if (cid == null) cid = bt.is_system ? (faceCat ? faceCat.id : ensureCategory('面部朝向', 0)) : ungroupedCategoryId();
          runSql('INSERT INTO tags (name, is_system, is_draft, category_id, sort_order) VALUES (?, ?, 0, ?, ?)', [bt.name, bt.is_system ? 1 : 0, cid, bt.sort_order || 0]);
          const id = lastId();
          tagMap.set(bt.id, id);
          tagsAdded++;
        }
      }
      const imageEntries = backupImages.length
        ? backupImages.concat(Array.from(images.keys()).filter((fn) => !backupByFilename.has(fn)).map((filename) => ({ filename })))
        : Array.from(images.keys()).map((filename) => ({ filename }));
      for (const bi of imageEntries) {
        const backupImg = bi.width != null ? bi : (backupByFilename.get(bi.filename) || null);
        const local = qGet('SELECT id FROM images WHERE filename = ?', [bi.filename]);
        let localId = local ? local.id : null;
        const bytes = images.get(bi.filename);
        let targetFilename = bi.filename;
        if (localId && opts.imgMode === 'keep') {
          if (!bytes) {
            imagesSkipped++;
            continue;
          }
          targetFilename = await importUniqueFilename(bi.filename);
          localId = null;
        }
        let measured = null;
        if (!hasDb && bytes) {
          try { measured = await imageSize(new Blob([bytes])); } catch (e) {}
        }
        if (bytes) {
          if (!localId) {
            const width = (backupImg && backupImg.width) || (measured && measured.width) || 0;
            const height = (backupImg && backupImg.height) || (measured && measured.height) || 0;
            runSql('INSERT INTO images (filename, width, height, description, favorite) VALUES (?, ?, ?, ?, ?)', [targetFilename, width, height, (backupImg && backupImg.description) || '', (backupImg && backupImg.favorite) ? 1 : 0]);
            localId = lastId();
            imagesAdded++;
            await idbPut('images', targetFilename, new Blob([bytes]));
            await deleteThumbFiles(targetFilename);
            revokeThumb(targetFilename);
          } else if (opts.imgMode === 'overwrite') {
            const width = (backupImg && backupImg.width) || (measured && measured.width) || 0;
            const height = (backupImg && backupImg.height) || (measured && measured.height) || 0;
            runSql('UPDATE images SET width = ?, height = ?, description = ?, favorite = ? WHERE id = ?', [width, height, (backupImg && backupImg.description) || '', (backupImg && backupImg.favorite) ? 1 : 0, localId]);
            await idbPut('images', bi.filename, new Blob([bytes]));
            await deleteThumbFiles(bi.filename);
            revokeThumb(bi.filename);
            imagesReplaced++;
          } else {
            imagesSkipped++;
          }
        } else if (localId && opts.imgMode === 'overwrite') {
          runSql('UPDATE images SET width = ?, height = ?, description = ?, favorite = ? WHERE id = ?', [backupImg ? backupImg.width || 0 : 0, backupImg ? backupImg.height || 0 : 0, (backupImg && backupImg.description) || '', (backupImg && backupImg.favorite) ? 1 : 0, localId]);
        } else if (!localId) {
          continue;
        }
        if (!backupImg) continue;
        const backupTagIds = assocByImage.get(backupImg.id) || [];
        if (opts.tagMode === 'overwrite') runSql('DELETE FROM image_tags WHERE image_id = ?', [localId]);
        for (const btid of backupTagIds) {
          const localTagId = tagMap.get(btid);
          if (localTagId) runSql('INSERT OR IGNORE INTO image_tags (image_id, tag_id) VALUES (?, ?)', [localId, localTagId]);
        }
      }
      runSql('INSERT INTO import_history (backup_name, import_time, added_count, skipped_count) VALUES (?, ?, ?, ?)', [opts.fileName || '', new Date().toISOString().slice(0, 19), imagesAdded, imagesSkipped]);
      runSql('COMMIT');
    } catch (e) {
      try { runSql('ROLLBACK'); } catch (e2) {}
      throw e;
    }
    let configUpdated = false;
    if (opts.importConfig && opts.configBytes) {
      try {
        const c = JSON.parse(new TextDecoder().decode(opts.configBytes));
        if (['system', 'dark', 'light'].includes(c.theme)) config.theme = c.theme;
        if (['medium', 'low'].includes(c.thumb_quality)) config.thumb_quality = c.thumb_quality;
        const importedView = c.web_view_mode || c.view_mode;
        const normalizedView = importedView === 'large' ? 'masonry' : importedView;
        if (['masonry', 'small', 'detail'].includes(normalizedView)) config.view_mode = normalizedView;
        if (typeof c.data_warning_dismissed === 'boolean') config.data_warning_dismissed = c.data_warning_dismissed;
        if (c.semantic && typeof c.semantic === 'object') {
          const importedSem = c.semantic;
          config.semantic = { ...DEFAULT_CONFIG.semantic, ...config.semantic, ...c.semantic };
          config.semantic.asked = !!config.semantic.asked;
          config.semantic.enabled = !!config.semantic.enabled;
          if (importedSem.searchVersion == null || Number(importedSem.searchVersion) < 2) {
            if (Number(importedSem.minCosine) === 0.45) config.semantic.minCosine = 0.35;
            if (Number(importedSem.tagWeight) === 0.6) config.semantic.tagWeight = 0.5;
          }
          const importedWeight = Number(config.semantic.tagWeight);
          const importedThreshold = Number(config.semantic.minCosine);
          config.semantic.tagWeight = Math.min(1, Math.max(0, Number.isFinite(importedWeight) ? importedWeight : 0.5));
          config.semantic.minCosine = Math.min(1, Math.max(0, Number.isFinite(importedThreshold) ? importedThreshold : 0.35));
          config.semantic.searchVersion = 2;
        }
        state.viewMode = config.view_mode;
        await saveConfig();
        applyTheme();
        configUpdated = true;
      } catch (e) { console.warn('用户设置导入失败', e); }
    }
    await flushDB();
    if (config.thumb_quality !== oldQuality) await clearThumbs();
    return `图片：新增 ${imagesAdded}，跳过同名 ${imagesSkipped}，覆盖替换 ${imagesReplaced}\n标签：新分类 ${categoriesAdded}，新标签 ${tagsAdded}\n用户设置：${configUpdated ? '已按备份更新（图片目录保留本地）' : '未导入'}\n\n备份中的原图文件：${images.size} 个`;
  } finally {
    if (backup) backup.close();
  }
}
