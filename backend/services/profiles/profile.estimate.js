'use strict';

const fs = require('fs');
const { isNetworkPath } = require('../../utils/pathSegment');

const YELLOW_FROM = 0.8;
const RED_FROM = 1.0;

function levelFor(ratio) {
  if (ratio > RED_FROM) return 'red';
  if (ratio > YELLOW_FROM) return 'yellow';
  return 'green';
}

function _modelPath(fn) {
  if (fn.model && fn.model.path) return isNetworkPath(fn.model.path) ? null : fn.model.path;
  if (fn.model && fn.model.modelId) {
    const { resolveModelPath, getKnownModelIds } = require('../localai.service');
    if (getKnownModelIds().includes(fn.model.modelId)) return resolveModelPath(fn.model.modelId);
  }
  return null;
}

function _paramValue(fn, name, fallback) {
  const p = fn.params && fn.params[name];
  return p && typeof p.value === 'number' ? p.value : fallback;
}

const EMBEDDINGS_RESERVE_BYTES = Math.round(0.3 * 1024 ** 3);

function _mmprojBytes(fn) {
  try {
    return fn.mmprojPath && !isNetworkPath(fn.mmprojPath) && fs.existsSync(fn.mmprojPath) ? fs.statSync(fn.mmprojPath).size : 0;
  } catch { return 0; }
}

// Asesoría de VRAM. En serie (parallel apagado) el perfil carga una función a la
// vez, así que cuenta la mayor contra la VRAM libre + la del modelo cargado, que
// se liberará al cambiar. En paralelo conviven el modelo de chat mayor (General o
// Código), Visión y los embeddings: la suma se compara con la VRAM total.
async function estimateFunctions(functions, { engine, parallel = false }) {
  const hw = await engine.detectHardware();
  const loaded = engine.getLoadedModelInfo();
  const freeVramBytes = typeof hw.vramFree === 'number' ? hw.vramFree : null;
  const availableVramBytes = freeVramBytes == null ? null : freeVramBytes + (loaded ? loaded.sizeBytes : 0);

  const perFunction = [];
  for (const [key, fn] of Object.entries(functions || {})) {
    if (key === 'imageGen' || key === 'videoGen' || key === 'videoSound' || key === 'dubbing') continue;
    if (!fn || fn.enabled === false) { perFunction.push({ fn: key, level: 'off' }); continue; }
    const approx = parallel && key === 'vision' && fn.engine === 'ollama';
    if (fn.engine !== 'node-llama-cpp' && !approx) { perFunction.push({ fn: key, level: 'unknown', reason: `El motor "${fn.engine}" gestiona su propia memoria` }); continue; }

    const modelPath = _modelPath(fn);
    if (!modelPath || !fs.existsSync(modelPath)) { perFunction.push({ fn: key, level: 'unknown', reason: 'Archivo del modelo no encontrado' }); continue; }
    const capacityBytes = parallel ? (typeof hw.vramTotal === 'number' ? hw.vramTotal : null) : availableVramBytes;
    if (capacityBytes == null) { perFunction.push({ fn: key, level: 'unknown', reason: 'No se detectó VRAM' }); continue; }

    try {
      const est = await engine.estimate({
        modelPath,
        gpuLayers: _paramValue(fn, 'gpuLayers', 99),
        contextSize: _paramValue(fn, 'contextSize', 4096)
      });
      const gpuVramBytes = est.gpuVramBytes + (approx ? _mmprojBytes(fn) : 0);
      const ratio = gpuVramBytes / capacityBytes;
      perFunction.push({ fn: key, level: levelFor(ratio), ratio: Number(ratio.toFixed(3)), gpuVramBytes, totalLayers: est.totalLayers, ...(approx ? { confidence: 'approx' } : {}) });
    } catch (err) {
      perFunction.push({ fn: key, level: 'unknown', reason: `No se pudo leer el modelo: ${err.message}` });
    }
  }

  if (parallel) return _parallelResult({ perFunction, freeVramBytes, availableVramBytes, totalVramBytes: typeof hw.vramTotal === 'number' ? hw.vramTotal : null });

  const rated = perFunction.filter((f) => typeof f.ratio === 'number');
  const worst = rated.length ? rated.reduce((a, b) => (b.ratio > a.ratio ? b : a)) : null;
  return {
    freeVramBytes,
    availableVramBytes,
    perFunction,
    profileLevel: worst ? worst.level : 'unknown',
    confidence: 'estimate',
    parallel: false
  };
}

function _parallelResult({ perFunction, freeVramBytes, availableVramBytes, totalVramBytes }) {
  const byFn = (key) => perFunction.find((f) => f.fn === key);
  const bytesOf = (f) => (f && typeof f.gpuVramBytes === 'number' ? f.gpuVramBytes : null);
  const chatParts = perFunction.filter((f) => f.fn !== 'vision' && f.level !== 'off');
  const vision = byFn('vision');
  const visionOn = vision && vision.level !== 'off';
  const chatKnown = chatParts.length > 0 && chatParts.every((f) => bytesOf(f) != null);
  const visionKnown = !visionOn || bytesOf(vision) != null;

  let sumBytes = null;
  let ratio = null;
  let level = 'unknown';
  if (chatKnown && visionKnown && totalVramBytes) {
    const chatBytes = Math.max(...chatParts.map(bytesOf));
    sumBytes = chatBytes + (visionOn ? bytesOf(vision) : 0) + EMBEDDINGS_RESERVE_BYTES;
    ratio = Number((sumBytes / totalVramBytes).toFixed(3));
    level = levelFor(sumBytes / totalVramBytes);
  }
  const approx = visionOn && vision.confidence === 'approx';
  return {
    freeVramBytes,
    availableVramBytes,
    perFunction,
    profileLevel: level,
    confidence: approx ? 'approx' : 'estimate',
    parallel: true,
    parallelSum: { bytes: sumBytes, totalVramBytes, ratio, level, embeddingsReserveBytes: EMBEDDINGS_RESERVE_BYTES }
  };
}

module.exports = { estimateFunctions, levelFor, EMBEDDINGS_RESERVE_BYTES, YELLOW_FROM, RED_FROM };
