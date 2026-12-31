'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');
const { APP_DATA_DIR } = require('../../config/appPaths');
const { assertEngine } = require('./engine.interface');
const { trimHistory } = require('./history.trim');

const KEEP_ALIVE = '30m';
const PING_TIMEOUT_MS = 1500;
const START_TIMEOUT_MS = 60000;
const POLL_INTERVAL_MS = 300;
const UNLOAD_CONFIRM_MS = 8000;
const PRELOAD_TIMEOUT_MS = 600000;
const CREATE_TIMEOUT_MS = 900000;
const STOP_TIMEOUT_MS = 8000;
const OUTPUT_TAIL_LINES = 40;
const MODEL_PREFIX = 'tempest-';

let _proc = null;
let _exitPromise = null;
let _hooksInstalled = false;
let _outputTail = [];
let _state = 'idle';
let _error = null;
let _modelPath = null;
let _modelName = null;
let _loadOptions = {};
let _gpuLayers = null;
let _version = null;
let _transition = Promise.resolve();

function _vision() {
  return require('../attachment/vision.service');
}

function _baseUrl() {
  return String(_vision().OLLAMA_URL).replace(/\/+$/, '');
}

function _isLoopback(url) {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  } catch { return false; }
}

function _hostEnv(url) {
  try { return new URL(url).host; } catch { return null; }
}

function describe() {
  return { id: 'ollama', version: _version };
}

function _recordOutput(chunk) {
  for (const line of String(chunk).split(/\r?\n/)) {
    if (line.trim()) _outputTail.push(line.trim());
  }
  if (_outputTail.length > OUTPUT_TAIL_LINES) _outputTail = _outputTail.slice(-OUTPUT_TAIL_LINES);
}

function _tailText() {
  return _outputTail.slice(-6).join(' | ');
}

function _killTreeSync(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      childProcess.spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      process.kill(pid, 'SIGKILL');
    }
  } catch { /* ya terminó */ }
}

function _killOnExit() {
  if (_proc) _killTreeSync(_proc.pid);
}

function _installHooks() {
  if (_hooksInstalled) return;
  _hooksInstalled = true;
  process.on('exit', _killOnExit);
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      _killOnExit();
      process.exit(signal === 'SIGINT' ? 130 : 143);
    });
  }
}

async function _stopSpawned() {
  const proc = _proc;
  if (!proc) return;
  const exited = _exitPromise;
  _proc = null;
  _exitPromise = null;
  if (proc.exitCode === null && proc.signalCode === null) {
    if (process.platform === 'win32') {
      await new Promise((resolve) => {
        childProcess.execFile('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => resolve());
      });
    } else {
      try { proc.kill('SIGTERM'); } catch { /* ya terminó */ }
    }
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, STOP_TIMEOUT_MS))]);
    if (proc.exitCode === null && proc.signalCode === null) _killTreeSync(proc.pid);
  }
}

function _errorText(body) {
  if (!body) return '';
  const detail = body.error;
  if (!detail) return '';
  return typeof detail === 'string' ? detail : (detail.message || JSON.stringify(detail));
}

