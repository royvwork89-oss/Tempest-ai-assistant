'use strict';

const fs = require('fs');
const path = require('path');
const { OUTPUTS_DIR } = require('../config/appPaths');
const { TRIGGERS } = require('./model.router/function.registry');

const DEFAULTS = {
  width: 512, height: 288, frames: 33, fps: 16, steps: 25, guidanceScale: 5, flowShift: 3, seed: -1,
  negativePrompt: 'blurry, low quality, static, distorted, deformed, watermark, text'
};
const PIECES = ['transformer', 'textEncoder', 'vae'];
const POLL_INTERVAL_MS = 1500;
const MAX_DURATION_MS = 45 * 60 * 1000;
const MAX_POLL_FAILURES = 12;
const SAFE_SEGMENT = /[^A-Za-z0-9_-]/g;

const NOTICES = {
  off: (s) => `La creación de videos está desactivada${s.profileName ? ` en el perfil «${s.profileName}»` : ''}. Actívala con la casilla «Crear video» en Configuración → Modelos → Perfiles; si el perfil no la trae, clónalo y actívala en el clon. Mientras tanto no puedo crear videos.`,
  'model-missing': 'El modelo de «Crear video» no está descargado completo. Descárgalo en Configuración → Modelos.',
  'no-model': 'A «Crear video» le falta alguna pieza del modelo: se necesitan el modelo de video, el codificador de texto y el VAE.',
  'python-missing': 'La generación de video usa el motor Python y no está instalado. Instálalo en Configuración → Modelos → Motores.',
  'packages-missing': 'Faltan los paquetes de Python que usa este modelo de video. Actualiza el motor Python en Configuración → Modelos → Motores.',
  'config-missing': 'Faltan los archivos de configuración de video. Reinstala o actualiza el motor Python en Configuración → Modelos → Motores.'
};
const SKIP_NOTICES = {
  busy: 'El modelo de chat sigue ocupado y no se pudo liberar la GPU. Vuelve a intentarlo cuando termine la respuesta en curso.',
  unsafe: 'El modelo de chat actual no se puede descargar de la GPU sin cerrar la aplicación, así que no se generó el video.',
  error: 'No se pudo liberar la GPU del modelo de chat, así que no se generó el video.'
};

const SOUND_DEFAULTS = { steps: 25, cfgStrength: 4.5, seed: -1 };
const SOUND_NOTICES = {
  off: 'El video salió sin sonido: la función «Sonido para video» está apagada en este perfil.',
  'no-model': 'El video salió sin sonido: a «Sonido para video» le falta elegir el modelo.',
  'model-missing': 'El video salió sin sonido: el modelo de sonido no está descargado completo. Descárgalo en Configuración → Modelos → Perfiles.',
  'python-missing': 'El video salió sin sonido: el motor Python no está instalado.',
  'packages-missing': 'El video salió sin sonido: faltan los paquetes de Python del sonido. Actualiza el motor Python en Configuración → Modelos → Motores.'
};

let _overrides = null;

function _deps() {
  return {
    profiles: require('./profiles/profile.service'),
    catalog: require('./localai/models.catalog'),
    runtime: require('./engine/python.runtime'),
    sidecar: require('./engine/python.sidecar'),
    residency: require('./engine/gpu.residency'),
    fileExists: fs.existsSync,
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    ...(_overrides || {})
  };
}

function setDeps(overrides) {
  _overrides = overrides || null;
}

function getStatus(pieces) {
  const d = _deps();
  if (!PIECES.every((key) => pieces && pieces[key] && d.fileExists(pieces[key]))) return { state: 'no-model' };
  const p = d.runtime.paths();
  if (!d.runtime.isInstalled(p)) return { state: 'python-missing' };
  if (pieces.transformer.toLowerCase().endsWith('.gguf')) {
    if (!d.runtime.zimageReady(p)) return { state: 'packages-missing' };
  } else if (!d.runtime.videoConfigReady(p)) return { state: 'config-missing' };
  return { state: 'ready' };
}

