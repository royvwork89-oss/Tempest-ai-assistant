'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./profile.store');
const settings = require('../settings.service');
const matrix = require('../model.router/capability.matrix');
const { getContextSize } = require('../localai/token.profiles');
const { FUNCTIONS, normalizeFunctions } = require('../model.router/function.registry');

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

// Ventanas de fábrica por función, cuando no es la general del modelo.
const FACTORY_CONTEXT = { desktop: { documents: 16384 } };
const CONTEXT_FUNCTIONS = ['general', 'codeFast', 'codeHeavy', 'patch', 'explain', 'documents'];

function _factoryContext(hardwareClass, key, modelId) {
  return FACTORY_CONTEXT[hardwareClass]?.[key] || getContextSize(modelId);
}

function _defaultParams(modelId, contextSize = getContextSize(modelId)) {
  const p = (value) => ({ value, origin: 'suggested', suggested: value });
  return {
    gpuLayers: p(99),
    contextSize: p(contextSize),
    temperature: p(0.3),
    repeatPenalty: p(1.18)
  };
}

const IMAGE_DEFAULTS = { 'z-image-turbo-q8': { steps: 9, guidanceScale: 1, width: 1024, height: 1024 } };

function _autoImageGen(modelId) {
  const suggested = (value) => ({ value, origin: 'suggested', suggested: value });
  const values = { steps: 20, guidanceScale: 7.5, width: 512, height: 512, seed: -1, scheduler: 'default', ...IMAGE_DEFAULTS[modelId] };
  const params = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, suggested(value)]));
  return { enabled: false, engine: 'python', model: { modelId, path: null }, mmprojPath: null, params };
}

const VIDEO_DEFAULTS = { width: 512, height: 288, frames: 33, fps: 16, steps: 25, guidanceScale: 5, flowShift: 3, seed: -1 };

const VIDEO_MODEL_DEFAULTS = { 'wan22-ti2v-5b-q8': { width: 1280, height: 704, frames: 49, fps: 24, steps: 30, flowShift: 5 } };

function _autoVideoGen(modelId) {
  const suggested = (value) => ({ value, origin: 'suggested', suggested: value });
  const params = Object.fromEntries(Object.entries({ ...VIDEO_DEFAULTS, ...VIDEO_MODEL_DEFAULTS[modelId] }).map(([key, value]) => [key, suggested(value)]));
  return { enabled: false, engine: 'python', model: { modelId: modelId || null, path: null }, mmprojPath: null, textEncoderPath: null, vaePath: null, params };
}

function _autoVideoSound(modelId) {
  const suggested = (value) => ({ value, origin: 'suggested', suggested: value });
  const params = modelId ? { steps: suggested(25), cfgStrength: suggested(4.5), seed: suggested(-1) } : {};
  return { enabled: false, engine: 'python', model: { modelId: modelId || null, path: null }, mmprojPath: null, params };
}

const DUBBING_DEFAULTS = { cfgWeight: 0, exaggeration: 0.5, temperature: 0.8, maxTempo: 1.5, backgroundDb: -18, seed: -1 };

function _autoDubbing(modelId) {
  const suggested = (value) => ({ value, origin: 'suggested', suggested: value });
  const params = modelId ? Object.fromEntries(Object.entries(DUBBING_DEFAULTS).map(([key, value]) => [key, suggested(value)])) : {};
  return { enabled: false, engine: 'python', model: { modelId: modelId || null, path: null }, mmprojPath: null, translator: { source: 'translategemma' }, params };
}

const SEARCH_THRESHOLD = 0.45;

function _autoDocSearch(modelId) {
  const params = { threshold: { value: SEARCH_THRESHOLD, origin: 'suggested', suggested: SEARCH_THRESHOLD } };
  return { enabled: true, engine: 'node-llama-cpp', model: { modelId: modelId || null, path: null }, mmprojPath: null, params };
}

