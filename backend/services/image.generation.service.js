'use strict';

const path = require('path');
const { OUTPUTS_DIR } = require('../config/appPaths');
const { TRIGGERS } = require('./model.router/function.registry');

const DEFAULTS = { steps: 20, guidanceScale: 7.5, width: 512, height: 512, seed: -1, scheduler: 'default' };
const SAFE_SEGMENT = /[^A-Za-z0-9_-]/g;

let _overrides = null;

function _deps() {
  return {
    profiles: require('./profiles/profile.service'),
    runtime: require('./engine/python.runtime'),
    sidecar: require('./engine/python.sidecar'),
    residency: require('./engine/gpu.residency'),
    now: () => Date.now(),
    ...(_overrides || {})
  };
}

function setDeps(overrides) {
  _overrides = overrides || null;
}

// Quita la frase que dispara la función y deja la descripción de la imagen.
function extractPrompt(message, { forced = false } = {}) {
  const text = String(message || '').trim();
  if (forced && text.search(TRIGGERS.imageGen) !== 0) return text;
  const cleaned = text.replace(TRIGGERS.imageGen, ' ').replace(/^[\s,:;.\-–]*(?:de\s+|del\s+|que\s+)?/i, '').replace(/\s+/g, ' ').trim();
  return cleaned || text;
}

function matches(message) {
  return TRIGGERS.imageGen.test(String(message || ''));
}

function _params(fn) {
  const out = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) {
    const value = fn && fn.params && fn.params[key] && fn.params[key].value;
    if (value !== undefined && value !== null) out[key] = value;
  }
  return out;
}

// Estado de la función en el perfil activo: { state, fn, modelPath, params }.
// state: ready | off | no-model | python-missing | config-missing | packages-missing
function getStatus() {
  const d = _deps();
  const profile = d.profiles.getActiveProfile();
  const fn = profile && profile.functions && profile.functions.imageGen;
  if (!fn || fn.enabled !== true) return { state: 'off', profileName: profile ? profile.name : null };
  let modelPath = fn.model && fn.model.path;
  if (!modelPath && fn.model && fn.model.modelId) {
    modelPath = d.catalogPath ? d.catalogPath(fn.model.modelId) : require('./localai/models.catalog').resolveCatalogPath(fn.model.modelId);
    if (!modelPath || !(d.fileExists || require('fs').existsSync)(modelPath)) return { state: 'model-missing', profileName: profile.name };
  }
  if (!modelPath) return { state: 'no-model', profileName: profile.name };
  const p = d.runtime.paths();
  if (!d.runtime.isInstalled(p)) return { state: 'python-missing', profileName: profile.name };
  if (!modelPath.toLowerCase().endsWith('.gguf') && !d.runtime.imageConfigReady(p)) return { state: 'config-missing', profileName: profile.name };
  if (modelPath.toLowerCase().endsWith('.gguf') && !d.runtime.zimageReady(p)) return { state: 'packages-missing', profileName: profile.name };
  return { state: 'ready', profileName: profile.name, modelPath, params: _params(fn) };
}

const NOTICES = {
  off: (s) => `La generación de imágenes está desactivada${s.profileName ? ` en el perfil «${s.profileName}»` : ''}. Actívala con la casilla «Generar imagen» en Configuración → Modelos → Perfiles; si el perfil no la trae, clónalo y actívala en el clon. Mientras tanto no puedo crear imágenes.`,
  'model-missing': () => 'El modelo de «Generar imagen» no está descargado. Descárgalo en Configuración → Modelos.',
  'no-model': () => 'La función «Generar imagen» no tiene modelo. Elige un modelo de imagen en Configuración → Modelos → Perfiles.',
  'python-missing': () => 'La generación de imágenes usa el motor Python y no está instalado. Instálalo en Configuración → Modelos → Motores.',
  'packages-missing': () => 'Faltan los paquetes de Python que usa Z-Image. Actualiza el motor Python en Configuración → Modelos → Motores.',
  'config-missing': () => 'Faltan los archivos de configuración de Stable Diffusion. Reinstala o actualiza el motor Python en Configuración → Modelos → Motores.'
};

function noticeFor(status) {
  const make = NOTICES[status.state];
  return make ? make(status) : null;
}

function _outputFor(chatId, now) {
  const folder = String(chatId || 'general').replace(SAFE_SEGMENT, '_').slice(0, 80) || 'general';
  const file = `img-${now}.png`;
  return {
    file: path.join(OUTPUTS_DIR, 'images', folder, file),
    url: `/outputs/images/${folder}/${file}`
  };
}

const SKIP_NOTICES = {
  busy: 'El modelo de chat sigue ocupado y no se pudo liberar la GPU. Vuelve a intentarlo cuando termine la respuesta en curso.',
  unsafe: 'El modelo de chat actual no se puede descargar de la GPU sin cerrar la aplicación, así que no se generó la imagen.',
  error: 'No se pudo liberar la GPU del modelo de chat, así que no se generó la imagen.'
};

// Genera una imagen para el mensaje. Devuelve { ok, ... } o { ok: false, notice }.
async function generate({ message, chatId, forced = false }) {
  const d = _deps();
  const status = getStatus();
  if (status.state !== 'ready') return { ok: false, state: status.state, notice: noticeFor(status) };
  const prompt = extractPrompt(message, { forced });
  const out = _outputFor(chatId, d.now());
  const p = status.params;
  const run = await d.residency.runImageTask(() => d.sidecar.generateImage({
    prompt,
    modelPath: status.modelPath,
    outputPath: out.file,
    steps: p.steps,
    guidanceScale: p.guidanceScale,
    width: p.width,
    height: p.height,
    seed: p.seed,
    scheduler: p.scheduler
  }));
  if (!run.ran) return { ok: false, state: 'skipped', notice: SKIP_NOTICES[run.skipped] || SKIP_NOTICES.error };
  const r = run.result;
  return {
    ok: true,
    url: out.url,
    prompt,
    seed: r.seed,
    steps: r.steps,
    width: r.image.width,
    height: r.image.height,
    model: r.model,
    device: r.device,
    timings: r.timings,
    vramPeakBytes: r.vram_peak_bytes
  };
}

module.exports = { DEFAULTS, matches, extractPrompt, getStatus, noticeFor, generate, setDeps };
