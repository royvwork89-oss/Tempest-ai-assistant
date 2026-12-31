'use strict';

const { AsyncLocalStorage } = require('async_hooks');
const { FUNCTION_KEYS } = require('../model.router/function.registry');

const DEFAULT_GPU_LAYERS = 99;
const _currentFunction = new AsyncLocalStorage();

// Función que atiende la petición en curso: sus parámetros mandan cuando varias
// funciones usan el mismo archivo.
function useFunction(key) {
  _currentFunction.enterWith(key || null);
}

function _modelKey(fn) {
  const model = fn && fn.model;
  if (!model) return null;
  return model.path || model.modelId || null;
}

function _values(params) {
  const out = {};
  for (const [name, param] of Object.entries(params || {})) {
    const value = param && param.value;
    if (Number.isFinite(value) || typeof value === 'boolean' || typeof value === 'string') out[name] = value;
  }
  return out;
}

// Parámetros del perfil activo para un modelo (id del catálogo o ruta). Solo
// aplica a perfiles del usuario; con un perfil automático devuelve null y
// siguen mandando los valores de token.profiles.js.
function getParamsFor(modelKey, fnKey) {
  if (!modelKey) return null;
  let active;
  try { active = require('./profile.service').getActiveProfile(); } catch { return null; }
  if (!active || active.origin !== 'user' || !active.functions) return null;
  const current = fnKey || _currentFunction.getStore();
  for (const name of current ? [current, ...FUNCTION_KEYS] : FUNCTION_KEYS) {
    const fn = active.functions[name];
    if (fn && fn.enabled && _modelKey(fn) === modelKey) {
      const values = _values(fn.params);
      return Object.keys(values).length ? values : null;
    }
  }
  return null;
}

// Ventana de fábrica de una función en un perfil automático; null si no aplica.
function getFactoryContext(modelKey, fnKey) {
  const key = fnKey || _currentFunction.getStore();
  if (!modelKey || !key) return null;
  let active;
  try { active = require('./profile.service').getActiveProfile(); } catch { return null; }
  const fn = active?.origin === 'auto' ? active.functions?.[key] : null;
  if (!fn || fn.enabled === false || _modelKey(fn) !== modelKey) return null;
  return _values(fn.params).contextSize || null;
}

// Opciones de contexto de llama.cpp que no tienen valor por defecto en Tempest.
function contextExtras(values) {
  const out = {};
  if (typeof values.flashAttention === 'boolean') out.flashAttention = values.flashAttention;
  if (values.kvCacheType) out.kvCacheType = values.kvCacheType;
  return out;
}

function getEffectiveGpuLayers(modelKey) {
  const params = getParamsFor(modelKey);
  return params && Number.isInteger(params.gpuLayers) ? params.gpuLayers : DEFAULT_GPU_LAYERS;
}

module.exports = { DEFAULT_GPU_LAYERS, getParamsFor, getFactoryContext, getEffectiveGpuLayers, useFunction, contextExtras };
