/* 涂库网页版 · 数据层（SQLite WASM + IndexedDB） */
'use strict';

const APP_VERSION = '0.2.0';
const FACE_TAGS = ['左上', '正上', '右上', '左正', '正面', '右正', '左下', '正下', '右下'];
const FACTORY_CATEGORIES = [
  ['参考方向', 1, ['人体', '光影', '色彩', '氛围', '构成', '材质', '脸部']],
  ['内容', 2, ['人物', '风景', '设计']],
  ['类型', 3, ['头像', '立绘', '插图', '多人', '人物设计', '实拍照片', '物品']],
  ['人物特征', 4, ['男', '女', 'furry', '幼年', '青少年', '成年', '中老年', '瘦削', '匀称', '壮实丰满']],
  ['风格', 5, ['日系', '韩系', '平涂', '厚涂', '写实', 'Q版']],
  ['画师', 6, []],
];
const DEFAULT_CONFIG = {
  theme: 'system',
  thumb_quality: 'medium',
  view_mode: 'masonry',
  data_warning_dismissed: false,
  semantic: {
    asked: false,
    enabled: false,
    model: 'bge-small-zh-v1.5',
    modelVersion: 'int8-v1',
    tagWeight: 0.5,
    minCosine: 0.35,
    chunkChars: 420,
    chunkOverlap: 60,
    searchVersion: 2,
  },
};
const THUMB_SIZES = { medium: 500, low: 300 };
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']);
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL UNIQUE,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  favorite INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tag_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  is_system INTEGER NOT NULL DEFAULT 0,
  is_draft INTEGER NOT NULL DEFAULT 0,
  category_id INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (category_id) REFERENCES tag_categories(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS image_tags (
  image_id INTEGER NOT NULL,
  tag_id INTEGER NOT NULL,
  PRIMARY KEY (image_id, tag_id),
  FOREIGN KEY (image_id) REFERENCES images(id) ON DELETE CASCADE,
  FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS import_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  backup_name TEXT NOT NULL DEFAULT '',
  import_time TEXT NOT NULL,
  added_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0
);
`;

let SQL = null;
let db = null;
let idb = null;
let config = { ...DEFAULT_CONFIG };
const state = {
  records: [],
  checked: [],
  activeFilter: 'all',
  collapsedCats: new Set(),
  viewMode: 'small',
  batchMode: false,
  selectedIds: new Set(),
  pendingTags: [],
  search: null,
};

/* ---------- IndexedDB ---------- */
function idbReq(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function openIdb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('tuku-web', 3);
    req.onupgradeneeded = () => {
      const d = req.result;
      for (const name of ['kv', 'images', 'thumbs', 'thumbs_fit', 'semantic_vectors']) {
        if (!d.objectStoreNames.contains(name)) d.createObjectStore(name);
      }
    };
    req.onsuccess = () => { idb = req.result; resolve(); };
    req.onerror = () => reject(req.error);
  });
}
async function idbGet(store, key) {
  return idbReq(idb.transaction(store, 'readonly').objectStore(store).get(key));
}
async function idbPut(store, key, value) {
  const tx = idb.transaction(store, 'readwrite');
  tx.objectStore(store).put(value, key);
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
async function idbDel(store, key) {
  const tx = idb.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}
async function idbClear(store) {
  const tx = idb.transaction(store, 'readwrite');
  tx.objectStore(store).clear();
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}
function idbGetAllKeys(store) {
  return idbReq(idb.transaction(store, 'readonly').objectStore(store).getAllKeys());
}

/* ---------- SQL helpers ---------- */
function cleanParams(params) {
  return (params || []).map((p) => (p === undefined ? null : p));
}
function qAll(sql, params = []) {
  const st = db.prepare(sql);
  try {
    st.bind(cleanParams(params));
    const out = [];
    while (st.step()) out.push(st.getAsObject());
    return out;
  } finally {
    st.free();
  }
}
function qGet(sql, params = []) { return qAll(sql, params)[0] || null; }
function runSql(sql, params = []) { db.run(sql, cleanParams(params)); }
function lastId() {
  const r = db.exec('SELECT last_insert_rowid() AS id');
  return r.length ? r[0].values[0][0] : null;
}
let persistTimer = null;
function persistDB() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    idbPut('kv', 'db', db.export()).catch((e) => console.error('保存数据库失败', e));
  }, 120);
}
async function flushDB() {
  if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; }
  await idbPut('kv', 'db', db.export());
}

/* ---------- 建库与出厂预设 ---------- */
function ensureCategory(name, sortOrder) {
  const row = qGet('SELECT id FROM tag_categories WHERE name = ?', [name]);
  if (row) return row.id;
  runSql('INSERT INTO tag_categories (name, sort_order) VALUES (?, ?)', [name, sortOrder]);
  return lastId();
}
function seedDatabase() {
  const faceId = ensureCategory('面部朝向', 0);
  const ungroupedId = ensureCategory('未分组', 999);
  FACE_TAGS.forEach((name, i) => {
    runSql('INSERT OR IGNORE INTO tags (name, is_system, is_draft, category_id, sort_order) VALUES (?, 1, 0, ?, ?)', [name, faceId, i]);
  });
  for (const [name, sort, tags] of FACTORY_CATEGORIES) {
    const cid = ensureCategory(name, sort);
    tags.forEach((tag, i) => {
      runSql('INSERT OR IGNORE INTO tags (name, is_system, is_draft, category_id, sort_order) VALUES (?, 0, 0, ?, ?)', [tag, cid, i]);
    });
  }
  runSql("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', '5')");
  runSql("INSERT OR REPLACE INTO meta (key, value) VALUES ('factory_presets_seeded', '1')");
  void ungroupedId;
}
async function loadOrCreateDb() {
  const bytes = await idbGet('kv', 'db');
  if (bytes) {
    db = new SQL.Database(bytes);
    db.run('PRAGMA foreign_keys = ON');
    // 容错：如果是空库或极旧库，补表补预设
    db.run(SCHEMA_SQL);
    if (!qGet('SELECT COUNT(*) AS n FROM tag_categories').n) seedDatabase();
  } else {
    db = new SQL.Database();
    db.run('PRAGMA foreign_keys = ON');
    db.run(SCHEMA_SQL);
    seedDatabase();
    await idbPut('kv', 'db', db.export());
  }
}

/* ---------- 配置 ---------- */
async function loadConfigFromDb() {
  let stored = {};
  try {
    const raw = await idbGet('kv', 'config');
    if (raw) stored = JSON.parse(raw);
  } catch (e) { console.warn('读取设置失败', e); }
  config = {
    ...DEFAULT_CONFIG,
    ...stored,
    semantic: { ...DEFAULT_CONFIG.semantic, ...(stored.semantic || {}) },
  };
  if (!['system', 'dark', 'light'].includes(config.theme)) config.theme = 'system';
  if (!['medium', 'low'].includes(config.thumb_quality)) config.thumb_quality = 'medium';
  if (config.view_mode === 'large') config.view_mode = 'masonry';
  if (!['masonry', 'small', 'detail'].includes(config.view_mode)) config.view_mode = 'masonry';
  config.data_warning_dismissed = !!config.data_warning_dismissed;
  const sem = config.semantic;
  const storedSem = stored.semantic && typeof stored.semantic === 'object' ? stored.semantic : null;
  sem.asked = !!sem.asked;
  sem.enabled = !!sem.enabled;
  if (sem.model !== 'bge-small-zh-v1.5') sem.model = 'bge-small-zh-v1.5';
  if (sem.modelVersion !== 'int8-v1') sem.modelVersion = 'int8-v1';
  if (storedSem && (storedSem.searchVersion == null || Number(storedSem.searchVersion) < 2)) {
    if (Number(storedSem.minCosine) === 0.45) sem.minCosine = 0.35;
    if (Number(storedSem.tagWeight) === 0.6) sem.tagWeight = 0.5;
  }
  sem.tagWeight = Math.min(1, Math.max(0, Number.isFinite(Number(sem.tagWeight)) ? Number(sem.tagWeight) : 0.5));
  sem.minCosine = Math.min(1, Math.max(0, Number.isFinite(Number(sem.minCosine)) ? Number(sem.minCosine) : 0.35));
  sem.chunkChars = Math.min(900, Math.max(80, Number.isFinite(Number(sem.chunkChars)) ? Number(sem.chunkChars) : 420));
  sem.chunkOverlap = Math.min(300, Math.max(0, Number.isFinite(Number(sem.chunkOverlap)) ? Number(sem.chunkOverlap) : 60));
  sem.searchVersion = 2;
  state.viewMode = config.view_mode;
}
async function saveConfig() {
  await idbPut('kv', 'config', JSON.stringify(config));
}

/* ---------- 命名与显示 ---------- */
const pad2 = (n) => String(n).padStart(2, '0');
function timestampString(d) {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
}
function shortTimestamp(d) {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
}
function parseStoredFilename(filename) {
  const m = /^(\d{8})_(\d{6})_(.+)$/.exec(filename || '');
  if (!m) return null;
  const dt = new Date(
    Number(m[1].slice(0, 4)), Number(m[1].slice(4, 6)) - 1, Number(m[1].slice(6, 8)),
    Number(m[2].slice(0, 2)), Number(m[2].slice(2, 4)), Number(m[2].slice(4, 6))
  );
  return { dateStr: m[1], timeStr: m[2], original: m[3], datetime: dt };
}
function extOf(filename) {
  const i = filename.lastIndexOf('.');
  return i > 0 ? filename.slice(i) : '';
}
function stemOf(filename) {
  const i = filename.lastIndexOf('.');
  return i > 0 ? filename.slice(0, i) : filename;
}
function displayTitle(filename) {
  const p = parseStoredFilename(filename);
  if (!p) return stemOf(filename || '未命名');
  return stemOf(p.original) || p.original;
}
function importedDisplay(filename) {
  const p = parseStoredFilename(filename);
  if (!p) return '未知';
  return `${p.dateStr.slice(0, 4)}-${p.dateStr.slice(4, 6)}-${p.dateStr.slice(6, 8)} ${p.timeStr.slice(0, 2)}:${p.timeStr.slice(2, 4)}`;
}
function thumbName(filename) { return stemOf(filename) + '.webp'; }
function sanitizeTitle(title) {
  let value = String(title || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim();
  value = value.replace(/[. ]+$/g, '');
  const ext = extOf(value).toLowerCase();
  if (IMAGE_EXTS.has(ext)) value = value.slice(0, -ext.length);
  return value.replace(/[. ]+$/g, '');
}
async function allocateFilename(originalName, when = new Date()) {
  let dt = new Date(when.getTime());
  const taken = new Set();
  for (const row of qAll('SELECT filename FROM images')) taken.add(String(row.filename).toLowerCase());
  for (const store of ['images', 'thumbs', 'thumbs_fit']) {
    for (const key of await idbGetAllKeys(store)) taken.add(String(key).toLowerCase());
  }
  for (let i = 0; i < 20000; i++) {
    const fn = `${timestampString(dt)}_${originalName}`;
    if (!taken.has(fn.toLowerCase()) && !taken.has(thumbName(fn).toLowerCase())) {
      return fn;
    }
    dt = new Date(dt.getTime() + 1000);
  }
  throw new Error('无法分配文件名');
}
async function filenameInUse(filename, { excludeId = null, excludeFilename = null } = {}) {
  const lower = String(filename).toLowerCase();
  const excludeLower = excludeFilename ? String(excludeFilename).toLowerCase() : null;
  const excludeThumbLower = excludeFilename ? thumbName(excludeFilename).toLowerCase() : null;
  if (qAll('SELECT id, filename FROM images').some((row) => row.id !== excludeId && String(row.filename).toLowerCase() === lower)) return true;
  for (const key of await idbGetAllKeys('images')) {
    const k = String(key).toLowerCase();
    if (k === excludeLower) continue;
    if (k === lower) return true;
  }
  const thumbLower = thumbName(filename).toLowerCase();
  for (const store of ['thumbs', 'thumbs_fit']) {
    for (const key of await idbGetAllKeys(store)) {
      const k = String(key).toLowerCase();
      if (k === excludeThumbLower) continue;
      if (k === thumbLower) return true;
    }
  }
  return false;
}

/* ---------- 查询 ---------- */
function getImage(id) { return qGet('SELECT * FROM images WHERE id = ?', [id]); }
function totalImages() { return qGet('SELECT COUNT(*) AS n FROM images').n; }
function listImages(filter) {
  if (filter === 'star') return qAll('SELECT * FROM images WHERE favorite = 1 ORDER BY id');
  if (filter === 'none') return qAll('SELECT i.* FROM images i LEFT JOIN image_tags it ON it.image_id = i.id WHERE it.image_id IS NULL ORDER BY i.id');
  if (filter && filter.startsWith('tag:')) {
    const name = filter.slice(4);
    return qAll('SELECT i.* FROM images i JOIN image_tags it ON it.image_id = i.id JOIN tags t ON t.id = it.tag_id WHERE t.name = ? ORDER BY i.id', [name]);
  }
  return qAll('SELECT * FROM images ORDER BY id');
}
function imageTagRows(id) {
  return qAll('SELECT t.id, t.name, t.is_system FROM image_tags it JOIN tags t ON t.id = it.tag_id WHERE it.image_id = ? ORDER BY t.is_system DESC, t.name', [id]);
}
function imageTagNames(id) { return imageTagRows(id).map((t) => t.name); }
function sidebarTree() {
  const cats = qAll("SELECT id, name FROM tag_categories ORDER BY CASE name WHEN '面部朝向' THEN 0 WHEN '未分组' THEN 2 ELSE 1 END, sort_order, name");
  return cats.map((c) => {
    const tags = c.name === '面部朝向'
      ? qAll('SELECT id, name FROM tags WHERE is_system = 1 AND category_id = ? ORDER BY sort_order, name', [c.id])
      : qAll('SELECT id, name FROM tags WHERE is_system = 0 AND IFNULL(is_draft, 0) = 0 AND category_id = ? ORDER BY sort_order, name', [c.id]);
    if (!tags.length && c.name !== '面部朝向' && c.name !== '未分组') return null;
    return { id: c.id, name: c.name, tags };
  }).filter(Boolean);
}
function listUsableTagNames() {
  return qAll('SELECT name FROM tags WHERE is_system = 1 OR IFNULL(is_draft, 0) = 0 ORDER BY name').map((r) => r.name);
}
function listSuggestTagGroups({ includeDraft = false, includeSystem = false } = {}) {
  const cats = qAll("SELECT id, name FROM tag_categories ORDER BY CASE name WHEN '面部朝向' THEN 0 WHEN '未分组' THEN 2 ELSE 1 END, sort_order, name");
  const rows = qAll('SELECT name, is_system, is_draft, category_id, sort_order FROM tags');
  const byCat = new Map();
  for (const row of rows) {
    if (!includeSystem && row.is_system) continue;
    if (!includeDraft && row.is_draft) continue;
    if (!byCat.has(row.category_id)) byCat.set(row.category_id, []);
    byCat.get(row.category_id).push(row);
  }
  return cats.map((cat) => {
    const list = byCat.get(cat.id) || [];
    const drafts = list.filter((r) => r.is_draft).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    const normal = list.filter((r) => !r.is_draft);
    const tags = [...drafts.map((r) => r.name), ...normal.map((r) => r.name)];
    return { name: cat.name, tags };
  })
    .filter((group) => group.tags.length > 0);
}
function createDraftTag(name) {
  name = String(name || '').trim();
  if (!name) return null;
  if (FACE_TAGS.includes(name)) return ensureTag(name);
  const ex = getTagByName(name);
  if (ex) {
    if (ex.is_system) return ex.id;
    if (ex.is_draft) {
      const max = qGet('SELECT IFNULL(MAX(sort_order), 0) AS m FROM tags WHERE category_id = ? AND is_draft = 1', [ex.category_id]).m;
      runSql('UPDATE tags SET sort_order = ? WHERE id = ?', [max - 1, ex.id]);
      persistDB();
      return ex.id;
    }
    return ex.id;
  }
  const cid = ungroupedCategoryId();
  const maxDraft = qGet('SELECT IFNULL(MIN(sort_order), 0) AS m FROM tags WHERE category_id = ? AND is_draft = 1', [cid]).m;
  runSql('INSERT INTO tags (name, is_system, is_draft, category_id, sort_order) VALUES (?, 0, 1, ?, ?)', [name, cid, maxDraft - 1]);
  persistDB();
  return lastId();
}
function discardUnusedDraftTags() {
  const rows = qAll('SELECT id, name FROM tags WHERE is_draft = 1 AND id NOT IN (SELECT DISTINCT tag_id FROM image_tags)');
  for (const row of rows) runSql('DELETE FROM tags WHERE id = ?', [row.id]);
  if (rows.length) persistDB();
  return rows.length;
}
function getTagByName(name) { return qGet('SELECT * FROM tags WHERE name = ?', [name]); }
function ungroupedCategoryId() {
  const c = qGet("SELECT id FROM tag_categories WHERE name = '未分组'");
  return c ? c.id : ensureCategory('未分组', 999);
}
function ensureTag(name, categoryId = null) {
  name = String(name || '').trim();
  if (!name) return null;
  const ex = getTagByName(name);
  if (ex) {
    if (ex.is_system) return ex.id;
    if (ex.is_draft) runSql('UPDATE tags SET is_draft = 0 WHERE id = ?', [ex.id]);
    return ex.id;
  }
  if (FACE_TAGS.includes(name)) {
    const cid = ensureCategory('面部朝向', 0);
    runSql('INSERT INTO tags (name, is_system, is_draft, category_id, sort_order) VALUES (?, 1, 0, ?, ?)', [name, cid, FACE_TAGS.indexOf(name)]);
    return lastId();
  }
  let cid = categoryId;
  if (cid == null) cid = ungroupedCategoryId();
  const max = qGet('SELECT IFNULL(MAX(sort_order), 0) AS m FROM tags WHERE category_id = ? AND is_system = 0', [cid]).m;
  runSql('INSERT INTO tags (name, is_system, is_draft, category_id, sort_order) VALUES (?, 0, 0, ?, ?)', [name, cid, max + 1]);
  return lastId();
}
function setImageTags(imageId, names) {
  runSql('DELETE FROM image_tags WHERE image_id = ?', [imageId]);
  const ids = new Set();
  for (const raw of names) {
    const id = ensureTag(raw);
    if (id) ids.add(id);
  }
  for (const id of ids) runSql('INSERT OR IGNORE INTO image_tags (image_id, tag_id) VALUES (?, ?)', [imageId, id]);
}

/* ---------- 图库标识与画布包元数据 ---------- */
function getLibraryId() {
  const row = qGet("SELECT value FROM meta WHERE key = 'library_id'");
  if (row && row.value) return String(row.value);
  let id = '';
  try {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') id = globalThis.crypto.randomUUID();
  } catch (e) { /* ignore */ }
  if (!id) id = 'lib-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  runSql("INSERT OR REPLACE INTO meta (key, value) VALUES ('library_id', ?)", [id]);
  persistDB();
  return id;
}
function collectLibraryMeta({ filenames = [], ids = [], allIds = false } = {}) {
  const names = [...new Set((Array.isArray(filenames) ? filenames : []).filter((x) => typeof x === 'string' && x))];
  const idNums = [...new Set((Array.isArray(ids) ? ids : []).map((n) => Number(n)).filter((n) => Number.isFinite(n)))];
  const rowMap = new Map();
  for (const name of names) {
    const r = qGet('SELECT id, filename, width, height, description, favorite FROM images WHERE filename = ?', [name]);
    if (r) rowMap.set(r.id, r);
  }
  for (const id of idNums) {
    const r = qGet('SELECT id, filename, width, height, description, favorite FROM images WHERE id = ?', [id]);
    if (r) rowMap.set(r.id, r);
  }
  const tagMap = new Map();
  const tagIds = [...rowMap.keys()];
  if (tagIds.length) {
    const ph = tagIds.map(() => '?').join(',');
    const tagRows = qAll(
      `SELECT it.image_id AS imageId, t.name AS name FROM image_tags it
       JOIN tags t ON t.id = it.tag_id
       WHERE it.image_id IN (${ph}) AND (t.is_system = 1 OR IFNULL(t.is_draft, 0) = 0)
       ORDER BY t.name`,
      tagIds
    );
    for (const tr of tagRows) {
      if (!tagMap.has(tr.imageId)) tagMap.set(tr.imageId, []);
      tagMap.get(tr.imageId).push(String(tr.name));
    }
  }
  const rows = [...rowMap.values()].map((r) => ({
    id: r.id,
    filename: r.filename,
    width: Number(r.width) || 0,
    height: Number(r.height) || 0,
    description: r.description == null ? '' : String(r.description),
    favorite: !!r.favorite,
    tags: tagMap.get(r.id) || [],
  }));
  let all = [];
  if (allIds) {
    all = qAll('SELECT id, filename FROM images ORDER BY id').map((r) => ({ id: r.id, filename: r.filename }));
  }
  return { libraryId: getLibraryId(), rows, allIds: all };
}
function applyImageMeta(imageId, meta) {
  if (!imageId || !meta || typeof meta !== 'object') return;
  const description = typeof meta.description === 'string' ? meta.description : '';
  const favorite = meta.favorite ? 1 : 0;
  runSql('UPDATE images SET description = ?, favorite = ? WHERE id = ?', [description, favorite, imageId]);
  const tags = Array.isArray(meta.tags)
    ? meta.tags.filter((t) => typeof t === 'string' && t.trim())
    : [];
  for (const tag of tags) {
    const tid = ensureTag(tag);
    if (tid) runSql('INSERT OR IGNORE INTO image_tags (image_id, tag_id) VALUES (?, ?)', [imageId, tid]);
  }
}
function addTagNamesToImages(imageIds, names) {
  const tagIds = [];
  for (const name of names) {
    const id = ensureTag(name);
    if (id) tagIds.push(id);
  }
  for (const imageId of imageIds) {
    for (const tagId of tagIds) runSql('INSERT OR IGNORE INTO image_tags (image_id, tag_id) VALUES (?, ?)', [imageId, tagId]);
  }
  persistDB();
  return tagIds;
}
function removeTagFromImages(imageIds, tagName) {
  const tag = getTagByName(tagName);
  if (!tag) return 0;
  for (const imageId of imageIds) runSql('DELETE FROM image_tags WHERE image_id = ? AND tag_id = ?', [imageId, tag.id]);
  persistDB();
  return imageIds.length;
}
function toggleFavorite(id, favorite) {
  runSql('UPDATE images SET favorite = ? WHERE id = ?', [favorite ? 1 : 0, id]);
  persistDB();
}
async function deleteImageRecords(records) {
  runSql('BEGIN');
  for (const rec of records) {
    runSql('DELETE FROM image_tags WHERE image_id = ?', [rec.id]);
    runSql('DELETE FROM images WHERE id = ?', [rec.id]);
  }
  runSql('COMMIT');
  for (const rec of records) {
    await idbDel('images', rec.filename);
    await deleteThumbFiles(rec.filename);
    revokeThumb(rec.filename);
  }
  persistDB();
}
async function deleteThumbFiles(filename) {
  await idbDel('thumbs', thumbName(filename));
  await idbDel('thumbs_fit', thumbName(filename));
}
function searchImages(tags, text) {
  const wanted = (tags || []).map((s) => s.trim()).filter(Boolean);
  const tokens = String(text || '').trim().toLowerCase().split(/[\s,，、;；]+/).filter(Boolean);
  const records = qAll('SELECT * FROM images ORDER BY id');
  if (!wanted.length && !tokens.length) return records;
  const tagMap = new Map();
  for (const row of qAll('SELECT it.image_id, t.name FROM image_tags it JOIN tags t ON t.id = it.tag_id')) {
    if (!tagMap.has(row.image_id)) tagMap.set(row.image_id, []);
    tagMap.get(row.image_id).push(row.name);
  }
  const hanSet = (s) => new Set([...s].filter((ch) => ch >= '\u4e00' && ch <= '\u9fff'));
  const prepared = new Map();
  for (const rec of records) {
    const names = tagMap.get(rec.id) || [];
    prepared.set(rec.id, {
      have: new Set(names),
      folded: names.map((n) => n.toLowerCase()),
      hans: names.map(hanSet),
    });
  }
  const tokenHans = tokens.map(hanSet);
  const ranked = [];
  for (const rec of records) {
    const p = prepared.get(rec.id);
    const matchedTags = wanted.reduce((n, name) => n + (p.have.has(name) ? 1 : 0), 0);
    const tagScore = matchedTags * 5;
    let textScore = 0;
    let allText = tokens.length === 0;
    if (tokens.length) allText = true;
    for (let ti = 0; ti < tokens.length; ti++) {
      const token = tokens[ti];
      const th = tokenHans[ti];
      let hit = 0;
      for (let i = 0; i < p.folded.length; i++) {
        const folded = p.folded[i];
        if (!folded) continue;
        if (token === folded) hit += 2;
        else if (folded.includes(token)) hit += 1;
        else if (th && p.hans[i].size && ![...th].every((ch) => !p.hans[i].has(ch))) hit += 1;
      }
      if (hit === 0) allText = false;
      else textScore += hit;
    }
    const tagOk = !wanted.length || matchedTags > 0;
    const textOk = !tokens.length || allText;
    let keep;
    if (wanted.length && tokens.length) keep = tagOk || textOk;
    else if (wanted.length) keep = tagOk;
    else keep = textOk;
    if (keep) ranked.push({ score: tagScore + textScore, id: rec.id, rec });
  }
  ranked.sort((a, b) => (b.score - a.score) || (a.id - b.id));
  return ranked.map((x) => x.rec);
}

/* ---------- 缩略图 ---------- */
const thumbCache = new Map();
let thumbPending = new Map();
function thumbSize() { return THUMB_SIZES[config.thumb_quality] || 500; }
function revokeThumb(filename) {
  for (const key of [filename, `${filename}#fit`]) {
    const item = thumbCache.get(key);
    if (item) { URL.revokeObjectURL(item.url); thumbCache.delete(key); }
  }
}
function revokeAllThumbs() {
  for (const item of thumbCache.values()) URL.revokeObjectURL(item.url);
  thumbCache.clear();
}
async function loadBitmap(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob);
      return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close && bmp.close() };
    } catch (e) { /* fallback */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法读取图片'));
      el.src = url;
    });
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}
async function imageSize(blob) {
  const bmp = await loadBitmap(blob);
  const size = { width: bmp.w, height: bmp.h };
  bmp.close();
  return size;
}
async function makeThumb(blob, fit = false) {
  const size = thumbSize();
  const bmp = await loadBitmap(blob);
  const canvas = document.createElement('canvas');
  if (fit) {
    const scale = Math.min(1, size / Math.max(bmp.w, bmp.h));
    canvas.width = Math.max(1, Math.round(bmp.w * scale));
    canvas.height = Math.max(1, Math.round(bmp.h * scale));
  } else {
    canvas.width = size;
    canvas.height = size;
  }
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  if (fit) {
    ctx.drawImage(bmp.src, 0, 0, canvas.width, canvas.height);
  } else {
    const side = Math.min(bmp.w, bmp.h);
    const sx = Math.floor((bmp.w - side) / 2);
    const sy = Math.floor((bmp.h - side) / 2);
    ctx.drawImage(bmp.src, sx, sy, side, side, 0, 0, size, size);
  }
  bmp.close();
  const out = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.8));
  if (!out) throw new Error('浏览器不支持生成缩略图');
  return out;
}
async function getThumbUrl(filename, fit = false) {
  const cacheKey = fit ? `${filename}#fit` : filename;
  if (thumbCache.has(cacheKey)) return thumbCache.get(cacheKey).url;
  if (thumbPending.has(cacheKey)) return thumbPending.get(cacheKey);
  const promise = (async () => {
    const key = thumbName(filename);
    const store = fit ? 'thumbs_fit' : 'thumbs';
    let blob = await idbGet(store, key);
    if (!blob) {
      const image = await idbGet('images', filename);
      if (!image) return null;
      blob = await makeThumb(image, fit);
      await idbPut(store, key, blob);
    }
    const url = URL.createObjectURL(blob);
    thumbCache.set(cacheKey, { url, blob });
    return url;
  })();
  thumbPending.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    thumbPending.delete(cacheKey);
  }
}
async function clearThumbs() {
  await idbClear('thumbs');
  await idbClear('thumbs_fit');
  revokeAllThumbs();
}

/* ---------- 简易 ZIP 兼容导出（在 app.js 中调用） ---------- */
function currentConfigForExport() {
  return {
    theme: config.theme,
    thumb_quality: config.thumb_quality,
    view_mode: config.view_mode === 'masonry' ? 'large' : (['small', 'detail'].includes(config.view_mode) ? config.view_mode : 'large'),
    web_view_mode: config.view_mode,
    semantic: config.semantic,
    data_warning_dismissed: config.data_warning_dismissed,
    images_dir: '',
    images_dir_resync: false,
  };
}
