'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');
const settings = require('../settings.service');
const { engineDir } = require('../../config/appPaths');
const { assertEngine } = require('./engine.interface');
const { trimHistory } = require('./history.trim');

const HOST = '127.0.0.1';
const START_TIMEOUT_MS = 120000;
const POLL_INTERVAL_MS = 300;
const STOP_TIMEOUT_MS = 8000;
const OUTPUT_TAIL_LINES = 40;
const CHECKSUM_FILE = /checksums.*\.txt$/i;

let _proc = null;
let _spawned = null;
let _state = 'idle';
let _error = null;
let _modelPath = null;
let _modelName = null;
let _exitPromise = null;
let _hooksInstalled = false;
let _outputTail = [];
let _hashCache = null;
let _transition = Promise.resolve();

function _baseUrl(port = settings.getLocalAiPort()) {
  return `http://${HOST}:${port}`;
}

function _dataDir() {
  const dir = engineDir('localai');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function _stageModel(modelPath, contextSize) {
  const dir = path.join(_dataDir(), 'models');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.basename(modelPath);
  const name = file.replace(/\.gguf$/i, '');
  const dest = path.join(dir, file);
  const source = fs.statSync(modelPath);
  let current = null;
  try { current = fs.statSync(dest); } catch { /* aún no existe */ }
  if (!current || current.size !== source.size) {
    try { fs.rmSync(dest, { force: true }); } catch { /* se reemplaza abajo */ }
    try {
      fs.linkSync(modelPath, dest);
    } catch {
      // Entre discos no hay enlace duro: copia sin bloquear el servidor.
      await fs.promises.copyFile(modelPath, `${dest}.part`);
      fs.renameSync(`${dest}.part`, dest);
    }
  }
  const lines = [
    `name: ${JSON.stringify(name)}`,
    'backend: llama-cpp',
    'f16: true'
  ];
  if (contextSize) lines.push(`context_size: ${contextSize}`);
  lines.push('parameters:', `  model: ${JSON.stringify(file)}`, 'template:', '  use_tokenizer_template: true', '');
  const yamlPath = path.join(dir, `${name}.yaml`);
  const text = lines.join('\n');
  let previous = null;
  try { previous = fs.readFileSync(yamlPath, 'utf8'); } catch { /* aún no existe */ }
  if (previous !== text) fs.writeFileSync(yamlPath, text);
  return { dir, name };
}

function _versionFromName(name) {
  const match = /v(\d+\.\d+(?:\.\d+)?)/i.exec(name || '');
  return match ? match[1] : null;
}

function describe() {
  const exe = settings.getLocalAiExePath();
  return { id: 'localai', version: exe ? _versionFromName(path.basename(exe)) : null };
}

function _sha256(filePath) {
  const st = fs.statSync(filePath);
  const key = `${filePath}:${st.size}:${st.mtimeMs}`;
  if (_hashCache && _hashCache.key === key) return Promise.resolve(_hashCache.hash);
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(filePath)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => {
        const digest = hash.digest('hex');
        _hashCache = { key, hash: digest };
        resolve(digest);
      });
  });
}

function _readChecksumFor(exePath) {
  const dir = path.dirname(exePath);
  const name = path.basename(exePath).toLowerCase();
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => CHECKSUM_FILE.test(f)); } catch { return { file: null, hash: null }; }
  for (const file of files) {
    let text;
    try { text = fs.readFileSync(path.join(dir, file), 'utf8'); } catch { continue; }
    for (const line of text.split(/\r?\n/)) {
      const match = /^([0-9a-f]{64})\s+\*?(.+?)\s*$/i.exec(line.trim());
      if (match && path.basename(match[2]).toLowerCase() === name) {
        return { file, hash: match[1].toLowerCase() };
      }
    }
  }
  return { file: files[0] || null, hash: null };
}