async function _fetchJson(urlPath, options = {}) {
  const res = await fetch(`${_baseUrl()}${urlPath}`, options);
  let body = null;
  try { body = await res.json(); } catch { /* sin cuerpo JSON */ }
  if (!res.ok) {
    const detail = _errorText(body);
    throw new Error(`Ollama respondió ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  if (body && body.error) throw new Error(`Ollama: ${_errorText(body)}`);
  return body;
}

async function _errorFromResponse(res) {
  let detail = '';
  try { detail = _errorText(await res.json()); } catch { /* sin cuerpo JSON */ }
  return new Error(`Ollama respondió ${res.status}${detail ? `: ${detail}` : ''}`);
}

async function _ping() {
  try {
    const body = await _fetchJson('/api/version', { signal: AbortSignal.timeout(PING_TIMEOUT_MS) });
    if (body && typeof body.version === 'string') _version = body.version;
    return true;
  } catch { return false; }
}

async function inspectInstall() {
  const bin = await _vision().resolveOllamaBin();
  const serving = await _ping();
  const url = _baseUrl();
  let note;
  if (serving) note = `Sirviendo en ${url}`;
  else if (bin) note = 'Instalado, servidor detenido (se inicia al cargar un modelo)';
  else note = 'No instalado';
  return {
    installed: Boolean(bin),
    serving,
    usable: serving || (Boolean(bin) && _isLoopback(url)),
    version: _version,
    url,
    exePath: bin || null,
    note
  };
}

async function _ensureServer() {
  if (await _ping()) return;
  const url = _baseUrl();
  const bin = await _vision().resolveOllamaBin();
  if (!bin) throw new Error(`Ollama no responde en ${url} y no se encontró el ejecutable para iniciarlo`);
  if (!_isLoopback(url)) throw new Error(`Ollama no responde en ${url}; solo se inicia automáticamente un servidor local`);

  await _stopSpawned();
  _outputTail = [];
  const proc = childProcess.spawn(bin, ['serve'], {
    env: { ...process.env, OLLAMA_HOST: _hostEnv(url) || process.env.OLLAMA_HOST },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  _proc = proc;
  _installHooks();
  proc.stdout.on('data', _recordOutput);
  proc.stderr.on('data', _recordOutput);
  _exitPromise = new Promise((resolve) => proc.once('exit', resolve));
  proc.once('error', (err) => { proc.spawnError = err; });
  proc.once('exit', () => {
    if (_proc === proc) {
      _proc = null;
      _exitPromise = null;
      if (_state === 'ready' || _state === 'loading') {
        _state = 'error';
        _error = `Ollama se cerró inesperadamente. ${_tailText()}`.trim();
        _modelPath = null;
        _modelName = null;
      }
    }
  });

  const deadline = Date.now() + START_TIMEOUT_MS;
  try {
    while (Date.now() < deadline) {
      if (proc.spawnError) throw new Error(`No se pudo iniciar Ollama: ${proc.spawnError.message}`);
      if (proc.exitCode !== null || proc.signalCode !== null) {
        throw new Error(`Ollama se cerró al arrancar (código ${proc.exitCode ?? proc.signalCode}). ${_tailText()}`.trim());
      }
      if (await _ping()) return;
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
    throw new Error(`Ollama no respondió en ${Math.round(START_TIMEOUT_MS / 1000)} s. ${_tailText()}`.trim());
  } catch (err) {
    await _stopSpawned();
    throw err;
  }
}

function _slug(modelPath) {
  const base = path.basename(modelPath).replace(/\.gguf$/i, '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-._]+|[-._]+$/g, '');
  return (base || 'modelo').slice(0, 40).replace(/[-._]+$/, '') || 'modelo';
}

function modelNameFor(modelPath) {
  const st = fs.statSync(modelPath);
  const hash = crypto.createHash('sha1').update(`${path.resolve(modelPath)}:${st.size}:${st.mtimeMs}`).digest('hex').slice(0, 8);
  return `${MODEL_PREFIX}${_slug(modelPath)}-${hash}`;
}

async function _listModelNames() {
  const body = await _fetchJson('/api/tags', { signal: AbortSignal.timeout(10000) });
  return Array.isArray(body && body.models) ? body.models.map((m) => m.name || m.model) : [];
}

async function _runningNames() {
  const body = await _fetchJson('/api/ps', { signal: AbortSignal.timeout(10000) });
  return Array.isArray(body && body.models) ? body.models.map((m) => m.name || m.model) : [];
}

function _sameName(a, b) {
  const norm = (n) => (String(n).includes(':') ? String(n) : `${n}:latest`);
  return norm(a) === norm(b);
}

async function _ensureRegistered(modelPath, name) {
  const names = await _listModelNames();
  if (names.some((n) => _sameName(n, name))) return;
  const bin = await _vision().resolveOllamaBin();
  if (!bin) throw new Error('No se encontró el ejecutable de Ollama para registrar el modelo');

  const dir = path.join(APP_DATA_DIR, 'ollama');
  fs.mkdirSync(dir, { recursive: true });
  const modelfile = path.join(dir, `${name}.Modelfile`);
  fs.writeFileSync(modelfile, `FROM ${path.resolve(modelPath).replace(/\\/g, '/')}\n`);
  try {
    await new Promise((resolve, reject) => {
      childProcess.execFile(bin, ['create', name, '-f', modelfile], {
        windowsHide: true,
        timeout: CREATE_TIMEOUT_MS,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, OLLAMA_HOST: _hostEnv(_baseUrl()) || process.env.OLLAMA_HOST }
      }, (err, stdout, stderr) => {
        if (!err) return resolve();
        const text = String(stderr || stdout || err.message).trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' | ');
        reject(new Error(`ollama create falló: ${text}`));
      });
    });
  } finally {
    try { fs.unlinkSync(modelfile); } catch { /* ya no está */ }
  }
}

function _optionsFor(contextSize, gpuLayers) {
  const options = {};
  if (Number(contextSize) > 0) options.num_ctx = Math.floor(Number(contextSize));
  if (Number.isInteger(gpuLayers) && gpuLayers >= 0) options.num_gpu = gpuLayers;
  return options;
}

async function _releaseModel(name) {
  await _fetchJson('/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: name, keep_alive: 0 }),
    signal: AbortSignal.timeout(30000)
  });
  const deadline = Date.now() + UNLOAD_CONFIRM_MS;
  while (Date.now() < deadline) {
    const running = await _runningNames();
    if (!running.some((n) => _sameName(n, name))) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('Ollama no descargó el modelo de la memoria a tiempo');
}

function _serialize(task) {
  const run = _transition.then(task);
  _transition = run.catch(() => {});
  return run;
}

async function load(modelPath, opts = {}) {
  return _serialize(async () => {
    _state = 'loading';
    _error = null;
    try {
      if (!modelPath || !fs.existsSync(modelPath)) throw new Error('El archivo del modelo no existe');
      await _ensureServer();
      const name = modelNameFor(modelPath);

      if (_modelName && !_sameName(_modelName, name)) {
        const previous = _modelName;
        _modelName = null;
        _modelPath = null;
        try { await _releaseModel(previous); } catch (err) { console.warn(`[ollama] No se pudo descargar el modelo anterior: ${err.message}`); }
      }

      await _ensureRegistered(modelPath, name);
      const options = _optionsFor(opts.contextSize, opts.gpuLayers);
      await _fetchJson('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: name, prompt: '', stream: false, keep_alive: KEEP_ALIVE, options }),
        signal: AbortSignal.timeout(PRELOAD_TIMEOUT_MS)
      });

      _modelPath = modelPath;
      _modelName = name;
      _loadOptions = options;
      _gpuLayers = Number.isInteger(opts.gpuLayers) ? opts.gpuLayers : null;
      _state = 'ready';
    } catch (err) {
      _state = 'error';
      _error = err.message;
      _modelPath = null;
      _modelName = null;
      _gpuLayers = null;
      await _stopSpawned();
      throw err;
    }
  });
}

async function unload() {
  return _serialize(async () => {
    const name = _modelName;
    let failure = null;
    if (name) {
      try {
        if (await _ping()) await _releaseModel(name);
      } catch (err) { failure = err; }
    }
    // El servidor sigue vivo: Visión lo usa justo después de liberar el modelo de chat.
    if (failure) await _stopSpawned();
    _state = 'idle';
    _error = null;
    _modelPath = null;
    _modelName = null;
    _loadOptions = {};
    _gpuLayers = null;
    if (failure) throw failure;
  });
}

function getStatus() {
  if (_state === 'idle') return { status: 'error', error: 'Sin modelo cargado', progress: 0 };
  return { status: _state, error: _state === 'error' ? _error : null, progress: _state === 'ready' ? 1 : 0 };
}

function getProcessInfo() {
  return {
    state: _state,
    spawned: Boolean(_proc),
    pid: _proc ? _proc.pid : null,
    url: _baseUrl(),
    modelName: _modelName
  };
}

function getLoadedModelInfo() {
  if (_state !== 'ready' || !_modelPath) return null;
  let sizeBytes = 0;
  try { sizeBytes = fs.statSync(_modelPath).size; } catch { /* sin tamaño */ }
  return { path: _modelPath, sizeBytes, gpuLayers: _gpuLayers };
}

function countTokens(text) {
  return Math.ceil((text || '').length / 3.5);
}

function _buildBody(messages, options, stream) {
  return {
    model: _modelName,
    messages: trimHistory(messages, options.maxHistoryTokens, countTokens)
      .map((m) => ({ role: m.role, content: typeof m.content === 'string' ? m.content : String(m.content ?? '') })),
    stream,
    keep_alive: KEEP_ALIVE,
    options: {
      temperature: options.temperature ?? 0.35,
      top_p: options.topP ?? 0.9,
      repeat_penalty: options.repeatPenalty ?? 1.18,
      num_predict: options.maxTokens ?? 1024,
      ..._loadOptions
    }
  };
}

function _assertReady() {
  if (_state !== 'ready') throw new Error(`Modelo no disponible (${_state === 'idle' ? 'error' : _state})`);
}

function _isAbort(err, options) {
  return err.name === 'AbortError' || (options.signal && options.signal.aborted);
}

function _connectionFailure(err) {
  _state = 'error';
  _error = `Ollama no responde en ${_baseUrl()}`;
  _modelPath = null;
  _modelName = null;
  return new Error(`${_error}: ${err.cause && err.cause.code ? err.cause.code : err.message}`);
}

async function _post(body, options) {
  try {
    return await fetch(`${_baseUrl()}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: options.signal
    });
  } catch (err) {
    if (_isAbort(err, options)) throw err;
    throw _connectionFailure(err);
  }
}

