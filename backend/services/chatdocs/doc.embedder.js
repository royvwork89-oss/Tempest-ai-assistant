'use strict';

// Búsqueda por significado en un documento del chat. Indexa en GPU tomando el
// turno del modelo de chat y consulta sin capas en GPU para no descargarlo.
// Cualquier fallo devuelve null y el llamador sigue con BM25.

const fs = require('fs');
const path = require('path');
const retriever = require('./chat-docs.retriever');
const vectors = require('./chat-docs.vectors');

const QUERY_IDLE_MS = 5 * 60 * 1000;

let _overrides = null;
let _query = null;
let _idleTimer = null;

function _deps() {
  return {
    llama: () => require('../localai/llama.provider').ensureLlama(),
    modelPath: (modelId) => require('../localai/models.catalog').resolveCatalogPath(modelId),
    residency: require('../engine/gpu.residency'),
    ...(_overrides || {})
  };
}

function setDeps(overrides) {
  _overrides = overrides || null;
}

async function _open(llama, modelPath, options) {
  const model = await llama.loadModel({ modelPath, ...options });
  try {
    const context = await model.createEmbeddingContext();
    return {
      modelPath,
      embed: async (text) => Array.from((await context.getEmbeddingFor(text)).vector),
      close: async () => {
        await context.dispose();
        await model.dispose();
      }
    };
  } catch (err) {
    await model.dispose();
    throw err;
  }
}

async function release() {
  clearTimeout(_idleTimer);
  const current = _query;
  _query = null;
  if (current) await (await current).close().catch(() => {});
}

async function _queryModel(d, modelPath) {
  clearTimeout(_idleTimer);
  if (_query && (await _query).modelPath !== modelPath) await release();
  if (!_query) {
    _query = d.llama().then((llama) => _open(llama, modelPath, { gpuLayers: 0 }));
    _query.catch(() => { _query = null; });
  }
  const opened = await _query;
  _idleTimer = setTimeout(() => { release(); }, QUERY_IDLE_MS);
  _idleTimer.unref?.();
  return opened;
}

async function _index(d, modelPath, chunks, signal) {
  const outcome = await d.residency.runEmbedTask(async () => {
    const llama = await d.llama();
    if (!llama.gpu) return null;
    const opened = await _open(llama, modelPath, {});
    try {
      const result = [];
      for (const chunk of chunks) {
        if (signal?.aborted) return null;
        result.push(await opened.embed(chunk.text));
      }
      return result;
    } finally {
      await opened.close();
    }
  }, { signal });
  return outcome.ran ? outcome.result : null;
}

function describeModel(modelId) {
  const modelPath = _deps().modelPath(modelId);
  return `${path.basename(modelPath)}:${fs.statSync(modelPath).size}`;
}

/** Vectores normalizados de varios textos, o null si no se pudo (GPU ocupada o sin GPU). */
async function indexTexts({ texts, modelId, signal }) {
  const d = _deps();
  try {
    const found = await _index(d, d.modelPath(modelId), texts.map((text) => ({ text })), signal);
    return found && found.map((v) => {
      const norm = Math.hypot(...v) || 1;
      return Float32Array.from(v, (x) => x / norm);
    });
  } catch (err) {
    console.warn('[doc.embedder] No se pudo indexar:', err.message);
    return null;
  }
}

async function embedQuery({ text, modelId }) {
  const d = _deps();
  return (await _queryModel(d, d.modelPath(modelId))).embed(text);
}

function cosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

// Alterna las dos listas, la primera manda; sin repetidos.
function interleave(first, second) {
  const length = Math.max(first.length, second.length);
  const mixed = Array.from({ length }, (_, i) => [first[i], second[i]]).flat();
  return [...new Set(mixed.filter((x) => x !== undefined))];
}

function isAvailable(modelId) {
  try {
    const modelPath = _deps().modelPath(modelId);
    return !!modelPath && fs.existsSync(modelPath);
  } catch {
    return false;
  }
}

/**
 * @returns {Promise<null|{order:number[], top:number, lexical:boolean, indexed:boolean}>}
 *   order: fragmentos para externalOrder; top: parecido del mejor; lexical: BM25
 *   encontró alguna palabra; indexed: hubo que indexar en este turno.
 */
async function search({ dirInfo, docId, text, query, modelId, signal }) {
  const d = _deps();
  try {
    const modelPath = modelId && d.modelPath(modelId);
    if (!modelPath || !fs.existsSync(modelPath)) return null;
    const chunks = retriever.splitIntoChunks(text);
    if (chunks.length < 2) return null;

    const meta = vectors.describe({ text, chunks, modelPath });
    let index = vectors.load(dirInfo, docId, meta);
    let indexed = false;
    if (!index) {
      index = await _index(d, modelPath, chunks, signal);
      if (!index) return null;
      indexed = true;
      vectors.save(dirInfo, docId, meta, index);
    }

    const wanted = await (await _queryModel(d, modelPath)).embed(query);
    const scored = index.map((v, i) => ({ i, score: cosine(wanted, v) })).sort((a, b) => b.score - a.score);
    const bm25 = retriever.rankChunks(chunks, query).ranked.map((r) => r.index);
    return {
      order: interleave(scored.map((s) => s.i), bm25),
      top: scored[0].score,
      lexical: bm25.length > 0,
      indexed
    };
  } catch (err) {
    console.warn('[doc.embedder] No se pudo buscar por significado:', err.message);
    return null;
  }
}

async function rankTexts({ items, cache, query, modelId, signal }) {
  const d = _deps();
  try {
    const modelPath = modelId && d.modelPath(modelId);
    if (!modelPath || !fs.existsSync(modelPath) || items.length === 0) return null;
    const model = `${path.basename(modelPath)}:${fs.statSync(modelPath).size}`;
    const known = cache?.model === model ? cache.files : {};
    const missing = items.filter((item) => known[item.key]?.hash !== item.hash);
    let fresh = [];
    if (missing.length > 0) {
      fresh = await _index(d, modelPath, missing, signal);
      if (!fresh) return null;
    }
    const added = new Map(missing.map((item, i) => [item.key, fresh[i]]));
    const files = Object.fromEntries(items.map((item) => [item.key, { hash: item.hash, vector: added.get(item.key) || known[item.key].vector }]));

    const wanted = await (await _queryModel(d, modelPath)).embed(query);
    const scored = items.map((item) => ({ key: item.key, score: cosine(wanted, files[item.key].vector) })).sort((a, b) => b.score - a.score);
    return { order: scored.map((s) => s.key), top: scored[0].score, indexed: missing.length > 0, cache: { model, files } };
  } catch (err) {
    console.warn('[doc.embedder] No se pudo ordenar por significado:', err.message);
    return null;
  }
}

module.exports = { search, rankTexts, indexTexts, embedQuery, describeModel, isAvailable, release, setDeps, interleave };
