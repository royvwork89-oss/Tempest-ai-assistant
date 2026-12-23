'use strict';

const registry = require('./engine.registry');

let engine = registry.getEngine(registry.DEFAULT_ENGINE_ID);

const DRAIN_TIMEOUT_MS = 120000;
const DEFAULT_GPU_LAYERS = 99;

let _chain = Promise.resolve();
let _leases = 0;
let _switching = false;
let _requested = false;
let _unloaded = false;
let _pendingPath = null;
let _loadedGpuLayers = null;
let _drainWaiters = [];
let _switchWaiters = [];
let _turnBusy = false;
let _turnQueue = [];

function _makeEndTurn() {
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    const next = _turnQueue.shift();
    if (next) next();
    else _turnBusy = false;
  };
}

// Las respuestas (llamadas con modelPath) se generan de una en una, en orden de
// llegada. Devuelve null si la señal cancela la petición mientras espera.
function _takeTurn(modelPath, signal, onQueued) {
  if (signal?.aborted) return Promise.resolve(null);
  if (!modelPath) return Promise.resolve(() => {});
  if (!_turnBusy) {
    _turnBusy = true;
    return Promise.resolve(_makeEndTurn());
  }
  return new Promise((resolve) => {
    if (onQueued) onQueued();
    const onAbort = () => {
      _turnQueue = _turnQueue.filter((fn) => fn !== grant);
      resolve(null);
    };
    const grant = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve(_makeEndTurn());
    };
    _turnQueue.push(grant);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function _activePath() {
  const info = engine.getLoadedModelInfo();
  return info ? info.path : null;
}

function _enqueue(task) {
  const run = _chain.then(task);
  _chain = run.catch(() => {});
  return run;
}

function _notifyDrain() {
  if (_leases > 0) return;
  const waiters = _drainWaiters;
  _drainWaiters = [];
  waiters.forEach((resolve) => resolve());
}

function _notifySwitchEnd() {
  const waiters = _switchWaiters;
  _switchWaiters = [];
  waiters.forEach((resolve) => resolve());
}

function _waitDrain(timeoutMs) {
  if (_leases === 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      _drainWaiters = _drainWaiters.filter((fn) => fn !== onDrain);
      const err = new Error('El modelo está ocupado con otra respuesta y no se pudo cambiar a tiempo');
      err.code = 'MODEL_BUSY';
      reject(err);
    }, timeoutMs);
    const onDrain = () => { clearTimeout(timer); resolve(); };
    _drainWaiters.push(onDrain);
  });
}

function _makeRelease() {
  let released = false;
  return () => {
    if (released) return;
    released = true;
    _leases--;
    _notifyDrain();
  };
}

async function _acquireCurrent() {
  while (_switching) {
    await new Promise((resolve) => _switchWaiters.push(resolve));
  }
  _leases++;
  return _makeRelease();
}

function _wantsOtherEngine(engineId) {
  return engineId !== undefined && registry.resolveChatEngineId(engineId) !== engine.id;
}

// Un solo motor cargado a la vez: el anterior se descarga antes de usar el nuevo.
async function _useEngine(engineId) {
  if (!_wantsOtherEngine(engineId)) return;
  try {
    await engine.unload();
  } catch (err) {
    console.error(`[engine] Error liberando el motor ${engine.id}:`, err.message);
  }
  engine = registry.getEngine(registry.resolveChatEngineId(engineId));
  _loadedGpuLayers = null;
}

async function _loadModel(modelPath, gpuLayers, engineId) {
  await _useEngine(engineId);
  const wanted = gpuLayers ?? DEFAULT_GPU_LAYERS;
  const sameModelOtherLayers = _activePath() === modelPath
    && engine.getStatus().status === 'ready'
    && (_loadedGpuLayers ?? DEFAULT_GPU_LAYERS) !== wanted;
  const previousLayers = _loadedGpuLayers ?? DEFAULT_GPU_LAYERS;

  if (sameModelOtherLayers) await engine.unload();
  try {
    await engine.load(modelPath, { gpuLayers: wanted });
    _loadedGpuLayers = wanted;
  } catch (err) {
    if (sameModelOtherLayers) {
      try {
        await engine.load(modelPath, { gpuLayers: previousLayers });
        _loadedGpuLayers = previousLayers;
      } catch { _loadedGpuLayers = null; }
    } else {
      _loadedGpuLayers = engine.getStatus().status === 'ready' ? wanted : null;
    }
    throw err;
  }
}