async function generate(messages, options = {}) {
  _assertReady();
  const res = await _post(_buildBody(messages, options, false), options);
  if (!res.ok) throw await _errorFromResponse(res);
  const json = await res.json();
  if (json && json.error) throw new Error(`Ollama: ${_errorText(json)}`);
  const content = json && json.message && json.message.content;
  if (typeof content !== 'string') throw new Error('Ollama devolvió una respuesta sin contenido');
  return content;
}

async function* stream(messages, options = {}) {
  _assertReady();
  let res;
  try {
    res = await _post(_buildBody(messages, options, true), options);
  } catch (err) {
    if (_isAbort(err, options)) return;
    throw err;
  }
  if (!res.ok) throw await _errorFromResponse(res);

  const decoder = new TextDecoder();
  let buffer = '';
  const parseLine = (raw) => {
    const line = raw.trim();
    if (!line) return null;
    try { return JSON.parse(line); } catch { return null; }
  };
  try {
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const parsed = parseLine(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        if (!parsed) continue;
        if (parsed.error) throw new Error(`Ollama: ${_errorText(parsed)}`);
        const text = parsed.message && parsed.message.content;
        if (typeof text === 'string' && text) yield text;
        if (parsed.done) {
          options.onFinish?.({ reason: parsed.done_reason === 'length' ? 'length' : 'stop' });
          return;
        }
      }
    }
    const last = parseLine(buffer);
    if (last && last.error) throw new Error(`Ollama: ${_errorText(last)}`);
    if (last && last.message && typeof last.message.content === 'string' && last.message.content) yield last.message.content;
    if (last && last.done) options.onFinish?.({ reason: last.done_reason === 'length' ? 'length' : 'stop' });
  } catch (err) {
    if (_isAbort(err, options)) return;
    throw err;
  }
}

function _nodeEngine() {
  return require('./nodeLlamaCpp.engine');
}

async function detectHardware() {
  return _nodeEngine().detectHardware();
}

async function inspectModel(modelPath) {
  return _nodeEngine().inspectModel(modelPath);
}

async function estimate(opts) {
  return _nodeEngine().estimate(opts);
}

module.exports = assertEngine({
  id: 'ollama',
  describe,
  detectHardware,
  inspectModel,
  estimate,
  load,
  unload,
  getStatus,
  getLoadedModelInfo,
  generate,
  stream,
  countTokens,
  inspectInstall,
  getProcessInfo,
  modelNameFor
});
