'use strict';

const fs = require('fs');
const path = require('path');
const net = require('net');
const crypto = require('crypto');
const childProcess = require('child_process');
const { DATA_DIR, OUTPUTS_DIR } = require('../../config/appPaths');
const runtime = require('./python.runtime');

const HOST = '127.0.0.1';
const START_TIMEOUT_MS = 90000;
const POLL_INTERVAL_MS = 400;
const DESCRIBE_TIMEOUT_MS = 300000;
const GENERATE_TIMEOUT_MS = 600000;
const VIDEO_REQUEST_TIMEOUT_MS = 15000;
const VIDEO_START_TIMEOUT_MS = 60000;
const VIDEO_RECOVERY_ATTEMPTS = 8;
const VIDEO_RECOVERY_WAIT_MS = 5000;
const FFMPEG_BIN = path.join(__dirname, '..', '..', '..', 'ffmpeg-bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
const PEEK_CACHE_MS = 3000;
const OUTPUT_TAIL_LINES = 40;
const SCRIPT_MARK = 'tempest_sidecar';

let _proc = null;
let _port = null;
let _token = null;
let _starting = null;
let _hooksInstalled = false;
let _outputTail = [];
let _peek = { at: 0, value: null };
let _overrides = null;

function _deps() {
  return {
    spawn: childProcess.spawn,
    execFile: childProcess.execFile,
    fetch: (...args) => fetch(...args),
    runtime,
    killTree: runtime.killTree,
    pidFile: path.join(DATA_DIR, 'python-sidecar.pid'),
    ...(_overrides || {})
  };
}

function setDeps(overrides) {
  _overrides = overrides || null;
  _proc = null;
  _port = null;
  _token = null;
  _starting = null;
  _peek = { at: 0, value: null };
}

function _alive() {
  return Boolean(_proc) && _proc.exitCode === null && _proc.signalCode === null;
}

function _record(chunk) {
  for (const line of String(chunk).split(/\r?\n/)) {
    const clean = _token ? line.split(_token).join('***') : line;
    if (clean.trim()) _outputTail.push(clean.trim());
  }
  if (_outputTail.length > OUTPUT_TAIL_LINES) _outputTail = _outputTail.slice(-OUTPUT_TAIL_LINES);
}

function _tail() {
  return _outputTail.slice(-6).join(' | ');
}

function _clearPidFile() {
  try { fs.unlinkSync(_deps().pidFile); } catch { /* sin archivo */ }
}

function _killOnExit() {
  if (!_proc) return;
  _deps().killTree(_proc.pid);
  _clearPidFile();
}

function _installHooks() {
  if (_hooksInstalled) return;
  _hooksInstalled = true;
  process.on('exit', _killOnExit);
}

function _commandLineOf(pid) {
  return new Promise((resolve) => {
    const script = `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`;
    _deps().execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 15000 },
      (err, stdout) => resolve(err ? '' : String(stdout)));
  });
}

// Cierra un sidecar que quedó vivo de una sesión anterior: solo si el PID guardado
// sigue siendo un proceso cuyo comando lleva el script del sidecar.
async function reapOrphan() {
  const d = _deps();
  let saved;
  try { saved = JSON.parse(fs.readFileSync(d.pidFile, 'utf8')); } catch { return false; }
  _clearPidFile();
  if (process.platform !== 'win32' || !saved || !Number.isInteger(saved.pid)) return false;
  if (_proc && _proc.pid === saved.pid) return false;
  const commandLine = await _commandLineOf(saved.pid);
  if (!commandLine.includes(SCRIPT_MARK)) return false;
  console.warn(`[python] Se cierra un sidecar huérfano de una sesión anterior (PID ${saved.pid})`);
  d.killTree(saved.pid);
  return true;
}

function _freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, HOST, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function _headers() {
  return { Authorization: `Bearer ${_token}`, 'Content-Type': 'application/json' };
}