// Quita la frase que dispara la función y deja la descripción del video.
function extractPrompt(message, { forced = false } = {}) {
  const text = String(message || '').trim();
  if (forced && text.search(TRIGGERS.videoGen) !== 0) return text;
  const cleaned = text.replace(TRIGGERS.videoGen, ' ').replace(/^[\s,:;.\-–]*(?:de\s+|del\s+|que\s+)?/i, '').replace(/\s+/g, ' ').trim();
  return cleaned || text;
}

function matches(message) {
  return TRIGGERS.videoGen.test(String(message || ''));
}

function _noticeText(state, extra) {
  const notice = NOTICES[state];
  return typeof notice === 'function' ? notice(extra || {}) : notice || null;
}

// Estado de la función en el perfil activo: { state, pieces, params, profileName }.
function getProfileStatus() {
  const d = _deps();
  const profile = d.profiles.getActiveProfile();
  const fn = profile && profile.functions && profile.functions.videoGen;
  const profileName = profile ? profile.name : null;
  if (!fn || fn.enabled !== true) return { state: 'off', profileName };
  let pieces = { transformer: fn.model && fn.model.path, textEncoder: fn.textEncoderPath, vae: fn.vaePath };
  if (!pieces.transformer && fn.model && fn.model.modelId) {
    pieces = d.catalog.resolveVideoPieces(fn.model.modelId) || {};
    const files = [...PIECES.map((key) => pieces[key]), ...d.catalog.resolveCatalogExtraPaths(fn.model.modelId)];
    if (!files.every((file) => file && d.fileExists(file))) return { state: 'model-missing', profileName };
  }
  const params = {};
  for (const key of Object.keys(DEFAULTS)) {
    const value = fn.params && fn.params[key] && fn.params[key].value;
    if (value !== undefined && value !== null) params[key] = value;
  }
  return { ...getStatus(pieces), pieces, params, profileName };
}

// Estado de «Sonido para video» en el perfil activo.
function getSoundStatus() {
  const d = _deps();
  const profile = d.profiles.getActiveProfile();
  const fn = profile && profile.functions && profile.functions.videoSound;
  if (!fn || fn.enabled !== true) return { state: 'off' };
  const modelId = fn.model && fn.model.modelId;
  const pieces = modelId ? d.catalog.resolveSoundPieces(modelId) : null;
  if (!pieces) return { state: 'no-model' };
  if (![pieces.model, ...d.catalog.resolveCatalogExtraPaths(modelId)].every((file) => d.fileExists(file))) return { state: 'model-missing' };
  const p = d.runtime.paths();
  if (!d.runtime.isInstalled(p)) return { state: 'python-missing' };
  if (!d.runtime.audioReady(p)) return { state: 'packages-missing' };
  const params = {};
  for (const [key, fallback] of Object.entries(SOUND_DEFAULTS)) {
    const value = fn.params && fn.params[key] && fn.params[key].value;
    params[key] = value === undefined || value === null ? fallback : value;
  }
  return { state: 'ready', audio: { ...pieces, ...params } };
}

// Genera el video que pide el mensaje con el perfil activo.
async function generateFromMessage({ message, chatId, onProgress, signal, forced = false }) {
  const status = getProfileStatus();
  if (status.state !== 'ready') return { ok: false, state: status.state, notice: _noticeText(status.state, status) };
  const text = String(message || '');
  const muted = TRIGGERS.soundMute.test(text);
  const sound = muted ? { state: 'muted' } : getSoundStatus();
  const prompt = extractPrompt(muted ? text.replace(TRIGGERS.soundMute, ' ') : text, { forced });
  const result = await generate({ prompt, chatId, pieces: status.pieces, params: status.params, audio: sound.audio || null, onProgress, signal });
  if (!result.ok) return result;
  if (sound.state !== 'ready') return { ...result, sound: sound.state, soundNotice: SOUND_NOTICES[sound.state] || null };
  return result;
}

