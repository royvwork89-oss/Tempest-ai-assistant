'use strict';

const path = require('path');

const UNLOAD_WAIT_MS = 10000;
const QUEUE_SLACK_MS = 2000;
const PS_CACHE_MS = 3000;
const PS_TIMEOUT_MS = 800;
const NO_UNLOAD_ARCHITECTURES = ['nemotron_h'];

const NOTICES = {
  busy: 'El modelo de chat sigue ocupado y no se pudo liberar la GPU a tiempo; la imagen se analizó solo con OCR. Activa el modo paralelo del perfil si cabe en memoria.',
  unsafe: 'El modelo de chat actual no se puede descargar de la GPU sin cerrar la aplicación; la imagen se analizó solo con OCR. Activa el modo paralelo del perfil si cabe en memoria.',
  error: 'No se pudo liberar la GPU del modelo de chat; la imagen se analizó solo con OCR.',
  exclusive: 'Hay un doblaje en curso que usa la GPU; inténtalo cuando termine.'
};

const _state = { degraded: false, degradedReason: null };
let _overrides = null;
let _inflight = 0;
let _freeing = null;
let _visionTouched = false;
let _exclusive = 0;
let _psCache = { at: 0, names: [] };

async function _readArchitecture(modelPath) {
  const { readGgufFileInfo } = await import('node-llama-cpp');
  const info = await readGgufFileInfo(modelPath);
  return (info.metadata && info.metadata.general && info.metadata.general.architecture) || null;
}

function _deps() {
  return {
    lifecycle: require('./model.lifecycle'),
    profiles: require('../profiles/profile.service'),
    vision: require('../attachment/vision.service'),
    sidecar: require('./python.sidecar'),
    readArchitecture: _readArchitecture,
    fetch: (...args) => fetch(...args),
    unloadWaitMs: UNLOAD_WAIT_MS,
    ...(_overrides || {})
  };
}

function setDeps(overrides) {
  _overrides = overrides || null;
  _inflight = 0;
  _exclusive = 0;
  _freeing = null;
  _visionTouched = false;
  _psCache = { at: 0, names: [] };
}

function setDegraded(degraded, reason = null) {
  _state.degraded = degraded === true;
  _state.degradedReason = _state.degraded ? reason : null;
}

function _activeProfile(d) {
  try { return d.profiles.getActiveProfile(); } catch { return null; }
}

// Un perfil paralelo cuya suma de VRAM sale en rojo funciona en serie durante esta sesión.
async function evaluateParallel(profile) {
  setDegraded(false);
  if (!profile || profile.parallel !== true) return;
  try {
    const { estimateFunctions } = require('../profiles/profile.estimate');
    const engine = _deps().estimateEngine || require('./nodeLlamaCpp.engine');
    const result = await estimateFunctions(profile.functions, { engine, parallel: true });
    if (result.profileLevel === 'red') {
      setDegraded(true, 'La suma de General y Visión supera la VRAM total');
      console.warn(`[residency] "${profile.name}" pidió modo paralelo pero la suma no cabe en la VRAM; funciona en serie`);
    }
  } catch (err) {
    console.warn('[residency] No se pudo estimar el modo paralelo:', err.message);
  }
}

function isParallel() {
  const profile = _activeProfile(_deps());
  return !!profile && profile.parallel === true && !_state.degraded;
}

async function _freeChat(d) {
  const state = d.lifecycle.getState();
  const modelPath = state.activePath || state.pendingPath;
  if (!modelPath) return { ok: true, released: false };

  if (state.engine && state.engine.id === 'node-llama-cpp') {
    let architecture = null;
    try { architecture = await d.readArchitecture(modelPath); } catch { architecture = null; }
    if (architecture && NO_UNLOAD_ARCHITECTURES.includes(architecture)) {
      console.warn(`[residency] El modelo de chat es ${architecture}: no se descarga de la GPU`);
      return { ok: false, reason: 'unsafe', notice: NOTICES.unsafe };
    }
  }

  let timer;
  const waitMs = d.unloadWaitMs;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error('Se agotó el tiempo esperando liberar el modelo de chat');
      err.code = 'MODEL_BUSY';
      reject(err);
    }, waitMs + (d.queueSlackMs ?? QUEUE_SLACK_MS));
  });
  try {
    await Promise.race([d.lifecycle.unload({ drainTimeoutMs: waitMs }), timeout]);
    console.log(`[residency] Modelo de chat liberado: ${path.basename(modelPath)}`);
    return { ok: true, released: true };
  } catch (err) {
    if (err && err.code === 'MODEL_BUSY') {
      console.warn('[residency] El modelo de chat sigue ocupado; la imagen seguirá solo con OCR');
      return { ok: false, reason: 'busy', notice: NOTICES.busy };
    }
    console.error('[residency] No se pudo liberar el modelo de chat:', err && err.message);
    return { ok: false, reason: 'error', notice: NOTICES.error };
  } finally {
    clearTimeout(timer);
  }
}

