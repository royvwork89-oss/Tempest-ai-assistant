'use strict';

const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../../config/appPaths');
const { validateModelFile, validateImageModel, validateChatModel, validateVideoModel } = require('../localai/model.paths');
const { FUNCTION_KEYS, FUNCTIONS } = require('../model.router/function.registry');

const STORE_PATH = path.join(DATA_DIR, 'model-profiles.json');
const SETTINGS_PATH = path.join(DATA_DIR, 'app-settings.json');
const SETTINGS_BACKUP_PATH = path.join(DATA_DIR, 'app-settings.pre-v4.json');
const SCHEMA_VERSION = 2;
const PRE_V2_BACKUP_PATH = path.join(DATA_DIR, 'model-profiles.pre-v2.json');
const HARDWARE_CLASSES = ['laptop', 'desktop'];

let _cache = null;
let _cacheKey = null;

function _statKey() {
  try {
    const st = fs.statSync(STORE_PATH);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return null;
  }
}

function exists() {
  return fs.existsSync(STORE_PATH);
}

// Devuelve el contenido del archivo o null si no existe o está corrupto.
function read() {
  const key = _statKey();
  if (key === null) { _cache = null; _cacheKey = null; return null; }
  if (_cache && key === _cacheKey) return _cache;
  try {
    _cache = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
    _cacheKey = key;
    return _cache;
  } catch (err) {
    console.error('[profiles] model-profiles.json ilegible, se ignora:', err.message);
    _cache = null;
    _cacheKey = null;
    return null;
  }
}

function write(data) {
  fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
  const tmp = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, STORE_PATH);
  _cache = null;
  _cacheKey = null;
  return data;
}

function mutate(fn) {
  const current = read();
  if (!current) throw new Error('[profiles] No hay archivo de perfiles para modificar');
  const copy = JSON.parse(JSON.stringify(current));
  return write(fn(copy) || copy);
}

// Copia de app-settings.json antes de la primera migración; nunca pisa una copia existente.
function backupLegacySettings() {
  try {
    if (fs.existsSync(SETTINGS_PATH) && !fs.existsSync(SETTINGS_BACKUP_PATH)) {
      fs.copyFileSync(SETTINGS_PATH, SETTINGS_BACKUP_PATH);
      return true;
    }
  } catch (err) {
    console.error('[profiles] No se pudo respaldar app-settings.json:', err.message);
  }
  return false;
}

// Copia del archivo de perfiles antes de pasar al esquema 2; nunca pisa una copia existente.
function backupBeforeUpgrade() {
  if (!fs.existsSync(PRE_V2_BACKUP_PATH)) fs.copyFileSync(STORE_PATH, PRE_V2_BACKUP_PATH);
}

// Clase de hardware del perfil activo, o null si no hay archivo de perfiles.
function peekActiveHardwareClass() {
  const data = read();
  if (!data || !Array.isArray(data.profiles)) return null;
  const active = data.profiles.find((p) => p.id === data.activeProfileId);
  return active && HARDWARE_CLASSES.includes(active.hardwareClass) ? active.hardwareClass : null;
}

const PARAM_RULES = {
  gpuLayers:     { min: 0,   max: 999,    integer: true },
  contextSize:   { min: 512, max: 131072, integer: true },
  temperature:   { min: 0,   max: 2,      integer: false },
  repeatPenalty: { min: 0.5, max: 2,      integer: false },
  maxNewTokens:  { min: 1,   max: 2048,   integer: true },
  flashAttention: { options: [true, false] },
  kvCacheType:    { options: ['F16', 'Q8_0', 'Q4_0'] },
  steps:         { min: 1,   max: 150,    integer: true },
  guidanceScale: { min: 1,   max: 30,     integer: false },
  width:         { min: 256, max: 1024,   integer: true, multipleOf: 8 },
  height:        { min: 256, max: 1024,   integer: true, multipleOf: 8 },
  seed:          { min: -1,  max: 2147483647, integer: true },
  scheduler:     { options: ['default', 'euler_a', 'dpmpp_2m'] }
};
const IMAGE_PARAMS = ['steps', 'guidanceScale', 'width', 'height', 'seed', 'scheduler'];
const VIDEO_RULES = {
  width:         { min: 256, max: 1280, integer: true, multipleOf: 16 },
  height:        { min: 256, max: 1280, integer: true, multipleOf: 16 },
  frames:        { min: 5,   max: 121,  integer: true },
  fps:           { min: 1,   max: 60,   integer: true },
  steps:         { min: 1,   max: 100,  integer: true },
  guidanceScale: { min: 1,   max: 30,   integer: false },
  flowShift:     { min: 0.5, max: 20,   integer: false },
  seed:          { min: -1,  max: 2147483647, integer: true }
};

