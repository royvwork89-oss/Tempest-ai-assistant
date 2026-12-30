'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const retriever = require('../chatdocs/chat-docs.retriever');
const folderMap = require('./folder.map');
const store = require('./fragment.store');
const indexer = require('./folder.indexer');

const HEAD_CHARS = 1500;
const MAX_SEMANTIC = 3;
const MAX_LEXICAL = 2;
const MAX_MEANING_FRAGMENTS = 4;
const MAX_INDEXED_FRAGMENTS = 20000;
const MAX_INLINE_FRAGMENTS = 60;
const FRAGMENT_CHARS = 400;
const AROUND_CHARS = 300;

const cachePath = (projectDataPath) => path.join(projectDataPath, 'context', 'linkedFolder.vectors.json');

function readCache(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function activeConfig() {
  return require('../profiles/profile.service').getActiveProfile()?.functions?.docSearch;
}

async function preselect({ projectDataPath, blocks, question = '', config, embedder }) {
  if (!blocks || blocks.length < 2) return [];
  const entries = blocks.map((b) => ({ relPath: b.relPath, description: b.description || '', content: b.content }));
  if (retriever.isGlobalQuestion(question) || folderMap.inventory(question, entries)) return [];
  if (retriever.rankChunks([], question).queryTerms.length === 0) return [];

  try {
    const search = config === undefined ? activeConfig() : config;
    const modelId = search?.enabled ? search.model?.modelId : null;
    if (!modelId) return [];
    const docEmbedder = embedder || require('../chatdocs/doc.embedder');
    if (!docEmbedder.isAvailable(modelId)) return [];

    const items = entries.map((e) => {
      const text = `${e.relPath}\n${e.description}\n${e.content.slice(0, HEAD_CHARS)}`;
      return { key: e.relPath, text, hash: crypto.createHash('sha256').update(text).digest('hex') };
    });
    const filePath = cachePath(projectDataPath);
    const found = await docEmbedder.rankTexts({ items, cache: readCache(filePath), query: question, modelId });
    if (!found) return [];
    if (found.indexed) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(found.cache));
    }
    const threshold = search.params?.threshold?.value ?? 0.45;
    console.log(`[folder.index] parecido=${found.top.toFixed(3)} corte=${threshold} indexados=${found.indexed}`);
    if (found.top < threshold) return [];
    const lexical = folderMap.locate(entries, question).slice(0, MAX_LEXICAL).map((e) => e.relPath);
    return [...new Set([...found.order.slice(0, MAX_SEMANTIC), ...lexical])];
  } catch (err) {
    console.warn('[folder.index] No se pudo ubicar por significado:', err.message);
    return [];
  }
}

const unit = (vector) => {
  const norm = Math.hypot(...vector) || 1;
  return Float32Array.from(vector, (x) => x / norm);
};

// Trozos cortos, cortados en fin de oración o de línea: en uno largo el dato se diluye.
function fragmentsOf(blocks) {
  const out = [];
  for (const block of blocks) {
    let start = 0;
    let end = 0;
    const push = () => {
      const text = block.content.slice(start, end);
      if (text.trim()) {
        const hash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 32);
        out.push({ relPath: block.relPath, start, end, text, hash, length: block.content.length, mtimeMs: block.mtimeMs || 0 });
      }
      start = end;
    };
    for (const [piece] of block.content.matchAll(/[^.!?\n]*(?:[.!?]+|\n+)\s*|[^.!?\n]+$|[.!?\n]+/g)) {
      if (end > start && end - start + piece.length > FRAGMENT_CHARS) push();
      end += piece.length;
      while (end - start > FRAGMENT_CHARS) {
        const rest = end;
        end = start + FRAGMENT_CHARS;
        push();
        end = rest;
      }
    }
    push();
  }
  return out;
}

// Los largos conservan el contexto que un trozo corto pierde; se buscan los dos.
function bothSizes(blocks) {
  const large = blocks.flatMap((block) => retriever.splitIntoChunks(block.content).map((c) => ({
    relPath: block.relPath, start: c.start, end: c.end, text: c.text, big: true,
    hash: crypto.createHash('sha256').update(c.text).digest('hex').slice(0, 32),
    length: block.content.length, mtimeMs: block.mtimeMs || 0,
  })));
  return [...fragmentsOf(blocks), ...large];
}