function _outputFor(chatId, now) {
  const folder = String(chatId || 'general').replace(SAFE_SEGMENT, '_').slice(0, 80) || 'general';
  const file = `vid-${now}.mp4`;
  return {
    file: path.join(OUTPUTS_DIR, 'videos', folder, file),
    url: `/outputs/videos/${folder}/${file}`
  };
}

async function _follow(d, jobId, { onProgress, signal }) {
  const started = d.now();
  let failures = 0;
  let cancelSent = false;
  let last = '';
  for (;;) {
    const overdue = d.now() - started > MAX_DURATION_MS;
    if (!cancelSent && ((signal && signal.aborted) || overdue)) {
      cancelSent = true;
      await d.sidecar.cancelVideo(jobId).catch((err) => console.warn(`[video] No se pudo cancelar: ${err.message}`));
    }
    let job = null;
    try {
      job = await d.sidecar.videoStatus(jobId);
      failures = 0;
    } catch (err) {
      failures++;
      if (failures >= MAX_POLL_FAILURES) throw err;
    }
    if (job) {
      const mark = `${job.status} ${job.stage} ${job.step}`;
      if (onProgress && job.status === 'running' && mark !== last) {
        onProgress({ kind: 'video', stage: job.stage, step: job.step, steps: job.steps, elapsedMs: job.elapsed_ms });
      }
      last = mark;
      if (job.status !== 'running') return { ...job, overdue };
    }
    await d.sleep(POLL_INTERVAL_MS);
  }
}

async function generate({ prompt, chatId, pieces, params = {}, audio = null, onProgress = null, signal = null }) {
  const d = _deps();
  const status = getStatus(pieces);
  if (status.state !== 'ready') return { ok: false, state: status.state, notice: NOTICES[status.state] };
  const text = String(prompt || '').trim();
  if (!text) return { ok: false, state: 'no-prompt', notice: 'Describe qué quieres ver en el video.' };
  if (signal && signal.aborted) return { ok: false, state: 'cancelled', notice: null };
  const p = { ...DEFAULTS, ...params };
  const out = _outputFor(chatId, d.now());

  const run = await d.residency.runImageTask(async () => {
    const jobId = await d.sidecar.startVideo({
      prompt: text,
      negativePrompt: p.negativePrompt,
      transformerPath: pieces.transformer,
      textEncoderPath: pieces.textEncoder,
      vaePath: pieces.vae,
      outputPath: out.file,
      width: p.width,
      height: p.height,
      frames: p.frames,
      fps: p.fps,
      steps: p.steps,
      guidanceScale: p.guidanceScale,
      flowShift: p.flowShift,
      seed: p.seed,
      audio
    });
    return _follow(d, jobId, { onProgress, signal });
  });
  if (!run.ran) return { ok: false, state: 'skipped', notice: SKIP_NOTICES[run.skipped] || SKIP_NOTICES.error };

  const job = run.result;
  if (job.status === 'cancelled') {
    return { ok: false, state: 'cancelled', notice: job.overdue ? 'El video tardó demasiado y se canceló.' : null };
  }
  if (job.status !== 'done') return { ok: false, state: 'error', notice: `No se pudo generar el video: ${job.error || 'error desconocido'}.` };
  const r = job.result;
  return {
    ok: true,
    url: out.url,
    prompt: text,
    seed: r.seed,
    steps: r.steps,
    width: r.video.width,
    height: r.video.height,
    frames: r.video.frames,
    fps: r.video.fps,
    model: r.model,
    sound: r.audio ? r.audio.status : null,
    soundReason: r.audio && r.audio.reason ? r.audio.reason : null,
    soundNotice: r.audio && r.audio.status === 'error' ? `El video salió sin sonido porque falló el audio: ${r.audio.reason}.` : null,
    elapsedMs: job.elapsed_ms,
    vramPeakBytes: r.vram_peak_bytes
  };
}

module.exports = { DEFAULTS, matches, extractPrompt, getStatus, getProfileStatus, getSoundStatus, generate, generateFromMessage, setDeps };