async function unloadVisionModel(d = _deps()) {
  const model = d.vision.getVisionModel();
  if (!model) return false;
  if (d.vision.getVisionEngine && d.vision.getVisionEngine() === 'python') return d.sidecar.unload();
  try {
    const res = await d.fetch(`${d.vision.OLLAMA_URL}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, keep_alive: 0 }),
      signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) {
      console.warn(`[residency] Ollama respondió ${res.status} al descargar "${model}"`);
      return false;
    }
    _psCache = { at: 0, names: [] };
    console.log(`[residency] Modelo de visión descargado de Ollama: ${model}`);
    return true;
  } catch (err) {
    console.warn(`[residency] No se pudo descargar "${model}" de Ollama: ${err.message}`);
    return false;
  }
}

// Ejecuta una tarea de visión según la política de residencia del perfil activo.
// Devuelve { ran, result, mode, skipped, notice }; con ran false la tarea no se ejecutó.
async function runVisionTask(task) {
  const d = _deps();
  if (_exclusive > 0) return { ran: false, result: null, mode: 'serial', skipped: 'exclusive', notice: NOTICES.exclusive };
  if (isParallel()) return { ran: true, result: await task(), mode: 'parallel', skipped: null, notice: null };

  _inflight++;
  try {
    if (!_freeing) _freeing = _freeChat(d);
    const freed = await _freeing;
    if (!freed.ok) return { ran: false, result: null, mode: 'serial', skipped: freed.reason, notice: freed.notice };
    _visionTouched = true;
    return { ran: true, result: await task(), mode: 'serial', skipped: null, notice: null };
  } finally {
    _inflight--;
    if (_inflight === 0) {
      const touched = _visionTouched;
      _freeing = null;
      _visionTouched = false;
      if (touched) await unloadVisionModel(d);
    }
  }
}

// Generar imagen siempre va en serie: libera el chat, genera y descarga el modelo de imagen del sidecar.
async function runImageTask(task) {
  const d = _deps();
  if (_exclusive > 0) return { ran: false, result: null, mode: 'serial', skipped: 'exclusive', notice: NOTICES.exclusive };
  _inflight++;
  try {
    if (!_freeing) _freeing = _freeChat(d);
    const freed = await _freeing;
    if (!freed.ok) return { ran: false, result: null, mode: 'serial', skipped: freed.reason, notice: freed.notice };
    return { ran: true, result: await task(), mode: 'serial', skipped: null, notice: null };
  } finally {
    _inflight--;
    if (_inflight === 0) {
      _freeing = null;
      _visionTouched = false;
      await d.sidecar.unload();
    }
  }
}

// Reserva la GPU para una tarea larga (doblaje): toma el turno del chat, libera su modelo y,
// al terminar, descarga lo que el motor Python haya dejado cargado. Visión e imagen no entran mientras dure.
async function runExclusiveTask(task, options = {}) {
  const d = _deps();
  _exclusive++;
  try {
    const outcome = await d.lifecycle.runExclusive(async () => {
      const freed = await _freeChat(d);
      if (!freed.ok) return { ran: false, result: null, skipped: freed.reason, notice: freed.notice };
      try {
        return { ran: true, result: await task(), skipped: null, notice: null };
      } finally {
        await d.sidecar.unload();
      }
    }, options);
    if (!outcome.ran) return { ran: false, result: null, skipped: 'cancelled', notice: null };
    return outcome.result;
  } finally {
    _exclusive--;
  }
}

// Indexar documentos: toma el turno del chat y libera su modelo mientras dura. A
// diferencia del doblaje, no bloquea a Visión con un aviso ni toca el motor Python.
async function runEmbedTask(task, options = {}) {
  const d = _deps();
  if (_exclusive > 0 || _inflight > 0) return { ran: false, result: null, skipped: 'busy' };
  const outcome = await d.lifecycle.runExclusive(async () => {
    const freed = await _freeChat(d);
    if (!freed.ok) return { ran: false, result: null, skipped: freed.reason };
    return { ran: true, result: await task(), skipped: null };
  }, options);
  return outcome.ran ? outcome.result : { ran: false, result: null, skipped: 'cancelled' };
}

async function _visionLoaded(d) {
  if (Date.now() - _psCache.at < PS_CACHE_MS) return _psCache.names;
  let names = [];
  try {
    const res = await d.fetch(`${d.vision.OLLAMA_URL}/api/ps`, { signal: AbortSignal.timeout(PS_TIMEOUT_MS) });
    if (res.ok) {
      const data = await res.json();
      names = (data.models || []).map((m) => m.name || m.model).filter(Boolean);
    }
  } catch { names = []; }
  _psCache = { at: Date.now(), names };
  return names;
}

// Estado para GET /engine/status: política vigente y modelos residentes.
async function getResidencyState() {
  const d = _deps();
  const profile = _activeProfile(d);
  const lifecycleState = d.lifecycle.getState();
  const residents = [];
  if (lifecycleState.activePath) {
    residents.push({ fn: 'general', engine: lifecycleState.engine ? lifecycleState.engine.id : null, model: path.basename(lifecycleState.activePath) });
  }
  const visionFn = profile && profile.functions && profile.functions.vision;
  if (visionFn && visionFn.enabled !== false && d.vision.getVisionEngine && d.vision.getVisionEngine() === 'python') {
    const health = await d.sidecar.peek();
    if (health && health.loaded) residents.push({ fn: 'vision', engine: 'python', model: health.model });
  } else if (visionFn && visionFn.enabled !== false) {
    const wanted = d.vision.getVisionModel() || '';
    const base = wanted.replace(/:latest$/, '');
    const loaded = (await _visionLoaded(d)).find((n) => n === wanted || n.replace(/:latest$/, '') === base);
    if (loaded) residents.push({ fn: 'vision', engine: 'ollama', model: loaded });
  }
  return {
    parallel: !!profile && profile.parallel === true,
    parallelDegraded: _state.degraded,
    parallelDegradedReason: _state.degradedReason,
    residents
  };
}

module.exports = {
  UNLOAD_WAIT_MS,
  NO_UNLOAD_ARCHITECTURES,
  isParallel,
  setDegraded,
  evaluateParallel,
  setDeps,
  runVisionTask,
  runImageTask,
  runExclusiveTask,
  runEmbedTask,
  unloadVisionModel,
  getResidencyState
};