// status: 'missing' | 'unverified' | 'mismatch' | 'verified'
async function inspectInstall() {
  const exePath = settings.getLocalAiExePath();
  const base = { exePath, port: settings.getLocalAiPort(), version: null, checksumFile: null };
  if (!exePath) return { ...base, installed: false, status: 'missing', note: 'Sin ruta configurada' };
  let stat = null;
  try { stat = fs.statSync(exePath); } catch { /* ausente */ }
  if (!stat || !stat.isFile()) return { ...base, installed: false, status: 'missing', note: 'No se encontró el ejecutable' };

  const version = _versionFromName(path.basename(exePath));
  const expected = _readChecksumFor(exePath);
  if (!expected.hash) {
    return { ...base, installed: true, status: 'unverified', version, checksumFile: expected.file, note: 'Sin archivo de checksums junto al ejecutable' };
  }
  const actual = await _sha256(exePath);
  if (actual !== expected.hash) {
    return { ...base, installed: true, status: 'mismatch', version, checksumFile: expected.file, note: 'El sha256 no coincide con el archivo de checksums' };
  }
  return { ...base, installed: true, status: 'verified', version, checksumFile: expected.file, note: 'sha256 verificado' };
}

function _authHeaders() {
  return _spawned && _spawned.apiKey ? { Authorization: `Bearer ${_spawned.apiKey}` } : {};
}

