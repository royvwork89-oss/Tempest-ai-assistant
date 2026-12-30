'use strict';

// Prueba apagada (folderRerank): reordena los candidatos de una carpeta con un reranker en CPU.
// Ante cualquier fallo devuelve el orden que recibió.

const fs = require('fs');
const path = require('path');

const MODEL_FILE = 'bge-reranker-v2-m3-Q8_0.gguf';
const CANDIDATES = 20;
const IDLE_MS = 5 * 60 * 1000;

let _overrides = null;
let _opened = null;
let _idleTimer = null;

function _deps() {
  return {
    llama: () => require('../localai/llama.provider').ensureLlama(),
    modelPath: () => path.join(path.dirname(require('../localai/models.catalog').resolveCatalogPath('bge-m3-Q8_0.gguf')), MODEL_FILE),
    ...(_overrides || {})
  };
}

function setDeps(overrides) {
  _overrides = overrides || null;
  _opened = null;
}

async function _open(d) {
  const modelPath = d.modelPath();
  if (!fs.existsSync(modelPath)) throw new Error('Falta el modelo del reranker.');
  const llama = await d.llama();
  const model = await llama.loadModel({ modelPath, gpuLayers: 0 });
  const context = await model.createRankingContext({ contextSize: 2048 });
  return { context, close: async () => { await context.dispose(); await model.dispose(); } };
}

async function release() {
  clearTimeout(_idleTimer);
  const current = _opened;
  _opened = null;
  if (current) await current.then((o) => o.close()).catch(() => {});
}

/** Los primeros CANDIDATES por puntaje, seguidos del resto sin tocar. */
async function rerank({ question, items, textOf }) {
  if (!items || items.length < 2) return items || [];
  const head = items.slice(0, CANDIDATES);
  try {
    clearTimeout(_idleTimer);
    if (!_opened) {
      const d = _deps();
      _opened = d.open ? d.open() : _open(d);
      _opened.catch(() => { _opened = null; });
    }
    const { context } = await _opened;
    const scores = await context.rankAll(question, head.map(textOf));
    _idleTimer = setTimeout(() => { release(); }, IDLE_MS);
    _idleTimer.unref?.();
    const ordered = head.map((item, i) => ({ item, score: scores[i] })).sort((a, b) => b.score - a.score).map((r) => r.item);
    return [...ordered, ...items.slice(CANDIDATES)];
  } catch (err) {
    console.warn('[folder.rerank] No se pudo reordenar:', err.message);
    return items;
  }
}

module.exports = { rerank, release, setDeps, CANDIDATES };
