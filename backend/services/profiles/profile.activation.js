'use strict';

const fs = require('fs');
const profiles = require('./profile.service');
const lifecycle = require('../engine/model.lifecycle');
const registry = require('../engine/engine.registry');
const { DEFAULT_GPU_LAYERS } = require('./profile.params');
const residency = require('../engine/gpu.residency');

let _running = false;
let _queuedId = null;
const _state = { pendingProfileId: null, rolledBackFrom: null, lastError: null, lastFinishedAt: null };

function getActivationState() {
  return { ..._state, queuedProfileId: _queuedId };
}

function _modelPathFor(profile) {
  const { resolveModelPath } = require('../localai.service');
  const fn = profile.functions.general;
  if (fn.model && fn.model.path) return resolveModelPath(fn.model.path);
  const modelId = profiles.defaultModelIdFor(profile);
  if (!modelId) throw new Error(`El perfil "${profile.name}" no tiene un modelo de chat`);
  return resolveModelPath(modelId);
}

function _gpuLayersFor(profile) {
  if (profile.origin !== 'user') return DEFAULT_GPU_LAYERS;
  const param = profile.functions.general.params && profile.functions.general.params.gpuLayers;
  return param && Number.isInteger(param.value) ? param.value : DEFAULT_GPU_LAYERS;
}

async function _tryProfile(profile) {
  await residency.evaluateParallel(profile);
  const modelPath = _modelPathFor(profile);
  if (!fs.existsSync(modelPath)) {
    const err = new Error(`El modelo del perfil "${profile.name}" no está descargado`);
    err.code = 'MODEL_NOT_DOWNLOADED';
    throw err;
  }
  const engineId = registry.resolveChatEngineId(profile.functions.general.engine);
  await lifecycle.ensureModel(modelPath, { gpuLayers: _gpuLayersFor(profile), engineId });
}

// Orden de intento: el pedido, el último que funcionó y el automático de la clase de hardware.
function _candidates(requestedId) {
  const state = profiles.getState();
  const ids = [requestedId];
  if (state.lastGoodProfileId) ids.push(state.lastGoodProfileId);
  const detectedClass = state.detected && state.detected.hardwareClass;
  const active = profiles.getActiveProfile();
  const cls = detectedClass || (active && active.hardwareClass);
  if (cls && profiles.AUTO_IDS[cls]) ids.push(profiles.AUTO_IDS[cls]);
  return [...new Set(ids)].map((id) => profiles.getProfile(id)).filter(Boolean);
}

async function _run(requestedId) {
  _state.pendingProfileId = requestedId;
  _state.rolledBackFrom = null;
  _state.lastError = null;

  try {
    let firstError = null;
    for (const candidate of _candidates(requestedId)) {
      try {
        await _tryProfile(candidate);
        profiles.setActiveProfileId(candidate.id);
        profiles.markLastGood(candidate.id);
        if (candidate.id !== requestedId) {
          _state.rolledBackFrom = requestedId;
          _state.lastError = firstError ? firstError.message : null;
          console.warn(`[profiles] "${requestedId}" no cargó (${_state.lastError}); se volvió a "${candidate.id}"`);
        } else {
          console.log(`[profiles] Perfil activo: ${candidate.name}`);
        }
        return;
      } catch (err) {
        if (!firstError) firstError = err;
        console.error(`[profiles] No se pudo activar "${candidate.id}":`, err.message);
        if (err.code === 'MODEL_BUSY') break;
      }
    }
    _state.lastError = firstError ? firstError.message : 'No se pudo activar ningún perfil';
  } finally {
    _state.pendingProfileId = null;
    _state.lastFinishedAt = new Date().toISOString();
  }
}

// Responde enseguida; el avance se consulta en GET /engine/status. Si llegan
// varias peticiones seguidas, solo se ejecuta la última.
function requestActivation(id) {
  if (!profiles.getProfile(id)) {
    const err = new Error(`No existe el perfil "${id}"`);
    err.code = 'NOT_FOUND';
    throw err;
  }
  _queuedId = id;
  if (!_running) {
    _running = true;
    (async () => {
      try {
        while (_queuedId) {
          const next = _queuedId;
          _queuedId = null;
          await _run(next);
        }
      } finally {
        _running = false;
      }
    })();
  }
  return { accepted: true, pendingProfileId: id };
}

module.exports = { requestActivation, getActivationState };
