'use strict';

const fs = require('fs');
const path = require('path');
const { OUTPUTS_DIR } = require('../config/appPaths');

const DEFAULTS = {
  width: 512, height: 288, frames: 33, fps: 16, steps: 25, guidanceScale: 5, flowShift: 3, seed: -1,
  negativePrompt: 'blurry, low quality, static, distorted, deformed, watermark, text'
};
const PIECES = ['transformer', 'textEncoder', 'vae'];
const POLL_INTERVAL_MS = 1500;
const MAX_DURATION_MS = 45 * 60 * 1000;
const MAX_POLL_FAILURES = 5;
const SAFE_SEGMENT = /[^A-Za-z0-9_-]/g;

const NOTICES = {
  'no-model': 'A «Crear video» le falta alguna pieza del modelo: se necesitan el modelo de video, el codificador de texto y el VAE.',
  'python-missing': 'La generación de video usa el motor Python y no está instalado. Instálalo en Configuración → Modelos → Motores.',
  'config-missing': 'Faltan los archivos de configuración de video. Reinstala o actualiza el motor Python en Configuración → Modelos → Motores.'
};
const SKIP_NOTICES = {
  busy: 'El modelo de chat sigue ocupado y no se pudo liberar la GPU. Vuelve a intentarlo cuando termine la respuesta en curso.',
  unsafe: 'El modelo de chat actual no se puede descargar de la GPU sin cerrar la aplicación, así que no se generó el video.',
  error: 'No se pudo liberar la GPU del modelo de chat, así que no se generó el video.'
};

let _overrides = null;

function _deps() {
  return {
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
  if (!d.runtime.videoConfigReady(p)) return { state: 'config-missing' };
  return { state: 'ready' };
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

async function generate({ prompt, chatId, pieces, params = {}, onProgress = null, signal = null }) {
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
      seed: p.seed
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
    elapsedMs: job.elapsed_ms,
    vramPeakBytes: r.vram_peak_bytes
  };
}

module.exports = { DEFAULTS, getStatus, generate, setDeps };
