'use strict';

const { FUNCTION_KEYS } = require('../model.router/function.registry');

const DEFAULT_GPU_LAYERS = 99;

function _modelKey(fn) {
  const model = fn && fn.model;
  if (!model) return null;
  return model.path || model.modelId || null;
}

function _values(params) {
  const out = {};
  for (const [name, param] of Object.entries(params || {})) {
    if (param && typeof param.value === 'number' && Number.isFinite(param.value)) out[name] = param.value;
  }
  return out;
}

// Parámetros del perfil activo para un modelo (id del catálogo o ruta). Solo
// aplica a perfiles del usuario; con un perfil automático devuelve null y
// siguen mandando los valores de token.profiles.js.
function getParamsFor(modelKey) {
  if (!modelKey) return null;
  let active;
  try { active = require('./profile.service').getActiveProfile(); } catch { return null; }
  if (!active || active.origin !== 'user' || !active.functions) return null;
  for (const name of FUNCTION_KEYS) {
    const fn = active.functions[name];
    if (fn && fn.enabled && _modelKey(fn) === modelKey) {
      const values = _values(fn.params);
      return Object.keys(values).length ? values : null;
    }
  }
  return null;
}

function getEffectiveGpuLayers(modelKey) {
  const params = getParamsFor(modelKey);
  return params && Number.isInteger(params.gpuLayers) ? params.gpuLayers : DEFAULT_GPU_LAYERS;
}

module.exports = { DEFAULT_GPU_LAYERS, getParamsFor, getEffectiveGpuLayers };
