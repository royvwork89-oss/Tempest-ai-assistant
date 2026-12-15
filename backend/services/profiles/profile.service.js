'use strict';

const fs = require('fs');
const crypto = require('crypto');
const store = require('./profile.store');
const settings = require('../settings.service');
const matrix = require('../model.router/capability.matrix');
const { getContextSize } = require('../localai/token.profiles');

const GIB = 1024 ** 3;
const DESKTOP_MIN_VRAM_BYTES = 9 * GIB;
const AUTO_IDS = { laptop: 'auto-breeze', desktop: 'auto-storm' };
const AUTO_NAMES = { laptop: 'Breeze', desktop: 'Storm' };

function _fail(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function _knownModelIds() {
  try { return require('../localai.service').getKnownModelIds(); } catch { return null; }
}

function _defaultParams(modelId) {
  const p = (value) => ({ value, origin: 'suggested', suggested: value });
  return {
    gpuLayers: p(99),
    contextSize: p(getContextSize(modelId)),
    temperature: p(0.3),
    repeatPenalty: p(1.18)
  };
}

function buildAutoProfile(hardwareClass) {
  const table = matrix.MATRIX[hardwareClass];
  const fn = (alias, engine) => {
    const modelId = table[alias].modelId;
    return { enabled: true, engine, model: { modelId, path: null }, mmprojPath: null, params: _defaultParams(modelId) };
  };
  return {
    id: AUTO_IDS[hardwareClass],
    name: AUTO_NAMES[hardwareClass],
    origin: 'auto',
    hardwareClass,
    routing: { source: 'matrix', matrixKey: hardwareClass },
    functions: {
      general: fn('general-standard', 'node-llama-cpp'),
      code: fn('coder-fast', 'node-llama-cpp'),
      vision: fn('visual', 'ollama')
    }
  };
}

// Tabla alias → modelo de un perfil creado por el usuario. Las funciones
// apagadas usan el modelo de General. Un modelo con ruta libre entra con la
// ruta como identificador (resolveModelPath la acepta); Visión solo usa
// modelos del catálogo.
function buildPool(profile) {
  const fns = profile.functions || {};
  const idOf = (fn, allowPath = true) => (fn && fn.enabled && fn.model && ((allowPath && fn.model.path) || fn.model.modelId)) || null;
  const general = idOf(fns.general);
  if (!general) return null;
  const code = idOf(fns.code) || general;
  const vision = idOf(fns.vision, false) || general;
  const entry = (modelId) => ({ modelId, provider: 'localai' });
  return {
    'general-fast': entry(general),
    'general-standard': entry(general),
    'explain-deep': entry(general),
    'doc-read': entry(general),
    'large-context': entry(general),
    'fallback': entry(general),
    'coder-fast': entry(code),
    'coder-heavy': entry(code),
    'coder-patch': entry(code),
    'visual': entry(vision)
  };
}

// Modelo que se carga al activar el perfil: el del alias general-fast de su tabla.
function defaultModelIdFor(profile) {
  const table = profile.routing && profile.routing.source === 'matrix'
    ? matrix.MATRIX[profile.routing.matrixKey]
    : buildPool(profile);
  return table && table['general-fast'] ? table['general-fast'].modelId : null;
}

function _quarantineCorruptStore() {
  if (store.exists() && !store.read()) {
    const dest = `${store.STORE_PATH}.corrupto-${Date.now()}`;
    try {
      fs.copyFileSync(store.STORE_PATH, dest);
      console.error(`[profiles] Archivo de perfiles ilegible; copia en ${dest}`);
    } catch (err) {
      console.error('[profiles] No se pudo copiar el archivo ilegible:', err.message);
    }
  }
}

function ensureStore() {
  const current = store.read();
  if (current) return current;

  _quarantineCorruptStore();
  const backedUp = store.backupLegacySettings();
  const hardwareClass = settings.getLegacyHardwareProfile();
  const data = {
    schemaVersion: store.SCHEMA_VERSION,
    mode: 'basic',
    activeProfileId: AUTO_IDS[hardwareClass],
    lastGoodProfileId: null,
    hardwareChoice: settings.getHardwareProfileSource(),
    detected: null,
    profiles: [buildAutoProfile('laptop'), buildAutoProfile('desktop')]
  };
  store.write(data);
  console.log(`[profiles] Perfiles creados: activo ${AUTO_NAMES[hardwareClass]} (${data.hardwareChoice})${backedUp ? ' · copia de app-settings.json guardada' : ''}`);
  return data;
}

// Crea el archivo si falta y registra la tabla del router. Síncrono, se llama al arrancar.
function init() {
  ensureStore();
  matrix.setPoolProvider(() => {
    const data = store.read();
    if (!data) return null;
    const active = data.profiles.find((p) => p.id === data.activeProfileId);
    return active && active.origin === 'user' ? buildPool(active) : null;
  });
}

function classFromHardware(hw) {
  if (!hw || hw.error) return null;
  if (!hw.gpu) return 'laptop';
  if (typeof hw.vramTotal !== 'number') return null;
  return hw.vramTotal >= DESKTOP_MIN_VRAM_BYTES ? 'desktop' : 'laptop';
}

// Modo básico: lee el equipo y, si nadie eligió perfil a mano, aplica Breeze o Storm.
async function refreshDetection(engine = require('../engine/nodeLlamaCpp.engine')) {
  ensureStore();
  let hw;
  try {
    hw = await engine.detectHardware();
  } catch (err) {
    console.warn('[profiles] No se pudo detectar el equipo:', err.message);
    return null;
  }

  const hardwareClass = classFromHardware(hw);
  const detected = {
    gpuName: (hw.deviceNames && hw.deviceNames[0]) || null,
    backend: hw.backend || null,
    vramTotalBytes: typeof hw.vramTotal === 'number' ? hw.vramTotal : null,
    hardwareClass,
    at: new Date().toISOString()
  };

  let applied = false;
  let conflict = false;
  let chosenClass = null;
  store.mutate((d) => {
    d.detected = detected;
    const active = d.profiles.find((p) => p.id === d.activeProfileId);
    if (hardwareClass && d.mode === 'basic' && active && active.origin === 'auto') {
      chosenClass = active.hardwareClass;
      if (d.hardwareChoice === 'user') {
        conflict = active.hardwareClass !== hardwareClass;
      } else if (active.hardwareClass !== hardwareClass) {
        d.activeProfileId = AUTO_IDS[hardwareClass];
        applied = true;
      }
      if (d.hardwareChoice !== 'user') d.hardwareChoice = 'detected';
    }
  });

  const gib = detected.vramTotalBytes == null ? 'n/d' : `${(detected.vramTotalBytes / GIB).toFixed(1)} GiB`;
  console.log(`[profiles] Equipo detectado: ${detected.gpuName || 'sin GPU'} · ${gib} → ${hardwareClass ? AUTO_NAMES[hardwareClass] : 'sin decisión'}${applied ? ' (aplicado)' : ''}`);
  if (conflict) {
    console.warn(`[profiles] El perfil elegido a mano (${AUTO_NAMES[chosenClass]}) no coincide con el equipo detectado (${AUTO_NAMES[hardwareClass]}); se respeta la elección.`);
  }
  return { detected, applied, conflict };
}

function getState() {
  const d = ensureStore();
  return {
    schemaVersion: d.schemaVersion,
    mode: d.mode,
    activeProfileId: d.activeProfileId,
    lastGoodProfileId: d.lastGoodProfileId,
    hardwareChoice: d.hardwareChoice,
    detected: d.detected,
    profiles: d.profiles
  };
}

function getProfile(id) {
  return ensureStore().profiles.find((p) => p.id === id) || null;
}

function getActiveProfile() {
  const d = ensureStore();
  return d.profiles.find((p) => p.id === d.activeProfileId) || null;
}

function _validateOrThrow(profile, others) {
  const errors = store.validateProfile(profile, { otherProfiles: others, knownModelIds: _knownModelIds() });
  if (errors.length > 0) {
    const err = _fail('VALIDATION', errors.join(' · '));
    err.details = errors;
    throw err;
  }
}

function createProfile(input = {}) {
  const d = ensureStore();
  const hardwareClass = (d.detected && d.detected.hardwareClass) || getActiveProfile().hardwareClass;
  const profile = {
    id: `user-${crypto.randomBytes(4).toString('hex')}`,
    name: typeof input.name === 'string' ? input.name.trim() : '',
    origin: 'user',
    hardwareClass,
    routing: { source: 'functions' },
    functions: input.functions || {}
  };
  _validateOrThrow(profile, d.profiles);
  store.mutate((data) => { data.profiles.push(profile); });
  return profile;
}

function updateProfile(id, patch = {}) {
  const d = ensureStore();
  const current = d.profiles.find((p) => p.id === id);
  if (!current) throw _fail('NOT_FOUND', `No existe el perfil "${id}"`);

  const next = {
    ...current,
    name: patch.name !== undefined ? String(patch.name).trim() : current.name,
    functions: patch.functions !== undefined ? patch.functions : current.functions
  };
  _validateOrThrow(next, d.profiles);
  store.mutate((data) => {
    const i = data.profiles.findIndex((p) => p.id === id);
    data.profiles[i] = next;
  });
  return next;
}

function deleteProfile(id) {
  const d = ensureStore();
  const target = d.profiles.find((p) => p.id === id);
  if (!target) throw _fail('NOT_FOUND', `No existe el perfil "${id}"`);
  if (target.origin === 'auto') throw _fail('AUTO_PROFILE', 'Los perfiles automáticos no se eliminan; se pueden restaurar');
  if (d.activeProfileId === id) throw _fail('ACTIVE_PROFILE', 'No se puede eliminar el perfil activo');
  store.mutate((data) => {
    data.profiles = data.profiles.filter((p) => p.id !== id);
    if (data.lastGoodProfileId === id) data.lastGoodProfileId = null;
  });
}

function restoreAutoProfile(id) {
  const d = ensureStore();
  const target = d.profiles.find((p) => p.id === id);
  if (!target) throw _fail('NOT_FOUND', `No existe el perfil "${id}"`);
  if (target.origin !== 'auto') throw _fail('NOT_AUTO', 'Solo los perfiles automáticos se restauran');
  const fresh = buildAutoProfile(target.hardwareClass);
  store.mutate((data) => {
    data.profiles[data.profiles.findIndex((p) => p.id === id)] = fresh;
  });
  return fresh;
}

// Solo cambia el dato; cargar el modelo del perfil lo hace el gestor del ciclo de vida.
function setActiveProfileId(id) {
  const d = ensureStore();
  if (!d.profiles.some((p) => p.id === id)) throw _fail('NOT_FOUND', `No existe el perfil "${id}"`);
  store.mutate((data) => {
    data.activeProfileId = id;
    data.hardwareChoice = 'user';
  });
}

function setMode(mode) {
  if (!['basic', 'advanced'].includes(mode)) throw _fail('VALIDATION', 'Modo inválido (basic o advanced)');
  ensureStore();
  store.mutate((data) => { data.mode = mode; });
}

function markLastGood(id) {
  const d = ensureStore();
  if (!d.profiles.some((p) => p.id === id)) return;
  store.mutate((data) => { data.lastGoodProfileId = id; });
}

module.exports = {
  AUTO_IDS,
  init,
  ensureStore,
  refreshDetection,
  classFromHardware,
  buildAutoProfile,
  buildPool,
  defaultModelIdFor,
  setMode,
  getState,
  getProfile,
  getActiveProfile,
  createProfile,
  updateProfile,
  deleteProfile,
  restoreAutoProfile,
  setActiveProfileId,
  markLastGood
};