// Lo más reciente primero; cada texto una sola vez.
function uniqueNewest(fragments) {
  const seen = new Set();
  return fragments.slice().sort((a, b) => b.mtimeMs - a.mtimeMs)
    .filter((f) => !seen.has(f.hash) && seen.add(f.hash))
    .slice(0, MAX_INDEXED_FRAGMENTS);
}

function searchModel({ config, embedder }) {
  const search = config === undefined ? activeConfig() : config;
  const modelId = search?.enabled ? search.model?.modelId : null;
  if (!modelId) return null;
  const docEmbedder = embedder || require('../chatdocs/doc.embedder');
  if (!docEmbedder.isAvailable(modelId)) return null;
  return { modelId, docEmbedder, model: docEmbedder.describeModel(modelId) };
}

/** Deja preparado el proyecto completo: borra lo que sobra e indexa en segundo plano lo que falta. */
function prepare({ projectDataPath, blocks, config, embedder, busy }) {
  try {
    const all = uniqueNewest(bothSizes(blocks || []));
    store.prune(projectDataPath, new Set(all.map((f) => f.hash)));
    fs.rmSync(path.join(projectDataPath, 'context', 'linkedFolder.fragments.json'), { force: true });
    const search = searchModel({ config, embedder });
    if (!search) return null;
    const known = store.load(projectDataPath, search.model);
    const missing = all.filter((f) => !known.has(f.hash));
    if (missing.length === 0) return null;
    return indexer.start({ projectDataPath, total: all.length, missing, modelId: search.modelId, model: search.model, embedder: search.docEmbedder, busy });
  } catch (err) {
    console.warn('[folder.index] No se pudo preparar la búsqueda:', err.message);
    return null;
  }
}

// Cuando ninguna palabra coincide, los fragmentos se eligen por significado.
async function rankFragments({ projectDataPath, blocks, question = '', config, embedder, busy, limit = MAX_MEANING_FRAGMENTS, maxInline = MAX_INLINE_FRAGMENTS }) {
  if (!blocks || blocks.length === 0 || retriever.rankChunks([], question).queryTerms.length === 0) return [];
  try {
    const search = searchModel({ config, embedder });
    if (!search) return [];
    const { modelId, model, docEmbedder } = search;
    const fragments = bothSizes(blocks);
    if (fragmentsOf(blocks).length < 2) return [];
    let known = store.load(projectDataPath, model);
    const all = uniqueNewest(fragments);
    const missing = all.filter((f) => !known.has(f.hash));
    if (missing.length > maxInline) {
      indexer.start({ projectDataPath, total: all.length, missing, modelId, model, embedder: docEmbedder, busy });
    } else if (missing.length > 0 && !indexer.isIndexing(projectDataPath)) {
      const vectors = await docEmbedder.indexTexts({ texts: missing.map((f) => f.text), modelId });
      if (vectors) store.add(projectDataPath, model, missing.map((f, i) => [f.hash, vectors[i]]));
      known = store.load(projectDataPath, model);
    }
    const ready = fragments.filter((f) => known.has(f.hash));
    if (ready.length === 0) return [];
    const wanted = unit(await docEmbedder.embedQuery({ text: question, modelId }));
    const score = (f) => known.get(f.hash).reduce((sum, x, i) => sum + x * wanted[i], 0);
    const ranked = ready.map((f) => ({ f, score: score(f) })).sort((a, b) => b.score - a.score);
    const range = (f) => {
      const around = f.big ? 0 : AROUND_CHARS;
      return { relPath: f.relPath, start: Math.max(f.start - around, 0), end: Math.min(f.end + around, f.length) };
    };
    const [short, long] = [false, true].map((big) => ranked.filter((r) => !!r.f.big === big).map((r) => range(r.f)));
    const chosen = [];
    for (const r of short.flatMap((s, i) => [s, long[i]])) {
      if (chosen.length >= limit) break;
      if (r && !chosen.some((c) => c.relPath === r.relPath && c.start <= r.start && r.end <= c.end)) chosen.push(r);
    }
    return chosen;
  } catch (err) {
    console.warn('[folder.index] No se pudieron elegir fragmentos:', err.message);
    return [];
  }
}

module.exports = { preselect, rankFragments, prepare, fragmentsOf, bothSizes, searchModel };