function _validateVideo(fn, knownModelIds, errors) {
  if (fn.engine !== 'python') errors.push('videoGen: solo funciona con el motor Python');
  const model = fn.model || {};
  if (model.modelId && knownModelIds && !knownModelIds.includes(model.modelId)) errors.push(`videoGen: modelo desconocido "${model.modelId}"`);
  const pieces = { 'modelo de video': model.path, 'codificador de texto': fn.textEncoderPath, VAE: fn.vaePath };
  for (const [label, value] of Object.entries(pieces)) {
    if (value) {
      const reason = value === model.path ? validateVideoModel(String(value)) : validateModelFile(String(value), 'safetensors');
      if (reason) errors.push(`videoGen: ${label}: ${reason}`);
    } else if (fn.enabled && !model.modelId) errors.push(`videoGen: falta el archivo de ${label}`);
  }
  for (const [name, param] of Object.entries(fn.params || {})) {
    const rule = VIDEO_RULES[name];
    if (!rule) { errors.push(`videoGen: parámetro no válido para esta función "${name}"`); continue; }
    const value = param && param.value;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < rule.min || value > rule.max || (rule.integer && !Number.isInteger(value)) || (rule.multipleOf && value % rule.multipleOf !== 0)) {
      errors.push(`videoGen.${name}: valor fuera de rango (${rule.min} a ${rule.max}${rule.integer ? ', entero' : ''}${rule.multipleOf ? `, múltiplo de ${rule.multipleOf}` : ''})`);
    } else if (name === 'frames' && (value - 1) % 4 !== 0) errors.push('videoGen.frames: debe ser 4k + 1 (17, 33, 49...)');
    if (param && !['read', 'suggested', 'edited'].includes(param.origin)) errors.push(`videoGen.${name}: origen inválido "${param.origin}"`);
  }
}

const SOUND_MODELS = ['mmaudio-large-44k-v2'];
const SOUND_RULES = {
  steps:       { min: 1,  max: 100,        integer: true },
  cfgStrength: { min: 1,  max: 15,         integer: false },
  seed:        { min: -1, max: 2147483647, integer: true }
};

function _validateSound(fn, errors) {
  if (fn.engine !== 'python') errors.push('videoSound: solo funciona con el motor Python');
  const model = fn.model || {};
  if (model.path) errors.push('videoSound: el modelo se elige del catálogo, no por ruta');
  if (model.modelId && !SOUND_MODELS.includes(model.modelId)) errors.push(`videoSound: modelo desconocido "${model.modelId}"`);
  if (fn.enabled && !model.modelId) errors.push('videoSound: falta el modelo');
  for (const [name, param] of Object.entries(fn.params || {})) {
    const rule = SOUND_RULES[name];
    if (!rule) { errors.push(`videoSound: parámetro no válido para esta función "${name}"`); continue; }
    const value = param && param.value;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < rule.min || value > rule.max || (rule.integer && !Number.isInteger(value))) {
      errors.push(`videoSound.${name}: valor fuera de rango (${rule.min} a ${rule.max}${rule.integer ? ', entero' : ''})`);
    }
    if (param && !['read', 'suggested', 'edited'].includes(param.origin)) errors.push(`videoSound.${name}: origen inválido "${param.origin}"`);
  }
}

const DUBBING_MODELS = ['chatterbox-mtl-v3'];
const DUBBING_TRANSLATORS = ['translategemma', 'general'];
const DUBBING_RULES = {
  cfgWeight:   { min: 0,    max: 1,          integer: false },
  exaggeration: { min: 0.25, max: 2,         integer: false },
  temperature: { min: 0.05, max: 5,          integer: false },
  maxTempo:    { min: 1,    max: 1.5,        integer: false },
  backgroundDb: { min: -60, max: 0,          integer: false },
  seed:        { min: -1,   max: 2147483647, integer: true }
};

