/* 涂库网页版 · 语义向量 Worker（标签 + 描述）
 * 仅在启用语义搜索后加载；模型文件从 Cache Storage 读取，不访问外网。
 */
import * as ort from '../../vendor/semantic/ort.wasm.min.mjs';
import { Tokenizer } from '../../vendor/semantic/tokenizers.min.mjs';

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('../../vendor/semantic/', import.meta.url).href;
ort.env.logLevel = 'error';

const MODEL_CACHE = 'tuku-semantic-model-v1';
const MAX_LENGTH = 512;

let tokenizer = null;
let session = null;
let modelBase = null;

async function readCached(url, kind) {
  const cache = await caches.open(MODEL_CACHE);
  const response = await cache.match(url);
  if (!response) throw new Error('数据缺失：' + url);
  return kind === 'json' ? response.json() : response.arrayBuffer();
}

async function init(msg) {
  if (session && tokenizer) {
    postMessage({ type: 'ready', id: msg.id });
    return;
  }
  modelBase = msg.modelBase;
  if (!modelBase.endsWith('/')) modelBase += '/';
  const tokenizerConfig = await readCached(new URL('tokenizer_config.json', modelBase).href, 'json');
  const tokenizerJson = await readCached(new URL('tokenizer.json', modelBase).href, 'json');
  tokenizer = new Tokenizer(tokenizerJson, tokenizerConfig);
  const modelBytes = new Uint8Array(await readCached(new URL('onnx/model_quantized.onnx', modelBase).href, 'binary'));
  session = await ort.InferenceSession.create(modelBytes, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  postMessage({ type: 'ready', id: msg.id });
}

async function embedOne(text) {
  const encoded = tokenizer.encode(String(text || ''));
  let ids = encoded.ids;
  let mask = encoded.attention_mask || ids.map(() => 1);
  if (ids.length > MAX_LENGTH) {
    ids = ids.slice(0, MAX_LENGTH);
    mask = mask.slice(0, MAX_LENGTH);
  }
  const n = ids.length;
  if (!n) return new Float32Array(512);
  const feeds = {
    input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, (v) => BigInt(v)), [1, n]),
    attention_mask: new ort.Tensor('int64', BigInt64Array.from(mask, (v) => BigInt(v)), [1, n]),
    token_type_ids: new ort.Tensor('int64', new BigInt64Array(n), [1, n]),
  };
  const output = await session.run(feeds);
  const tensor = output.last_hidden_state || output.sentence_embedding || output[Object.keys(output)[0]];
  const dim = tensor.dims.length >= 3 ? tensor.dims[tensor.dims.length - 1] : (tensor.dims[1] || 512);
  const data = tensor.data;
  const vec = new Float32Array(dim);
  const offset = tensor.dims.length >= 3 ? 0 : 0;
  for (let i = 0; i < dim; i++) vec[i] = data[offset + i];
  let norm = 0;
  for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < vec.length; i++) vec[i] /= norm;
  return vec;
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  try {
    if (msg.type === 'init') {
      await init(msg);
    } else if (msg.type === 'embed') {
      const texts = Array.isArray(msg.texts) ? msg.texts : [];
      const vectors = [];
      for (let i = 0; i < texts.length; i++) {
        vectors.push(await embedOne(texts[i]));
        if (msg.id != null) {
          self.postMessage({ type: 'progress', id: msg.id, done: i + 1, total: texts.length });
        }
      }
      self.postMessage({ type: 'embedded', id: msg.id, vectors }, vectors.map((v) => v.buffer));
    }
  } catch (e) {
    console.error('semantic worker', e);
    self.postMessage({ type: 'error', id: msg.id, message: e && e.message ? e.message : String(e) });
  }
};