// Devuelve una función release(). Con modelPath, deja ese modelo cargado y
// reservado para quien llama (nadie lo puede cambiar mientras tenga el
// préstamo); sin modelPath, reserva el modelo que haya cargado ahora. Con
// gpuLayers, el modelo se recarga si estaba cargado con otra cantidad; sin él
// no se toca lo que haya.
async function acquire(modelPath, { drainTimeoutMs = DRAIN_TIMEOUT_MS, gpuLayers, engineId } = {}) {
  if (!modelPath) return _acquireCurrent();

  return _enqueue(async () => {
    const needsLoad = _wantsOtherEngine(engineId) || _activePath() !== modelPath || engine.getStatus().status !== 'ready'
      || (gpuLayers !== undefined && (_loadedGpuLayers ?? DEFAULT_GPU_LAYERS) !== gpuLayers);
    if (needsLoad) {
      _pendingPath = modelPath;
      try {
        await _waitDrain(drainTimeoutMs);
        _switching = true;
        _requested = true;
        _unloaded = false;
        await _loadModel(modelPath, gpuLayers, engineId);
      } finally {
        _switching = false;
        _pendingPath = null;
        _notifySwitchEnd();
      }
    }
    _leases++;
    return _makeRelease();
  });
}

async function ensureModel(modelPath, opts) {
  const release = await acquire(modelPath, opts);
  release();
}

async function generate(messages, options = {}) {
  const { modelPath, gpuLayers, engineId, ...engineOptions } = options;
  const endTurn = await _takeTurn(modelPath, engineOptions.signal);
  if (!endTurn) return '';
  try {
    const release = await acquire(modelPath, { gpuLayers, engineId });
    try {
      if (engineOptions.signal?.aborted) return '';
      return await engine.generate(messages, engineOptions);
    } finally {
      release();
    }
  } finally {
    endTurn();
  }
}

async function* stream(messages, options = {}) {
  const { modelPath, gpuLayers, engineId, onQueued, onTurn, ...engineOptions } = options;
  const endTurn = await _takeTurn(modelPath, engineOptions.signal, onQueued);
  if (!endTurn) return;
  try {
    if (onTurn) onTurn();
    const release = await acquire(modelPath, { gpuLayers, engineId });
    try {
      if (engineOptions.signal?.aborted) return;
      yield* engine.stream(messages, engineOptions);
    } finally {
      release();
    }
  } finally {
    endTurn();
  }
}

// Retiene el turno de generación mientras dura la tarea: el chat y cualquier otra
// respuesta esperan en cola. No se debe llamar a generate() ni stream() con modelPath
// desde dentro de la tarea, porque tomarían el mismo turno.
async function runExclusive(task, { signal, onQueued } = {}) {
  const endTurn = await _takeTurn(true, signal, onQueued);
  if (!endTurn) return { ran: false, cancelled: true, result: null };
  try {
    return { ran: true, cancelled: false, result: await task() };
  } finally {
    endTurn();
  }
}

async function unload({ drainTimeoutMs = DRAIN_TIMEOUT_MS } = {}) {
  return _enqueue(async () => {
    await _waitDrain(drainTimeoutMs);
    _switching = true;
    try {
      await engine.unload();
      _loadedGpuLayers = null;
      _unloaded = true;
    } finally {
      _switching = false;
      _notifySwitchEnd();
    }
  });
}

function getState() {
  const status = engine.getStatus();
  const state = (!_requested || _unloaded) ? 'idle' : status.status;
  return {
    state,
    progress: status.progress,
    error: state === 'error' ? status.error : null,
    activePath: _activePath(),
    pendingPath: _pendingPath,
    activeLeases: _leases,
    engine: engine.describe()
  };
}

module.exports = {
  acquire,
  ensureModel,
  generate,
  stream,
  runExclusive,
  unload,
  getState,
  getStatus: () => engine.getStatus(),
  getActiveModel: _activePath,
  getActiveEngineId: () => engine.id,
  countTokens: (text) => engine.countTokens(text)
};