function _validateDubbing(fn, errors) {
  if (fn.engine !== 'python') errors.push('dubbing: solo funciona con el motor Python');
  const model = fn.model || {};
  if (model.path) errors.push('dubbing: el modelo se elige del catálogo, no por ruta');
  if (model.modelId && !DUBBING_MODELS.includes(model.modelId)) errors.push(`dubbing: modelo desconocido "${model.modelId}"`);
  if (fn.enabled && !model.modelId) errors.push('dubbing: falta el modelo');
  const source = fn.translator && fn.translator.source;
  if (fn.translator !== undefined && !DUBBING_TRANSLATORS.includes(source)) errors.push(`dubbing: traductor no válido "${source}"`);
  for (const [name, param] of Object.entries(fn.params || {})) {
    const rule = DUBBING_RULES[name];
    if (!rule) { errors.push(`dubbing: parámetro no válido para esta función "${name}"`); continue; }
    const value = param && param.value;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < rule.min || value > rule.max || (rule.integer && !Number.isInteger(value))) {
      errors.push(`dubbing.${name}: valor fuera de rango (${rule.min} a ${rule.max}${rule.integer ? ', entero' : ''})`);
    }
    if (param && !['read', 'suggested', 'edited'].includes(param.origin)) errors.push(`dubbing.${name}: origen inválido "${param.origin}"`);
  }
}

const SEARCH_MODELS = ['bge-m3'];

function _validateSearch(fn, errors) {
  if (fn.engine !== 'node-llama-cpp') errors.push('docSearch: solo funciona con el motor llama.cpp');
  const model = fn.model || {};
  if (model.path) errors.push('docSearch: el modelo se elige del catálogo, no por ruta');
  if (model.modelId && !SEARCH_MODELS.includes(model.modelId)) errors.push(`docSearch: modelo desconocido "${model.modelId}"`);
  if (fn.enabled && !model.modelId) errors.push('docSearch: falta el modelo');
  for (const [name, param] of Object.entries(fn.params || {})) {
    if (name !== 'threshold') { errors.push(`docSearch: parámetro no válido para esta función "${name}"`); continue; }
    const value = param && param.value;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) errors.push('docSearch.threshold: valor fuera de rango (0 a 1)');
    if (param && !['read', 'suggested', 'edited'].includes(param.origin)) errors.push(`docSearch.threshold: origen inválido "${param.origin}"`);
  }
}

const PYTHON_VISION_PARAMS = ['maxNewTokens', 'temperature', 'repeatPenalty'];
const ENGINES = ['node-llama-cpp', 'ollama', 'localai', 'python'];