async function _request(method, route, body, timeoutMs) {
  const res = await _deps().fetch(`http://${HOST}:${_port}${route}`, {
    method,
    headers: _headers(),
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });
  let data = null;
  try { data = await res.json(); } catch { /* sin cuerpo JSON */ }
  if (!res.ok) {
    const detail = data && (data.detail || data.error);
    const err = new Error(`El motor Python respondió ${res.status}${detail ? `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function _waitReady(proc) {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (proc.spawnError) throw new Error(`No se pudo iniciar el motor Python: ${proc.spawnError.message}`);
    if (proc.exitCode !== null || proc.signalCode !== null) {
      throw new Error(`El motor Python se cerró al arrancar (código ${proc.exitCode ?? proc.signalCode}). ${_tail()}`.trim());
    }
    try {
      const health = await _request('GET', '/v1/health', undefined, 2000);
      if (health && health.service === 'tempest-python-sidecar') return health;
    } catch { /* aún no escucha */ }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  throw new Error(`El motor Python no respondió en ${Math.round(START_TIMEOUT_MS / 1000)} s. ${_tail()}`.trim());
}

async function _start(needsVision = true) {
  const d = _deps();
  const p = d.runtime.paths();
  if (!(needsVision ? d.runtime.isReady() : d.runtime.isInstalled())) {
    const err = new Error('El motor Python no está instalado: instálalo en Configuración → Modelos → Motores');
    err.code = 'PYTHON_MISSING';
    throw err;
  }
  await reapOrphan();
  _outputTail = [];
  _port = await _freePort();
  _token = crypto.randomBytes(32).toString('hex');
  const release = d.runtime.RELEASE;
  const proc = d.spawn(p.venvPython, ['-I', p.sidecarScript], {
    cwd: path.dirname(p.sidecarScript),
    env: {
      ...process.env,
      TEMPEST_SIDECAR_TOKEN: _token,
      TEMPEST_SIDECAR_PORT: String(_port),
      TEMPEST_VISION_MODEL_DIR: p.modelDir,
      TEMPEST_VISION_MODEL_NAME: release.model.repo,
      TEMPEST_IDLE_SECONDS: String(release.idleSeconds),
      TEMPEST_MAX_PIXELS: String(release.maxPixels),
      TEMPEST_SD15_CONFIG_DIR: p.imageConfigDir,
      TEMPEST_IMAGE_OUTPUT_DIR: path.join(OUTPUTS_DIR, 'images'),
      TEMPEST_WAN_CONFIG_DIR: p.videoConfigDir,
      TEMPEST_VIDEO_OUTPUT_DIR: path.join(OUTPUTS_DIR, 'videos'),
      TEMPEST_FFMPEG: FFMPEG_BIN,
      TEMPEST_VOICE_OUTPUT_DIR: path.join(DATA_DIR, 'dubbing'),
      TEMPEST_PARENT_PID: String(process.pid),
      HF_HOME: p.hfHome,
      HF_HUB_OFFLINE: '1',
      TRANSFORMERS_OFFLINE: '1',
      HF_HUB_DISABLE_TELEMETRY: '1'
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  _proc = proc;
  proc.once('error', (err) => { proc.spawnError = err; });
  proc.stdout.on('data', _record);
  proc.stderr.on('data', _record);
  proc.once('exit', (code) => {
    if (_proc === proc) {
      _proc = null;
      _peek = { at: 0, value: null };
      _clearPidFile();
      console.warn(`[python] El sidecar terminó (código ${code}). ${_tail()}`.trim());
    }
  });
  if (proc.pid) {
    fs.mkdirSync(path.dirname(d.pidFile), { recursive: true });
    fs.writeFileSync(d.pidFile, JSON.stringify({ pid: proc.pid, port: _port }));
  }
  _installHooks();
  try {
    const health = await _waitReady(proc);
    console.log(`[python] Sidecar listo en ${HOST}:${_port} (PID ${proc.pid}, Python ${health.python})`);
  } catch (err) {
    await stop();
    throw err;
  }
}

async function ensureRunning(needsVision = true) {
  if (_alive() && !_starting) return;
  if (!_starting) _starting = _start(needsVision).finally(() => { _starting = null; });
  return _starting;
}

async function describe({ imagePath, question = '', language = 'es', maxNewTokens = 512, temperature, repetitionPenalty }) {
  await ensureRunning();
  const data = await _request('POST', '/v1/vision/describe', {
    image_path: imagePath, question, language, max_new_tokens: maxNewTokens,
    ...(temperature !== undefined ? { temperature } : {}),
    ...(repetitionPenalty !== undefined ? { repetition_penalty: repetitionPenalty } : {})
  }, DESCRIBE_TIMEOUT_MS);
  _peek = { at: 0, value: null };
  return data;
}

async function generateImage({ prompt, negativePrompt = '', modelPath, outputPath, steps, guidanceScale, width, height, seed, scheduler }) {
  await ensureRunning(false);
  const data = await _request('POST', '/v1/image/generate', {
    prompt, negative_prompt: negativePrompt, model_path: modelPath, output_path: outputPath,
    steps, guidance_scale: guidanceScale, width, height, seed, scheduler
  }, GENERATE_TIMEOUT_MS);
  _peek = { at: 0, value: null };
  return data;
}

async function startVideo({ prompt, negativePrompt = '', transformerPath, textEncoderPath, vaePath, outputPath, width, height, frames, fps, steps, guidanceScale, flowShift, seed, audio = null }) {
  await ensureRunning(false);
  const jobId = crypto.randomBytes(16).toString('hex');
  const body = {
    job_id: jobId,
    prompt, negative_prompt: negativePrompt, transformer_path: transformerPath, text_encoder_path: textEncoderPath,
    vae_path: vaePath, output_path: outputPath, width, height, frames, fps, steps,
    guidance_scale: guidanceScale, flow_shift: flowShift, seed,
    audio: audio && {
      model_path: audio.model, vae_path: audio.vae, synchformer_path: audio.synchformer,
      clip_dir: audio.clipDir, vocoder_dir: audio.vocoderDir,
      steps: audio.steps, cfg_strength: audio.cfgStrength, seed: audio.seed
    }
  };
  let data = null;
  try {
    data = await _request('POST', '/v1/video/jobs', body, VIDEO_START_TIMEOUT_MS);
  } catch (err) {
    if (err.name !== 'TimeoutError' && err.name !== 'AbortError') throw err;
    await _recoverVideo(jobId, err);
  }
  _peek = { at: 0, value: null };
  return (data && data.job_id) || jobId;
}

async function _recoverVideo(jobId, original) {
  const sleep = _deps().sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 0; attempt < VIDEO_RECOVERY_ATTEMPTS; attempt++) {
    try {
      await videoStatus(jobId);
      console.warn('[python] El arranque del video tardó más de lo esperado; el trabajo sí comenzó');
      return;
    } catch {
      await sleep(VIDEO_RECOVERY_WAIT_MS);
    }
  }
  throw original;
}

function videoStatus(jobId) {
  if (!_alive()) return Promise.reject(new Error('El motor Python se cerró mientras generaba el video'));
  return _request('GET', `/v1/video/jobs/${encodeURIComponent(jobId)}`, undefined, VIDEO_REQUEST_TIMEOUT_MS);
}

async function cancelVideo(jobId) {
  if (!_alive()) return false;
  await _request('POST', `/v1/video/jobs/${encodeURIComponent(jobId)}/cancel`, {}, VIDEO_REQUEST_TIMEOUT_MS);
  return true;
}

async function startVoice({ modelDir, referencePath = null, items, exaggeration, cfgWeight, temperature, seed }) {
  await ensureRunning(false);
  const jobId = crypto.randomBytes(16).toString('hex');
  const data = await _request('POST', '/v1/voice/jobs', {
    job_id: jobId, model_dir: modelDir, reference_path: referencePath,
    items: items.map((i) => ({ id: i.id, text: i.text, language: i.language, output_path: i.outputPath })),
    exaggeration, cfg_weight: cfgWeight, temperature, seed
  }, VIDEO_START_TIMEOUT_MS);
  _peek = { at: 0, value: null };
  return (data && data.job_id) || jobId;
}

function voiceStatus(jobId) {
  if (!_alive()) return Promise.reject(new Error('El motor Python se cerró mientras generaba la voz'));
  return _request('GET', `/v1/voice/jobs/${encodeURIComponent(jobId)}`, undefined, VIDEO_REQUEST_TIMEOUT_MS);
}

async function cancelVoice(jobId) {
  if (!_alive()) return false;
  await _request('POST', `/v1/voice/jobs/${encodeURIComponent(jobId)}/cancel`, {}, VIDEO_REQUEST_TIMEOUT_MS);
  return true;
}

async function unload() {
  if (!_alive()) return false;
  try {
    const data = await _request('POST', '/v1/unload', {}, 15000);
    _peek = { at: 0, value: null };
    if (data && data.unloaded) console.log('[python] Modelo de visión descargado de la GPU');
    return Boolean(data && data.unloaded);
  } catch (err) {
    console.warn(`[python] No se pudo descargar el modelo de visión: ${err.message}`);
    return false;
  }
}

// Estado sin arrancar nada: null si el sidecar no corre.
async function peek() {
  if (!_alive()) return null;
  if (Date.now() - _peek.at < PEEK_CACHE_MS) return _peek.value;
  let value = null;
  try { value = await _request('GET', '/v1/health', undefined, 800); } catch { value = null; }
  _peek = { at: Date.now(), value };
  return value;
}

async function stop() {
  const proc = _proc;
  _proc = null;
  _peek = { at: 0, value: null };
  if (proc && proc.exitCode === null && proc.signalCode === null) {
    const exited = new Promise((resolve) => proc.once('exit', resolve));
    _deps().killTree(proc.pid);
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
  }
  _clearPidFile();
}

function getStatus() {
  return { running: _alive(), pid: _alive() ? _proc.pid : null, port: _alive() ? _port : null };
}

module.exports = { ensureRunning, describe, generateImage, startVideo, videoStatus, cancelVideo, startVoice, voiceStatus, cancelVoice, unload, peek, stop, reapOrphan, getStatus, setDeps };