function _recordOutput(chunk) {
  const key = _spawned && _spawned.apiKey;
  for (const line of String(chunk).split(/\r?\n/)) {
    const clean = key ? line.split(key).join('***') : line;
    if (clean.trim()) _outputTail.push(clean.trim());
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
  if (!_proc) return;
  _killTreeSync(_proc.pid);
  _clearPidFile();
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

function _pidFile() {
  return path.join(_dataDir(), 'localai.pid');
}

function _clearPidFile() {
  try { fs.unlinkSync(_pidFile()); } catch { /* sin archivo */ }
}

// Si el backend anterior murió sin poder cerrar a LocalAI, su ejecutable sigue vivo: se
// cierra solo si el PID guardado sigue siendo un proceso con el mismo nombre de imagen.
async function _reapOrphan() {
  let saved;
  try { saved = JSON.parse(fs.readFileSync(_pidFile(), 'utf8')); } catch { return; }
  _clearPidFile();
  if (process.platform !== 'win32' || !saved || !Number.isInteger(saved.pid) || !saved.image) return;
  const listing = await new Promise((resolve) => {
    childProcess.execFile('tasklist', ['/FI', `PID eq ${saved.pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true }, (err, stdout) => resolve(err ? '' : stdout));
  });
  if (listing.toLowerCase().includes(`"${saved.image.toLowerCase()}"`)) {
    console.warn(`[localai] Se cierra un LocalAI huérfano de una sesión anterior (PID ${saved.pid})`);
    _killTreeSync(saved.pid);
  }
}

function _isPortBusy(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: HOST, port });
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
  });
}

async function _stopProcess() {
  const proc = _proc;
  if (!proc) return;
  const exited = _exitPromise;
  _proc = null;
  _spawned = null;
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
  _clearPidFile();
}

async function _fetchJson(url, options = {}) {
  const res = await fetch(url, options);
  let body = null;
  try { body = await res.json(); } catch { /* sin cuerpo JSON */ }
  if (!res.ok) {
    const detail = body && body.error && (body.error.message || body.error);
    throw new Error(`LocalAI respondió ${res.status}${detail ? `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
  }
  return body;
}

async function _waitReady(port, proc, headers) {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (proc.spawnError) throw new Error(`No se pudo iniciar LocalAI: ${proc.spawnError.message}`);
    if (proc.exitCode !== null || proc.signalCode !== null) {
      throw new Error(`LocalAI se cerró al arrancar (código ${proc.exitCode ?? proc.signalCode}). ${_tailText()}`.trim());
    }
    try {
      const res = await fetch(`${_baseUrl(port)}/v1/models`, { headers, signal: AbortSignal.timeout(2000) });
      if (res.ok) return;
    } catch { /* aún no escucha */ }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  throw new Error(`LocalAI no respondió en ${Math.round(START_TIMEOUT_MS / 1000)} s. ${_tailText()}`.trim());
}

// Sin este motor LocalAI lo descargaría por su cuenta en el primer chat.
function _hasLlamaBackend(exePath) {
  try {
    return fs.readdirSync(path.join(path.dirname(exePath), 'backends')).some((name) => name.includes('llama-cpp'));
  } catch { return false; }
}

async function _ensureProcess(modelsDir, contextSize, modelKey) {
  const install = await inspectInstall();
  if (install.status === 'missing') throw new Error(`LocalAI no está disponible: ${install.note}`);
  if (install.status === 'mismatch') throw new Error('LocalAI no se inicia: el sha256 del ejecutable no coincide con su archivo de checksums');
  if (install.status === 'unverified') throw new Error('LocalAI no se inicia: falta el archivo de checksums junto al ejecutable para verificarlo');

  if (!_hasLlamaBackend(install.exePath)) throw new Error('LocalAI no tiene instalado su motor llama.cpp: instálalo desde Configuración → Modelos → Motores');

  const alive = _proc && _proc.exitCode === null && _proc.signalCode === null;
  if (alive && _spawned.exePath === install.exePath && _spawned.port === install.port && _spawned.modelsDir === modelsDir && _spawned.contextSize === contextSize && _spawned.modelKey === modelKey) return;
  await _stopProcess();
  await _reapOrphan();

  for (let attempt = 0; attempt < 8 && await _isPortBusy(install.port); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  if (await _isPortBusy(install.port)) {
    throw new Error(`El puerto ${install.port} ya está en uso. Cambia el puerto de LocalAI o cierra el programa que lo ocupa`);
  }

  _outputTail = [];
  const apiKey = crypto.randomBytes(32).toString('hex');
  const args = ['run', '--address', `${HOST}:${install.port}`, '--models-path', modelsDir, '--disable-web-ui'];
  if (contextSize) args.push('--context-size', String(contextSize));
  const dataDir = _dataDir();
  const proc = childProcess.spawn(install.exePath, args, {
    cwd: dataDir,
    env: { ...process.env, LOCALAI_BACKENDS_PATH: path.join(path.dirname(install.exePath), 'backends'), LOCALAI_API_KEY: apiKey, LOCALAI_ADDONS_ENABLED: 'false' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  _proc = proc;
  _spawned = { exePath: install.exePath, port: install.port, modelsDir, apiKey, contextSize, modelKey };
  if (proc.pid) fs.writeFileSync(_pidFile(), JSON.stringify({ pid: proc.pid, image: path.basename(install.exePath) }));
  _installHooks();
  proc.stdout.on('data', _recordOutput);
  proc.stderr.on('data', _recordOutput);
  _exitPromise = new Promise((resolve) => proc.once('exit', resolve));
  proc.once('error', (err) => { proc.spawnError = err; });
  proc.once('exit', () => {
    if (_proc === proc) {
      _proc = null;
      _spawned = null;
      _exitPromise = null;
      if (_state === 'ready' || _state === 'loading') {
        _state = 'error';
        _error = `LocalAI se cerró inesperadamente. ${_tailText()}`.trim();
        _modelPath = null;
        _modelName = null;
      }
    }
  });

  try {
    await _waitReady(install.port, proc, { Authorization: `Bearer ${apiKey}` });
  } catch (err) {
    await _stopProcess();
    throw err;
  }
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
      const contextSize = Number(opts.contextSize) > 0 ? Math.floor(Number(opts.contextSize)) : undefined;
      const staged = await _stageModel(modelPath, contextSize);
      await _ensureProcess(staged.dir, contextSize, staged.name);

      const listing = await _fetchJson(`${_baseUrl()}/v1/models`, { headers: _authHeaders(), signal: AbortSignal.timeout(10000) });
      const ids = Array.isArray(listing && listing.data) ? listing.data.map((m) => m.id) : [];
      const file = path.basename(modelPath);
      const name = ids.find((id) => id === staged.name);
      if (!name) throw new Error(`LocalAI no lista el modelo "${file}" en su carpeta de modelos`);

      _modelPath = modelPath;
      _modelName = name;
      _state = 'ready';
    } catch (err) {
      _state = 'error';
      _error = err.message;
      _modelPath = null;
      _modelName = null;
      throw err;
    }
  });
}

async function unload() {
  return _serialize(async () => {
    await _stopProcess();
    _state = 'idle';
    _error = null;
    _modelPath = null;
    _modelName = null;
  });
}

function getStatus() {
  if (_state === 'idle') return { status: 'error', error: 'Sin modelo cargado', progress: 0 };
  return { status: _state, error: _state === 'error' ? _error : null, progress: _state === 'ready' ? 1 : 0 };
}

function getProcessInfo() {
  return {
    state: _state,
    pid: _proc ? _proc.pid : null,
    port: _spawned ? _spawned.port : null,
    modelsDir: _spawned ? _spawned.modelsDir : null,
    modelName: _modelName
  };
}

function getLoadedModelInfo() {
  if (_state !== 'ready' || !_modelPath) return null;
  let sizeBytes = 0;
  try { sizeBytes = fs.statSync(_modelPath).size; } catch { /* sin tamaño */ }
  return { path: _modelPath, sizeBytes, gpuLayers: null };
}

function countTokens(text) {
  return Math.ceil((text || '').length / 3.5);
}

function _trimHistory(messages, maxHistoryTokens) {
  return trimHistory(messages, maxHistoryTokens, countTokens);
}

function _buildBody(messages, options, stream) {
  return {
    model: _modelName,
    messages: _trimHistory(messages, options.maxHistoryTokens)
      .map((m) => ({ role: m.role, content: typeof m.content === 'string' ? m.content : String(m.content ?? '') })),
    temperature: options.temperature ?? 0.35,
    top_p: options.topP ?? 0.9,
    repeat_penalty: options.repeatPenalty ?? 1.18,
    max_tokens: options.maxTokens ?? 1024,
    stream
  };
}

function _assertReady() {
  if (_state !== 'ready') throw new Error(`Modelo no disponible (${_state === 'idle' ? 'error' : _state})`);
}

async function _errorFromResponse(res) {
  let detail = '';
  try {
    const body = await res.json();
    detail = body && body.error ? (body.error.message || JSON.stringify(body.error)) : '';
  } catch { /* sin cuerpo JSON */ }
  return new Error(`LocalAI respondió ${res.status}${detail ? `: ${detail}` : ''}`);
}

async function generate(messages, options = {}) {
  _assertReady();
  const res = await fetch(`${_baseUrl()}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ..._authHeaders() },
    body: JSON.stringify(_buildBody(messages, options, false)),
    signal: options.signal
  });
  if (!res.ok) throw await _errorFromResponse(res);
  const json = await res.json();
  const content = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
  if (typeof content !== 'string') throw new Error('LocalAI devolvió una respuesta sin contenido');
  return content;
}

async function* stream(messages, options = {}) {
  _assertReady();
  let res;
  try {
    res = await fetch(`${_baseUrl()}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ..._authHeaders() },
      body: JSON.stringify(_buildBody(messages, options, true)),
      signal: options.signal
    });
  } catch (err) {
    if (err.name === 'AbortError' || (options.signal && options.signal.aborted)) return;
    throw err;
  }
  if (!res.ok) throw await _errorFromResponse(res);

  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;
        let parsed;
        try { parsed = JSON.parse(data); } catch { continue; }
        if (parsed.error) throw new Error(`LocalAI: ${parsed.error.message || JSON.stringify(parsed.error)}`);
        const delta = parsed.choices && parsed.choices[0] && parsed.choices[0].delta;
        if (delta && typeof delta.content === 'string' && delta.content) yield delta.content;
        const finish = parsed.choices && parsed.choices[0] && parsed.choices[0].finish_reason;
        if (finish) options.onFinish?.({ reason: finish === 'length' ? 'length' : 'stop' });
      }
    }
  } catch (err) {
    if (err.name === 'AbortError' || (options.signal && options.signal.aborted)) return;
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
  id: 'localai',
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
  _stageModel
});