function _validateFunction(key, fn, knownModelIds, errors) {
  if (!fn || typeof fn !== 'object') { errors.push(`${key}: falta la configuración`); return; }
  if (typeof fn.enabled !== 'boolean') errors.push(`${key}: "enabled" debe ser verdadero o falso`);
  if (!ENGINES.includes(fn.engine)) errors.push(`${key}: motor inválido "${fn.engine}"`);
  if (key === 'videoGen') return _validateVideo(fn, knownModelIds, errors);
  if (key === 'videoSound') return _validateSound(fn, errors);
  if (key === 'dubbing') return _validateDubbing(fn, errors);
  if (key === 'docSearch') return _validateSearch(fn, errors);
  const def = FUNCTIONS.find((f) => f.key === key);
  if (fn.engine === 'python' && def && !def.engines.includes('python')) errors.push(`${key}: el motor Python solo sirve para la función Imagen`);
  if (key === 'imageGen' && fn.engine !== 'python') errors.push(`${key}: solo funciona con el motor Python`);
  if (fn.ownEngine !== undefined && typeof fn.ownEngine !== 'boolean') errors.push(`${key}: "ownEngine" debe ser verdadero o falso`);

  const model = fn.model || {};
  const hasId = typeof model.modelId === 'string' && model.modelId.length > 0;
  const hasPath = typeof model.path === 'string' && model.path.length > 0;
  if (fn.enabled && (key === 'imageGen' || fn.engine !== 'python') && !hasId && !hasPath) errors.push(`${key}: falta el modelo`);
  if (key === 'imageGen' && hasId && !hasPath) errors.push(`${key}: el modelo debe ser un archivo .safetensors`);
  if (hasId && knownModelIds && !knownModelIds.includes(model.modelId)) {
    errors.push(`${key}: modelo desconocido "${model.modelId}"`);
  }
  if (hasPath) {
    const reason = key === 'imageGen' ? validateImageModel(model.path) : validateChatModel(model.path);
    if (reason) errors.push(`${key}: ${reason}`);
  }
  if (fn.mmprojPath != null) {
    const reason = validateModelFile(String(fn.mmprojPath));
    if (reason) errors.push(`${key}: mmproj: ${reason}`);
  }
  if (key === 'vision' && fn.enabled && hasPath && !fn.mmprojPath) errors.push(`${key}: falta el archivo mmproj`);

  const kv = fn.params && fn.params.kvCacheType && fn.params.kvCacheType.value;
  if (kv && kv !== 'F16' && !(fn.params.flashAttention && fn.params.flashAttention.value === true)) {
    errors.push(`${key}: el KV cache ${kv} necesita flash attention activado`);
  }

  for (const [name, param] of Object.entries(fn.params || {})) {
    const rule = PARAM_RULES[name];
    const pythonVision = key === 'vision' && fn.engine === 'python';
    if (rule && pythonVision !== PYTHON_VISION_PARAMS.includes(name) && (pythonVision || name === 'maxNewTokens')) { errors.push(`${key}: parámetro no válido para este motor "${name}"`); continue; }
    if (rule && IMAGE_PARAMS.includes(name) !== (key === 'imageGen')) { errors.push(`${key}: parámetro no válido para esta función "${name}"`); continue; }
    if (!rule) { errors.push(`${key}: parámetro desconocido "${name}"`); continue; }
    const value = param && param.value;
    if (rule.options) {
      if (!rule.options.includes(value)) errors.push(`${key}.${name}: valor inválido (${rule.options.join(', ')})`);
    } else if (typeof value !== 'number' || !Number.isFinite(value) || value < rule.min || value > rule.max || (rule.integer && !Number.isInteger(value)) || (rule.multipleOf && value % rule.multipleOf !== 0)) {
      errors.push(`${key}.${name}: valor fuera de rango (${rule.min} a ${rule.max}${rule.integer ? ', entero' : ''}${rule.multipleOf ? `, múltiplo de ${rule.multipleOf}` : ''})`);
    }
    if (param && !['read', 'suggested', 'edited'].includes(param.origin)) {
      errors.push(`${key}.${name}: origen inválido "${param.origin}"`);
    }
  }
}

// Valida un perfil; no toca disco. Devuelve la lista de errores en español.
function validateProfile(profile, { otherProfiles = [], knownModelIds = null } = {}) {
  const errors = [];
  if (!profile || typeof profile !== 'object') return ['El perfil no es un objeto'];

  const name = typeof profile.name === 'string' ? profile.name.trim() : '';
  if (!name) errors.push('El nombre es obligatorio');
  else if (name.length > 60) errors.push('El nombre no puede pasar de 60 caracteres');
  else if (otherProfiles.some((p) => p.id !== profile.id && String(p.name).trim().toLowerCase() === name.toLowerCase())) {
    errors.push(`Ya existe un perfil llamado "${name}"`);
  }

  if (profile.parallel !== undefined && typeof profile.parallel !== 'boolean') errors.push('"parallel" debe ser verdadero o falso');
  if (!['auto', 'user'].includes(profile.origin)) errors.push('Origen de perfil inválido');
  if (!HARDWARE_CLASSES.includes(profile.hardwareClass)) errors.push('Clase de hardware inválida');

  const fns = profile.functions || {};
  for (const key of Object.keys(fns)) {
    if (!FUNCTION_KEYS.includes(key)) errors.push(`Función desconocida "${key}"`);
  }
  if (!fns.general || fns.general.enabled !== true) errors.push('La función General es obligatoria y debe estar activa');
  for (const key of FUNCTION_KEYS) {
    if (fns[key]) _validateFunction(key, fns[key], knownModelIds, errors);
  }
  return errors;
}

module.exports = {
  STORE_PATH,
  SCHEMA_VERSION,
  HARDWARE_CLASSES,
  FUNCTION_KEYS,
  exists,
  read,
  write,
  mutate,
  backupLegacySettings,
  backupBeforeUpgrade,
  peekActiveHardwareClass,
  validateProfile,
  IMAGE_PARAMS
};
