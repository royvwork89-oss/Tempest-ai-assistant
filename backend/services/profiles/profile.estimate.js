'use strict';

const fs = require('fs');

const YELLOW_FROM = 0.8;
const RED_FROM = 1.0;

function levelFor(ratio) {
  if (ratio > RED_FROM) return 'red';
  if (ratio > YELLOW_FROM) return 'yellow';
  return 'green';
}

function _modelPath(fn) {
  if (fn.model && fn.model.path) return fn.model.path;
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

// Asesoría de VRAM: el perfil carga una función a la vez, así que cuenta la mayor.
// Disponible = VRAM libre ahora + la del modelo cargado, que se liberará al cambiar.
async function estimateFunctions(functions, { engine }) {
  const hw = await engine.detectHardware();
  const loaded = engine.getLoadedModelInfo();
  const freeVramBytes = typeof hw.vramFree === 'number' ? hw.vramFree : null;
  const availableVramBytes = freeVramBytes == null ? null : freeVramBytes + (loaded ? loaded.sizeBytes : 0);

  const perFunction = [];
  for (const [key, fn] of Object.entries(functions || {})) {
    if (!fn || fn.enabled === false) { perFunction.push({ fn: key, level: 'off' }); continue; }
    if (fn.engine !== 'node-llama-cpp') { perFunction.push({ fn: key, level: 'unknown', reason: `El motor "${fn.engine}" gestiona su propia memoria` }); continue; }

    const modelPath = _modelPath(fn);
    if (!modelPath || !fs.existsSync(modelPath)) { perFunction.push({ fn: key, level: 'unknown', reason: 'Archivo del modelo no encontrado' }); continue; }
    if (availableVramBytes == null) { perFunction.push({ fn: key, level: 'unknown', reason: 'No se detectó VRAM' }); continue; }

    try {
      const est = await engine.estimate({
        modelPath,
        gpuLayers: _paramValue(fn, 'gpuLayers', 99),
        contextSize: _paramValue(fn, 'contextSize', 4096)
      });
      const ratio = est.gpuVramBytes / availableVramBytes;
      perFunction.push({ fn: key, level: levelFor(ratio), ratio: Number(ratio.toFixed(3)), gpuVramBytes: est.gpuVramBytes, totalLayers: est.totalLayers });
    } catch (err) {
      perFunction.push({ fn: key, level: 'unknown', reason: `No se pudo leer el modelo: ${err.message}` });
    }
  }

  const rated = perFunction.filter((f) => typeof f.ratio === 'number');
  const worst = rated.length ? rated.reduce((a, b) => (b.ratio > a.ratio ? b : a)) : null;
  return {
    freeVramBytes,
    availableVramBytes,
    perFunction,
    profileLevel: worst ? worst.level : 'unknown',
    confidence: 'estimate'
  };
}

module.exports = { estimateFunctions, levelFor, YELLOW_FROM, RED_FROM };