const MEDIA_FUNCTIONS = ['imageGen', 'videoGen', 'videoSound', 'dubbing'];
// Un clon no las hereda: en un perfil de usuario nacen apagadas y sin modelo.
const NOT_CLONED = [...MEDIA_FUNCTIONS, 'docSearch'];

function buildAutoProfile(hardwareClass) {
  const table = matrix.MATRIX[hardwareClass];
  const fn = (alias, engine, key) => {
    const modelId = table[alias].modelId;
    return { enabled: true, engine, model: { modelId, path: null }, mmprojPath: null, params: _defaultParams(modelId, _factoryContext(hardwareClass, key, modelId)) };
  };
  return {
    id: AUTO_IDS[hardwareClass],
    name: AUTO_NAMES[hardwareClass],
    origin: 'auto',
    hardwareClass,
    routing: { source: 'matrix', matrixKey: hardwareClass },
    parallel: false,
    functions: {
      general: fn('general-standard', 'node-llama-cpp'),
      codeFast: fn('coder-fast', 'node-llama-cpp'),
      codeHeavy: fn('coder-heavy', 'node-llama-cpp'),
      patch: fn('coder-patch', 'node-llama-cpp'),
      explain: fn('explain-deep', 'node-llama-cpp'),
      documents: fn('doc-read', 'node-llama-cpp', 'documents'),
      docSearch: _autoDocSearch(table['doc-search']?.modelId),
      vision: fn('visual', 'ollama'),
      imageGen: _autoImageGen(table['image-gen'].modelId),
      videoGen: _autoVideoGen(table['video-gen']?.modelId),
      videoSound: _autoVideoSound(table['video-sound']?.modelId),
      dubbing: _autoDubbing(table['dubbing-voice']?.modelId)
    }
  };
}

