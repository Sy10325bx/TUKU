/* 涂库网页版 · 混合搜索：精确标签匹配 + 标签/描述语义匹配 */
'use strict';

function semanticNormalizeText(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}
function semanticChunkText(text, chunkChars, overlap) {
  const source = semanticNormalizeText(text);
  if (!source) return [];
  const size = Math.max(40, Number(chunkChars) || 420);
  const ov = Math.max(0, Math.min(size - 1, Number(overlap) || 60));
  if (source.length <= size) return [source];
  const chunks = [];
  let start = 0;
  while (start < source.length) {
    let end = Math.min(source.length, start + size);
    if (end < source.length) {
      const from = Math.max(start, end - Math.min(90, size));
      const windowText = source.slice(from, end);
      const matches = [...windowText.matchAll(/[。！？!?；;\n]/g)];
      if (matches.length) {
        const last = matches[matches.length - 1];
        end = from + last.index + 1;
      }
    }
    if (end <= start) end = Math.min(source.length, start + size);
    chunks.push(source.slice(start, end).trim());
    if (end >= source.length) break;
    start = Math.max(start + 1, end - ov);
  }
  return chunks.filter(Boolean);
}
function semanticVectorKey(text) {
  return `${config.semantic.model}:${config.semantic.modelVersion}\u0000${text}`;
}
function semanticDot(a, b) {
  let sum = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) sum += a[i] * b[i];
  return sum;
}
function semanticKeywordScore(text, query) {
  const description = semanticNormalizeText(text).toLowerCase();
  const q = semanticNormalizeText(query).toLowerCase();
  if (!description || !q) return 0;
  const tokens = q.split(/[\s,，、;；]+/).filter(Boolean);
  if (!tokens.length) return 0;
  let hits = 0;
  for (const token of tokens) {
    if (description.includes(token)) { hits++; continue; }
    const han = [...new Set([...token].filter((ch) => /[\u4e00-\u9fff]/.test(ch)))];
    if (han.length && han.some((ch) => description.includes(ch))) hits++;
  }
  return hits === tokens.length ? hits / tokens.length : 0;
}
function semanticKeywordScores(images, tagMap, query) {
  const map = new Map();
  for (const rec of images) {
    const parts = [];
    for (const name of tagMap.get(rec.id) || []) parts.push(name);
    if (rec.description) parts.push(rec.description);
    if (!parts.length) continue;
    const score = semanticKeywordScore(parts.join(' '), query);
    if (score > 0) map.set(rec.id, score);
  }
  return map;
}
async function semanticTextScores(images, tagMap, query, onProgress) {
  const chunkChars = config.semantic.chunkChars;
  const overlap = config.semantic.chunkOverlap;
  const threshold = config.semantic.minCosine;
  const documents = new Map();
  const unique = new Map();
  for (const rec of images) {
    const texts = new Set();
    for (const name of tagMap.get(rec.id) || []) {
      const tagText = semanticNormalizeText(name);
      if (tagText) texts.add(tagText);
    }
    const text = semanticNormalizeText(rec.description);
    if (text) {
      for (const chunk of semanticChunkText(text, chunkChars, overlap)) texts.add(chunk);
    }
    if (!texts.size) continue;
    const list = [...texts];
    documents.set(rec.id, list);
    for (const item of list) if (!unique.has(item)) unique.set(item, null);
  }
  const chunkList = [...unique.keys()];
  let done = 0;
  const total = chunkList.length + 1;
  for (const chunk of chunkList) {
    const key = semanticVectorKey(chunk);
    const cached = await idbGet('semantic_vectors', key);
    if (cached && cached.length) {
      unique.set(chunk, cached);
      done++;
    }
  }
  const missing = chunkList.filter((chunk) => !unique.get(chunk));
  const notify = (stage, count) => {
    if (onProgress) onProgress({ stage, done: Math.min(total, count), total });
  };
  notify('reading', done);
  const batchSize = 8;
  for (let i = 0; i < missing.length; i += batchSize) {
    const batch = missing.slice(i, i + batchSize);
    const vectors = await semanticEmbed(batch, (batchDone) => {
      notify('embedding', done + batchDone);
    });
    for (let j = 0; j < batch.length; j++) {
      const chunk = batch[j];
      const vector = vectors[j];
      unique.set(chunk, vector);
      await idbPut('semantic_vectors', semanticVectorKey(chunk), vector);
    }
    done += batch.length;
    notify('embedding', done);
  }
  const queryPrefix = typeof SEMANTIC_QUERY_PREFIX === 'string' ? SEMANTIC_QUERY_PREFIX : '';
  const queryVector = (await semanticEmbed([queryPrefix + query], (queryDone, queryTotal) => {
    notify('query', done + queryDone);
  }))[0];
  done = chunkList.length;
  notify('scoring', done);
  const scores = new Map();
  for (const [imageId, chunks] of documents) {
    let best = 0;
    for (const chunk of chunks) {
      const vector = unique.get(chunk);
      if (!vector) continue;
      const cosine = semanticDot(queryVector, vector);
      if (cosine > best) best = cosine;
    }
    if (best >= threshold) {
      const normalized = (best - threshold) / Math.max(1e-6, 1 - threshold);
      scores.set(imageId, Math.min(1, Math.max(0, normalized)));
    }
  }
  if (onProgress) onProgress({ stage: 'done', done: total, total });
  return scores;
}
async function searchImagesSemantic(options = {}) {
  const wantedTags = (options.tags || []).map((t) => String(t).trim()).filter(Boolean);
  const query = semanticNormalizeText(options.query);
  const images = qAll('SELECT * FROM images ORDER BY id');
  const tagMap = new Map();
  for (const row of qAll('SELECT it.image_id, t.name FROM image_tags it JOIN tags t ON t.id = it.tag_id')) {
    if (!tagMap.has(row.image_id)) tagMap.set(row.image_id, new Set());
    tagMap.get(row.image_id).add(row.name);
  }
  const tagActive = wantedTags.length > 0;
  const semanticActive = !!query;
  if (!tagActive && !semanticActive) return images;
  const tagScores = new Map();
  if (tagActive) {
    for (const rec of images) {
      const names = tagMap.get(rec.id) || new Set();
      let matched = 0;
      for (const name of wantedTags) if (names.has(name)) matched++;
      if (matched) tagScores.set(rec.id, matched / wantedTags.length);
    }
  }
  let semanticScores = new Map();
  let usedFallback = false;
  if (semanticActive) {
    if (semanticIsUsable()) {
      try {
        semanticScores = await semanticTextScores(images, tagMap, query, options.onProgress);
      } catch (e) {
        console.warn('语义搜索失败，回退关键词', e);
        usedFallback = true;
        semanticScores = semanticKeywordScores(images, tagMap, query);
      }
    } else {
      usedFallback = true;
      semanticScores = semanticKeywordScores(images, tagMap, query);
    }
  }
  if (options.onProgress) options.onProgress({ stage: usedFallback ? 'keyword' : 'done' });
  const weight = Math.min(1, Math.max(0, Number(config.semantic.tagWeight) || 0));
  const ranked = [];
  for (const rec of images) {
    const tagScore = tagActive ? (tagScores.get(rec.id) || 0) : 0;
    const semanticScore = semanticActive ? (semanticScores.get(rec.id) || 0) : 0;
    let include;
    if (tagActive && semanticActive) include = tagScore > 0 || semanticScore > 0;
    else if (tagActive) include = tagScore > 0;
    else include = semanticScore > 0;
    if (!include) continue;
    let score;
    if (tagActive && semanticActive) score = weight * tagScore + (1 - weight) * semanticScore;
    else score = tagActive ? tagScore : semanticScore;
    ranked.push({ rec, score, tagScore, semanticScore, id: rec.id });
  }
  ranked.sort((a, b) => (b.score - a.score) || (b.tagScore - a.tagScore) || (a.id - b.id));
  return ranked.map((item) => item.rec);
}
