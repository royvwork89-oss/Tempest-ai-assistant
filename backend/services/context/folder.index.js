'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const retriever = require('../chatdocs/chat-docs.retriever');
const folderMap = require('./folder.map');

const HEAD_CHARS = 1500;
const MAX_SEMANTIC = 3;
const MAX_LEXICAL = 2;
const MAX_MEANING_FRAGMENTS = 3;
const MAX_INDEXED_FRAGMENTS = 300;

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

// Cuando ninguna palabra coincide, los fragmentos se eligen por significado.
async function rankFragments({ projectDataPath, blocks, question = '', config, embedder }) {
  if (!blocks || blocks.length === 0 || retriever.rankChunks([], question).queryTerms.length === 0) return [];
  try {
    const search = config === undefined ? activeConfig() : config;
    const modelId = search?.enabled ? search.model?.modelId : null;
    if (!modelId) return [];
    const docEmbedder = embedder || require('../chatdocs/doc.embedder');
    if (!docEmbedder.isAvailable(modelId)) return [];

    const fragments = blocks.flatMap((b) => retriever.splitIntoChunks(b.content)
      .map((c) => ({ relPath: b.relPath, start: c.start, end: c.end, key: `${b.relPath}#${c.start}`, text: c.text })));
    if (fragments.length < 2 || fragments.length > MAX_INDEXED_FRAGMENTS) return [];
    const items = fragments.map((f) => ({ key: f.key, text: f.text, hash: crypto.createHash('sha256').update(f.text).digest('hex') }));
    const filePath = path.join(projectDataPath, 'context', 'linkedFolder.fragments.json');
    const found = await docEmbedder.rankTexts({ items, cache: readCache(filePath), query: question, modelId });
    if (!found) return [];
    if (found.indexed) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(found.cache));
    }
    const byKey = new Map(fragments.map((f) => [f.key, f]));
    return found.order.slice(0, MAX_MEANING_FRAGMENTS).map((key) => byKey.get(key));
  } catch (err) {
    console.warn('[folder.index] No se pudieron elegir fragmentos:', err.message);
    return [];
  }
}

module.exports = { preselect, rankFragments };