// Tabla alias → modelo de un perfil creado por el usuario. Las funciones
// apagadas usan el modelo de General. Un modelo con ruta libre entra con la
// ruta como identificador (resolveModelPath la acepta); Visión solo usa
// modelos del catálogo.
function buildPool(profile) {
  const fns = normalizeFunctions(profile.functions || {});
  const idOf = (fn, allowPath = true) => (fn && fn.enabled && fn.model && ((allowPath && fn.model.path) || fn.model.modelId)) || null;
  const general = idOf(fns.general);
  if (!general) return null;
  const vision = idOf(fns.vision, false) || general;
  const entry = (modelId, fn, key) => ({ modelId, provider: 'localai', engine: (fn && fn.engine) || 'node-llama-cpp', fn: key });
  const pool = {};
  for (const f of FUNCTIONS.filter((x) => x.kind === 'chat')) {
    const own = idOf(fns[f.key]);
    for (const alias of f.aliases) {
      pool[alias] = own ? entry(own, fns[f.key], f.key) : entry(general, fns.general, 'general');
    }
  }
  pool.visual = entry(vision, fns.general, idOf(fns.vision, false) ? 'vision' : 'general');
  return pool;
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

// Pasa los perfiles guardados al esquema actual; los automáticos se regeneran.
function _upgrade(data) {
  store.backupBeforeUpgrade();
  const next = {
    ...data,
    schemaVersion: store.SCHEMA_VERSION,
    profiles: data.profiles.map((p) => (p.origin === 'auto'
      ? _keepSwitches(buildAutoProfile(p.hardwareClass), p)
      : { ...p, functions: normalizeFunctions(p.functions) }))
  };
  store.write(next);
  console.log('[profiles] Perfiles actualizados al esquema nuevo (copia en model-profiles.pre-v2.json)');
  return next;
}

// En un recomendado solo se puede apagar o encender cada función.
function _keepSwitches(fresh, previous) {
  for (const [key, fn] of Object.entries(fresh.functions)) {
    if (MEDIA_FUNCTIONS.includes(key)) {
      if (previous.functions?.[key]) fn.enabled = previous.functions[key].enabled === true;
    } else if (key !== 'general' && previous.functions?.[key]?.enabled === false) fn.enabled = false;
  }
  return fresh;
}

function _autoPool(profile) {
  const off = FUNCTIONS.filter((f) => f.kind === 'chat' && profile.functions?.[f.key]?.enabled === false);
  if (!off.length) return null;
  const pool = { ...matrix.MATRIX[profile.routing.matrixKey] };
  for (const f of off) for (const alias of f.aliases) pool[alias] = { ...pool['general-fast'], fn: 'general' };
  return pool;
}

function ensureStore() {
  const current = store.read();
  if (current) return current.schemaVersion < store.SCHEMA_VERSION ? _upgrade(current) : _withAutoContext(_withAutoDocSearch(_withAutoDubbing(_withAutoVideoSound(_withAutoVideoGen(_withAutoImageGen(current))))));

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

// Los perfiles recomendados guardados antes de existir «Generar imagen» la reciben apagada.
function _withAutoImageGen(data) {
  const lacks = (p) => p.origin === 'auto'
    && (!(p.functions && p.functions.imageGen && Object.keys(p.functions.imageGen.params || {}).length)
      || p.functions.imageGen.model?.modelId !== matrix.MATRIX[p.hardwareClass]['image-gen'].modelId);
  if (!data.profiles.some(lacks)) return data;
  store.mutate((d) => {
    for (const p of d.profiles.filter(lacks)) {
      const kept = p.functions.imageGen;
      p.functions.imageGen = { ...buildAutoProfile(p.hardwareClass).functions.imageGen, enabled: kept ? kept.enabled === true : false };
    }
  });
  return store.read();
}

// Los recomendados guardados antes de existir «Crear video», o con otro modelo, se ponen al día apagados.
function _withAutoVideoGen(data) {
  const expected = (p) => matrix.MATRIX[p.hardwareClass]['video-gen']?.modelId || null;
  const stale = (p) => p.origin === 'auto' && (!p.functions?.videoGen || p.functions.videoGen.model?.modelId !== expected(p));
  if (!data.profiles.some(stale)) return data;
  store.mutate((d) => {
    for (const p of d.profiles.filter(stale)) {
      const kept = p.functions.videoGen;
      p.functions.videoGen = { ..._autoVideoGen(expected(p)), enabled: kept ? kept.enabled === true : false };
    }
  });
  return store.read();
}

function _withAutoVideoSound(data) {
  const expected = (p) => matrix.MATRIX[p.hardwareClass]['video-sound']?.modelId || null;
  const stale = (p) => p.origin === 'auto' && (!p.functions?.videoSound || p.functions.videoSound.model?.modelId !== expected(p));
  if (!data.profiles.some(stale)) return data;
  store.mutate((d) => {
    for (const p of d.profiles.filter(stale)) {
      const kept = p.functions.videoSound;
      p.functions.videoSound = { ..._autoVideoSound(expected(p)), enabled: kept ? kept.enabled === true : false };
    }
  });
  return store.read();
}

// Los perfiles automáticos ya creados reciben la ventana de fábrica vigente.
function _withAutoContext(data) {
  const outdated = (p) => (p.origin !== 'auto' ? [] : CONTEXT_FUNCTIONS.filter((key) => {
    const current = p.functions?.[key]?.params?.contextSize;
    const modelId = p.functions?.[key]?.model?.modelId;
    return current && current.origin === 'suggested' && modelId && current.value !== _factoryContext(p.hardwareClass, key, modelId);
  }));
  if (!data.profiles.some((p) => outdated(p).length)) return data;
  store.mutate((d) => {
    for (const p of d.profiles) {
      for (const key of outdated(p)) {
        const value = _factoryContext(p.hardwareClass, key, p.functions[key].model.modelId);
        p.functions[key].params.contextSize = { value, origin: 'suggested', suggested: value };
      }
    }
  });
  return store.read();
}

function _withAutoDubbing(data) {
  const expected = (p) => matrix.MATRIX[p.hardwareClass]['dubbing-voice']?.modelId || null;
  const tempo = (p) => p.functions.dubbing.params?.maxTempo;
  const stale = (p) => p.origin === 'auto' && (!p.functions?.dubbing || p.functions.dubbing.model?.modelId !== expected(p) || (tempo(p) && tempo(p).origin === 'suggested' && tempo(p).value !== DUBBING_DEFAULTS.maxTempo));
  if (!data.profiles.some(stale)) return data;
  store.mutate((d) => {
    for (const p of d.profiles.filter(stale)) {
      const kept = p.functions.dubbing;
      p.functions.dubbing = { ..._autoDubbing(expected(p)), enabled: kept ? kept.enabled === true : false };
    }
  });
  return store.read();
}

function _withAutoDocSearch(data) {
  const expected = (p) => matrix.MATRIX[p.hardwareClass]['doc-search']?.modelId || null;
  const stale = (p) => p.origin === 'auto' && (!p.functions?.docSearch || p.functions.docSearch.model?.modelId !== expected(p));
  if (!data.profiles.some(stale)) return data;
  store.mutate((d) => {
    for (const p of d.profiles.filter(stale)) {
      const kept = p.functions.docSearch;
      p.functions.docSearch = { ..._autoDocSearch(expected(p)), enabled: kept ? kept.enabled === true : true };
    }
  });
  return store.read();
}

// Crea el archivo si falta y registra la tabla del router. Síncrono, se llama al arrancar.
function init() {
  ensureStore();
  matrix.setPoolProvider(() => {
    const data = store.read();
    if (!data) return null;
    const active = data.profiles.find((p) => p.id === data.activeProfileId);
    if (!active) return null;
    return active.origin === 'user' ? buildPool(active) : _autoPool(active);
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

function generalEngineId() {
  return getActiveProfile()?.functions?.general?.engine || 'node-llama-cpp';
}

function createProfile(input = {}, forcedClass = null) {
  const d = ensureStore();
  const hardwareClass = forcedClass || (d.detected && d.detected.hardwareClass) || getActiveProfile().hardwareClass;
  const profile = {
    id: `user-${crypto.randomBytes(4).toString('hex')}`,
    name: typeof input.name === 'string' ? input.name.trim() : '',
    origin: 'user',
    hardwareClass,
    routing: { source: 'functions' },
    parallel: input.parallel === undefined ? false : input.parallel,
    functions: normalizeFunctions(input.functions || {})
  };
  _validateOrThrow(profile, d.profiles);
  store.mutate((data) => { data.profiles.push(profile); });
  return profile;
}

function updateProfile(id, patch = {}) {
  const d = ensureStore();
  const current = d.profiles.find((p) => p.id === id);
  if (!current) throw _fail('NOT_FOUND', `No existe el perfil "${id}"`);
  if (current.origin === 'auto') throw _fail('AUTO_PROFILE', 'Los perfiles automáticos son de solo lectura; usa «Clonar» para crear tu copia');

  const next = {
    ...current,
    name: patch.name !== undefined ? String(patch.name).trim() : current.name,
    parallel: patch.parallel !== undefined ? patch.parallel : current.parallel,
    functions: patch.functions !== undefined ? normalizeFunctions(patch.functions) : current.functions
  };
  _validateOrThrow(next, d.profiles);
  store.mutate((data) => {
    const i = data.profiles.findIndex((p) => p.id === id);
    data.profiles[i] = next;
  });
  return next;
}

function setAutoFunction(id, key, enabled) {
  const d = ensureStore();
  const target = d.profiles.find((p) => p.id === id);
  if (!target) throw _fail('NOT_FOUND', `No existe el perfil "${id}"`);
  if (target.origin !== 'auto' || key === 'general' || !target.functions[key] || typeof enabled !== 'boolean') {
    throw _fail('AUTO_PROFILE', 'Solo se puede activar o desactivar una función de un perfil recomendado');
  }
  store.mutate((data) => { data.profiles.find((p) => p.id === id).functions[key].enabled = enabled; });
  return getProfile(id);
}

// Copia editable de un automático: General es el modelo que de verdad carga el router
// y las demás funciones solo se copian si su modelo está descargado.
function duplicateProfile(id, existsByModelId, name) {
  const d = ensureStore();
  const source = d.profiles.find((p) => p.id === id);
  if (!source) throw _fail('NOT_FOUND', `No existe el perfil "${id}"`);
  const wanted = String(name || '').trim().slice(0, 60) || `${source.name} (clon)`;
  if (source.origin !== 'auto') {
    return createProfile(
      { name: _uniqueName(wanted, d.profiles), parallel: source.parallel === true, functions: structuredClone(source.functions) },
      source.hardwareClass
    );
  }

  const generalId = defaultModelIdFor(source);
  const functions = {
    general: { ...source.functions.general, model: { modelId: generalId, path: null }, params: _defaultParams(generalId) }
  };
  for (const key of Object.keys(source.functions).filter((k) => k !== 'general')) {
    const fn = source.functions[key];
    if (!NOT_CLONED.includes(key) && fn && existsByModelId.get(fn.model.modelId)) functions[key] = { ...fn, enabled: fn.enabled !== false };
  }
  return createProfile(
    { name: _uniqueName(wanted, d.profiles), parallel: false, functions },
    source.hardwareClass
  );
}

// Al reubicar un modelo, los perfiles que lo usaban pasan a la ruta nueva.
function replaceModelPath(oldPath, newPath) {
  ensureStore();
  const key = (value) => path.normalize(value).toLowerCase();
  store.mutate((data) => {
    for (const profile of data.profiles) {
      for (const fn of Object.values(profile.functions || {})) {
        if (fn.model && fn.model.path && key(fn.model.path) === key(oldPath)) fn.model.path = newPath;
        if (fn.mmprojPath && key(fn.mmprojPath) === key(oldPath)) fn.mmprojPath = newPath;
      }
    }
  });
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
const EXPORT_FORMAT = 'tempest-profile';
const EXPORT_VERSION = 2;
const IMPORT_VERSIONS = [1, 2];

function _modelsDir() {
  return process.env.MODELS_DIR
    ? path.resolve(process.env.MODELS_DIR)
    : path.join(__dirname, '../../../modelos');
}

function _searchDirs() {
  const own = Object.values(require('../../utils/modelsDirSetting').readModelLocations(require('../../config/appPaths').DATA_DIR));
  return [_modelsDir(), ...own];
}

// Sin rutas absolutas: solo el nombre del archivo, para no filtrar carpetas del equipo.
function exportProfile(id) {
  const profile = getProfile(id);
  if (!profile) throw _fail('NOT_FOUND', `No existe el perfil "${id}"`);
  const functions = {};
  for (const [key, fn] of Object.entries(profile.functions || {})) {
    const { model = {}, mmprojPath, ...rest } = fn;
    const out = { ...rest, model: {} };
    if (model.modelId) out.model.modelId = model.modelId;
    else if (model.path) out.model.fileName = path.basename(model.path);
    if (mmprojPath) out.mmprojFileName = path.basename(mmprojPath);
    for (const piece of ['textEncoder', 'vae']) {
      if (out[`${piece}Path`]) out[`${piece}FileName`] = path.basename(out[`${piece}Path`]);
      delete out[`${piece}Path`];
    }
    functions[key] = out;
  }
  return { format: EXPORT_FORMAT, formatVersion: EXPORT_VERSION, name: profile.name, parallel: profile.parallel === true, functions };
}

function _findInModelsDir(fileName, extension = 'gguf') {
  const clean = path.basename(String(fileName || ''));
  if (!clean || clean !== fileName || !clean.toLowerCase().endsWith(`.${extension}`)) return null;
  return ['', 'video-wan2.1', 'video-wan2.2', 'video-wan2.2/text_encoder', 'video-wan2.2/vae', 'Z-Image-Turbo'].flatMap((folder) => _searchDirs().map((dir) => path.join(dir, folder, clean))).find((full) => fs.existsSync(full)) || null;
}

function _uniqueName(base, others) {
  const taken = new Set(others.map((p) => String(p.name).trim().toLowerCase()));
  const clean = String(base || '').trim().slice(0, 56) || 'Perfil importado';
  if (!taken.has(clean.toLowerCase())) return clean;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${clean} ${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${clean} ${Date.now()}`;
}

function importProfile(data) {
  if (!data || typeof data !== 'object' || data.format !== EXPORT_FORMAT) {
    throw _fail('VALIDATION', 'El archivo no es un perfil de Tempest');
  }
  if (!IMPORT_VERSIONS.includes(data.formatVersion)) {
    throw _fail('VALIDATION', `Versión de formato no soportada: ${data.formatVersion}`);
  }
  if (!data.functions || typeof data.functions !== 'object') throw _fail('VALIDATION', 'El perfil no trae funciones');

  const d = ensureStore();
  const missing = [];
  const functions = {};
  for (const [key, fn] of Object.entries(data.functions)) {
    if (!fn || typeof fn !== 'object') throw _fail('VALIDATION', `${key}: configuración inválida`);
    const { model = {}, mmprojFileName, textEncoderFileName, vaeFileName, mmprojPath, textEncoderPath, vaePath, ...rest } = fn;
    const out = { ...rest, model: {} };
    for (const [piece, name] of [['textEncoder', textEncoderFileName], ['vae', vaeFileName]]) {
      if (typeof name !== 'string' || !name) continue;
      const found = _findInModelsDir(name, 'safetensors');
      if (found) out[`${piece}Path`] = found;
      else missing.push(`${key}: ${name}`);
    }
    if (typeof model.modelId === 'string' && model.modelId) out.model.modelId = model.modelId;
    else if (typeof model.fileName === 'string' && model.fileName) {
      const media = (key === 'imageGen' || key === 'videoGen') && !model.fileName.toLowerCase().endsWith('.gguf');
      const found = _findInModelsDir(model.fileName, media ? 'safetensors' : 'gguf');
      if (found) out.model.path = found;
      else missing.push(`${key}: ${model.fileName}`);
    }
    if (typeof mmprojFileName === 'string' && mmprojFileName) {
      const found = _findInModelsDir(mmprojFileName);
      if (found) out.mmprojPath = found;
      else missing.push(`${key}: ${mmprojFileName}`);
    }
    functions[key] = out;
  }
  if (missing.length > 0) {
    const err = _fail('MODEL_MISSING', `Faltan archivos de modelo en la carpeta de modelos: ${missing.join(' · ')}`);
    err.details = missing;
    throw err;
  }
  return createProfile({ name: _uniqueName(data.name, d.profiles), parallel: data.parallel, functions });
}

function _detectedClass(d) {
  return (d.detected && d.detected.hardwareClass) || getActiveProfile().hardwareClass;
}

function autoGeneralModelId() {
  return buildAutoProfile(_detectedClass(ensureStore())).functions.general.model.modelId;
}

// Las funciones cuyo modelo no está descargado se crean desactivadas; General es obligatoria. Generar imagen no se copia: en un perfil de usuario nace apagada y sin modelo.
function createAutoFromDownloads(existsByModelId) {
  const d = ensureStore();
  const hardwareClass = _detectedClass(d);
  const base = buildAutoProfile(hardwareClass);
  const generalId = base.functions.general.model.modelId;
  if (!existsByModelId.get(generalId)) {
    throw _fail('NO_GENERAL_MODEL', 'Descarga primero el modelo recomendado para General');
  }
  const functions = {};
  for (const [key, fn] of Object.entries(base.functions)) {
    if (NOT_CLONED.includes(key)) continue;
    functions[key] = existsByModelId.get(fn.model.modelId) ? fn : { ...fn, enabled: false };
  }
  return createProfile({ name: _uniqueName(`Automático ${AUTO_NAMES[hardwareClass]}`, d.profiles), parallel: false, functions });
}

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
  generalEngineId,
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
  duplicateProfile,
  setAutoFunction,
  replaceModelPath,
  deleteProfile,
  restoreAutoProfile,
  exportProfile,
  importProfile,
  autoGeneralModelId,
  createAutoFromDownloads,
  setActiveProfileId,
  markLastGood
};
