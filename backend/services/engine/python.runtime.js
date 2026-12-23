'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { ENGINES_DIR } = require('../../config/appPaths');
const { RELEASE, fileUrl } = require('./python.release');

const CODE_DIR = path.join(__dirname, '..', '..', 'python');
const MARKER = 'tempest-install.json';
const DETECT_TTL_MS = 60000;
const OUTPUT_TAIL_LINES = 40;
const PROBE = 'import json,sys;print(json.dumps({"exe":sys.executable,"version":list(sys.version_info[:3]),"bits":64 if sys.maxsize>2**32 else 32}))';
const VERIFY = [
  'import json, torch, torchvision, transformers, fastapi, uvicorn, PIL',
  'print(json.dumps({"torch": torch.__version__, "torchvision": torchvision.__version__, "transformers": transformers.__version__,',
  '"fastapi": fastapi.__version__, "uvicorn": uvicorn.__version__, "pillow": PIL.__version__,',
  '"cuda": torch.cuda.is_available(), "cudaVersion": torch.version.cuda,',
  '"gpu": torch.cuda.get_device_name(0) if torch.cuda.is_available() else None}))'
].join('\n');

const IDLE_STATE = { status: 'idle', step: null, downloadedBytes: 0, totalBytes: 0, error: null };

let _state = { ...IDLE_STATE };
let _abort = null;
let _running = null;
let _detected = { at: 0, value: null };
let _overrides = null;

function _deps() {
  return { spawn: childProcess.spawn, execFile: childProcess.execFile, fetch: (...args) => fetch(...args), ...(_overrides || {}) };
}

function setDeps(overrides) {
  _overrides = overrides || null;
  _detected = { at: 0, value: null };
  _state = { ...IDLE_STATE };
}

function rootDir() {
  if (process.env.TEMPEST_PYTHON_DIR) return path.resolve(process.env.TEMPEST_PYTHON_DIR);
  return path.join(ENGINES_DIR, 'python');
}

function paths(release = RELEASE) {
  const root = rootDir();
  const venv = path.join(root, 'venv');
  const models = path.join(root, 'models');
  return {
    root,
    venv,
    models,
    cache: path.join(root, 'cache'),
    hfHome: path.join(models, 'hf-home'),
    modelDir: path.join(models, release.model.dirName),
    imageConfigDir: path.join(models, release.imageConfig.dirName),
    videoConfigDir: path.join(models, release.videoConfig.dirName),
    venvPython: process.platform === 'win32' ? path.join(venv, 'Scripts', 'python.exe') : path.join(venv, 'bin', 'python'),
    marker: path.join(venv, MARKER),
    sidecarScript: path.join(CODE_DIR, 'sidecar', 'tempest_sidecar.py'),
    requirements: {
      torch: path.join(CODE_DIR, release.requirements.torch),
      packages: path.join(CODE_DIR, release.requirements.packages)
    }
  };
}

function _set(patch) {
  _state = { ..._state, ...patch };
}

function getState() {
  return { ..._state };
}

function _size(file) {
  try { return fs.statSync(file).size; } catch { return 0; }
}

function _readMarker(p) {
  try { return JSON.parse(fs.readFileSync(p.marker, 'utf8')); } catch { return null; }
}

function requirementsHash(p = paths()) {
  const hash = crypto.createHash('sha256');
  for (const file of [p.requirements.packages, p.requirements.torch]) {
    try { hash.update(fs.readFileSync(file)); } catch { hash.update('missing'); }
  }
  return hash.digest('hex');
}

function isInstalled(p = paths()) {
  const marker = _readMarker(p);
  return Boolean(marker) && fs.existsSync(p.venvPython) && marker.requirementsHash === requirementsHash(p);
}

const ZIMAGE_PACKAGES = path.join(CODE_DIR, 'requirements-zimage.txt');

const AUDIO_PACKAGES = path.join(CODE_DIR, 'requirements-audio.txt');

const VOICE_PACKAGES = path.join(CODE_DIR, 'requirements-voice.txt');

function _packagesReady(requirements, p) {
  const site = path.join(p.venv, 'Lib', 'site-packages');
  return fs.readFileSync(requirements, 'utf8').split(/\r?\n/).filter(Boolean)
    .every((line) => fs.existsSync(path.join(site, `${line.replace('==', '-')}.dist-info`)));
}

async function _installPackages(requirements, signal, release, options = {}) {
  const p = paths(release);
  if (!isInstalled(p) || _packagesReady(requirements, p)) return;
  await _runStep(p.venvPython, pipArgs(release.pypiIndex, requirements, options), { signal, env: { PIP_DISABLE_PIP_VERSION_CHECK: '1' } });
}

function zimageReady(p = paths()) {
  return _packagesReady(ZIMAGE_PACKAGES, p);
}

function installZimage(signal, release = RELEASE) {
  return _installPackages(ZIMAGE_PACKAGES, signal, release);
}

function audioReady(p = paths()) {
  return _packagesReady(AUDIO_PACKAGES, p);
}

function installAudio(signal, release = RELEASE) {
  return _installPackages(AUDIO_PACKAGES, signal, release);
}

function voiceReady(p = paths()) {
  return _packagesReady(VOICE_PACKAGES, p);
}

function installVoice(signal, release = RELEASE) {
  return _installPackages(VOICE_PACKAGES, signal, release, { noDeps: true });
}

function modelReady(p = paths(), release = RELEASE) {
  return release.model.files.every((f) => _size(path.join(p.modelDir, f.name)) === f.size);
}

// Archivos de configuración de Stable Diffusion (JSON y tokenizer) que pide from_single_file sin conexión.
function imageConfigReady(p = paths(), release = RELEASE) {
  const files = release.imageConfig.files;
  return files.length > 0 && files.every((f) => _size(path.join(p.imageConfigDir, f.name)) === f.size);
}

function videoConfigReady(p = paths(), release = RELEASE) {
  const files = release.videoConfig.files;
  return files.length > 0 && files.every((f) => _size(path.join(p.videoConfigDir, f.name)) === f.size);
}

function isReady(release = RELEASE) {
  const p = paths(release);
  return isInstalled(p) && modelReady(p, release);
}

function _execText(cmd, args, timeout) {
  return new Promise((resolve, reject) => {
    _deps().execFile(cmd, args, { timeout, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(String(stdout))));
  });
}

function _candidates(release) {
  const list = [];
  if (process.env.TEMPEST_SYSTEM_PYTHON) list.push([process.env.TEMPEST_SYSTEM_PYTHON, []]);
  if (process.platform === 'win32') {
    for (let minor = release.python.maxMinor; minor >= release.python.minMinor; minor--) list.push(['py', [`-3.${minor}`]]);
    list.push(['python', []]);
  } else {
    list.push(['python3', []], ['python', []]);
  }
  return list;
}

function parseProbe(stdout, release = RELEASE) {
  const line = String(stdout).trim().split(/\r?\n/).pop();
  const info = JSON.parse(line);
  const [major, minor] = info.version || [];
  if (major !== 3 || minor < release.python.minMinor || minor > release.python.maxMinor || info.bits !== 64) return null;
  return { exe: info.exe, version: info.version.join('.'), tested: minor === release.python.testedMinor };
}

// Python del sistema que crea el venv: 3.12 a 3.14 de 64 bits.
async function detectPython({ force = false, release = RELEASE } = {}) {
  if (!force && Date.now() - _detected.at < DETECT_TTL_MS) return _detected.value;
  let value = null;
  for (const [cmd, pre] of _candidates(release)) {
    try {
      value = parseProbe(await _execText(cmd, [...pre, '-I', '-c', PROBE], 15000), release);
      if (value) break;
    } catch { value = null; }
  }
  _detected = { at: Date.now(), value };
  return value;
}

function _modelBytesLeft(p, release) {
  return release.model.files.reduce((sum, f) => {
    const file = path.join(p.modelDir, f.name);
    if (_size(file) === f.size) return sum;
    return sum + f.size - Math.min(_size(`${file}.part`), f.size);
  }, 0);
}

function plannedBytes(p = paths(), release = RELEASE) {
  const packages = isInstalled(p) ? 0 : release.estimatedBytes.torch + release.estimatedBytes.packages;
  return packages + _modelBytesLeft(p, release);
}

async function getInfo(release = RELEASE) {
  const p = paths(release);
  const marker = _readMarker(p);
  const python = await detectPython({ release });
  const installed = isInstalled(p);
  const ready = installed && modelReady(p, release);
  return {
    python,
    installed,
    modelReady: modelReady(p, release),
    ready,
    root: p.root,
    model: release.model.repo,
    revision: release.model.revision,
    license: release.model.license,
    versions: marker ? marker.versions || null : null,
    cuda: marker ? marker.versions && marker.versions.cuda === true : null,
    downloadBytes: plannedBytes(p, release),
    modelBytes: release.model.files.reduce((sum, f) => sum + f.size, 0)
  };
}

function killTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      childProcess.spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      process.kill(pid, 'SIGKILL');
    }
  } catch { /* ya terminó */ }
}

// Suma el progreso que pip imprime con --progress-bar raw ("Progress X of Y" por archivo).
function createPipProgress(onBytes) {
  let done = 0;
  let lastCurrent = 0;
  let lastTotal = null;
  return {
    line(text) {
      const match = /^Progress (\d+) of (\d+)$/.exec(String(text).trim());
      if (!match) return false;
      const current = Number(match[1]);
      const total = Number(match[2]);
      if (lastTotal !== null && (current < lastCurrent || total !== lastTotal)) done += lastCurrent;
      lastCurrent = current;
      lastTotal = total;
      onBytes(done + current);
      return true;
    },
    total() { return done + lastCurrent; }
  };
}

function _runStep(cmd, args, { signal, env, onLine } = {}) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(new Error('cancelado'));
    const tail = [];
    const proc = _deps().spawn(cmd, args, { cwd: rootDir(), env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const onAbort = () => killTree(proc.pid);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    let pending = '';
    const read = (chunk) => {
      pending += String(chunk);
      const lines = pending.split(/\r?\n/);
      pending = lines.pop();
      for (const line of lines) {
        if (onLine && onLine(line)) continue;
        if (line.trim()) tail.push(line.trim());
        if (tail.length > OUTPUT_TAIL_LINES) tail.shift();
      }
    };
    proc.stdout.on('data', read);
    proc.stderr.on('data', read);
    proc.once('error', (err) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      reject(err);
    });
    proc.once('close', (code) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      if (pending.trim() && !(onLine && onLine(pending))) tail.push(pending.trim());
      if (code === 0) return resolve(tail);
      if (signal && signal.aborted) return reject(new Error('cancelado'));
      const key = tail.filter((l) => /error|conflict|depends on|requested|no matching/i.test(l)).slice(-6);
      const err = new Error(`${path.basename(cmd)} terminó con código ${code}: ${(key.length ? key : tail.slice(-4)).join(' | ')}`);
      err.tail = tail;
      reject(err);
    });
  });
}

function pipArgs(index, requirements, { noDeps = false } = {}) {
  return [
    '-I', '-m', 'pip', 'install',
    '--no-input', '--disable-pip-version-check',
    '--only-binary=:all:', '--progress-bar', 'raw',
    '--index-url', index,
    ...(noDeps ? ['--no-deps'] : []),
    '-r', requirements
  ];
}

async function _gitSha1(file, size) {
  const hash = crypto.createHash('sha1');
  hash.update(`blob ${size}\0`);
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex');
}

async function _sha256(file) {
  const hash = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex');
}

async function verifyFile(file, entry) {
  if (_size(file) !== entry.size) return false;
  if (entry.sha256) return (await _sha256(file)) === entry.sha256;
  return (await _gitSha1(file, entry.size)) === entry.gitSha1;
}

// Deja en dest el archivo verificado. Un .part previo se continúa con Range.
async function downloadFile(url, entry, dest, onBytes, signal) {
  const part = `${dest}.part`;
  if (_size(part) > entry.size) fs.rmSync(part, { force: true });
  let offset = _size(part);
  if (offset < entry.size) {
    const res = await _deps().fetch(url, { signal, headers: offset ? { Range: `bytes=${offset}-` } : {} });
    if (!res.ok || !res.body) throw new Error(`La descarga de ${entry.name} falló: HTTP ${res.status}`);
    if (offset && res.status !== 206) offset = 0;
    let received = offset;
    onBytes(received);
    const stream = Readable.fromWeb(res.body);
    stream.on('data', (chunk) => {
      received += chunk.length;
      onBytes(received);
    });
    await pipeline(stream, fs.createWriteStream(part, { flags: offset ? 'a' : 'w' }), { signal });
  }
  if (_size(part) < entry.size) throw new Error(`La descarga de ${entry.name} quedó incompleta; vuelve a intentarlo para continuarla`);
  if (!(await verifyFile(part, entry))) {
    fs.rmSync(part, { force: true });
    throw new Error(`${entry.name} no coincide con la huella esperada y se borró`);
  }
  fs.renameSync(part, dest);
}

async function _downloadModel(p, release, base, signal) {
  return _downloadSet(p.modelDir, release.model, base, signal);
}

async function _downloadSet(dir, spec, base, signal) {
  fs.mkdirSync(dir, { recursive: true });
  let done = base;
  for (const entry of spec.files) {
    const dest = path.join(dir, entry.name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (_size(dest) === entry.size && await verifyFile(dest, entry)) continue;
    fs.rmSync(dest, { force: true });
    await downloadFile(fileUrl(spec, entry.name), entry, dest, (bytes) => _set({ downloadedBytes: done + bytes }), signal);
    done += entry.size;
    _set({ downloadedBytes: done });
  }
}

async function _install(release, signal) {
  const p = paths(release);
  const python = await detectPython({ force: true, release });
  if (!python) throw new Error('No se encontró Python 3.12 a 3.14 de 64 bits. Instálalo desde python.org y vuelve a intentarlo');
  fs.mkdirSync(p.root, { recursive: true });
  const disk = fs.statfsSync(p.root);
  if (disk.bavail * disk.bsize < release.requiredFreeBytes) {
    throw new Error(`No hay espacio suficiente: hacen falta ${Math.round(release.requiredFreeBytes / 1073741824)} GB libres`);
  }

  let base = 0;
  if (!isInstalled(p)) {
    const env = { PIP_CACHE_DIR: p.cache, PIP_DISABLE_PIP_VERSION_CHECK: '1' };
    _set({ step: 'venv' });
    if (!fs.existsSync(p.venvPython)) await _runStep(python.exe, ['-I', '-m', 'venv', p.venv], { signal });

    _set({ step: 'packages' });
    const packages = createPipProgress((bytes) => _set({ downloadedBytes: bytes }));
    await _runStep(p.venvPython, pipArgs(release.pypiIndex, p.requirements.packages), { signal, env, onLine: packages.line });
    base = packages.total();

    _set({ step: 'torch' });
    const torch = createPipProgress((bytes) => _set({ downloadedBytes: base + bytes }));
    await _runStep(p.venvPython, pipArgs(release.torchIndex, p.requirements.torch, { noDeps: true }), { signal, env, onLine: torch.line });
    base += torch.total();

    _set({ step: 'verify' });
    await _runStep(p.venvPython, ['-I', '-m', 'pip', 'check', '--disable-pip-version-check'], { signal });
    const out = await _runStep(p.venvPython, ['-I', '-c', VERIFY], { signal });
    const versions = JSON.parse(out[out.length - 1]);
    fs.writeFileSync(p.marker, JSON.stringify({
      requirementsHash: requirementsHash(p), python: python.version, versions, installedAt: new Date().toISOString()
    }, null, 2));
    fs.rmSync(p.cache, { recursive: true, force: true });
  }

  _set({ step: 'model' });
  await _downloadModel(p, release, base, signal);

  if (release.imageConfig.files.length > 0) {
    _set({ step: 'image-config' });
    await _downloadSet(p.imageConfigDir, release.imageConfig, base + release.model.files.reduce((sum, f) => sum + f.size, 0), signal);
  }

  if (release.videoConfig.files.length > 0) {
    _set({ step: 'video-config' });
    const previous = [...release.model.files, ...release.imageConfig.files].reduce((sum, f) => sum + f.size, 0);
    await _downloadSet(p.videoConfigDir, release.videoConfig, base + previous, signal);
  }

  const { resolveCatalogPath } = require('../localai/models.catalog');
  if (release === RELEASE && ['z-image-turbo-q8', 'wan22-ti2v-5b-q8'].some((id) => fs.existsSync(resolveCatalogPath(id)))) {
    _set({ step: 'packages' });
    await installZimage(signal, release);
    if (fs.existsSync(require('../localai/models.catalog').resolveSoundPieces('mmaudio-large-44k-v2').model)) await installAudio(signal, release);
  }
  if (release === RELEASE && fs.existsSync(require('../localai/models.catalog').resolveVoicePieces('chatterbox-mtl-v3').t3)) {
    _set({ step: 'packages' });
    await installVoice(signal, release);
  }
}

function start(release = RELEASE) {
  if (_running) return _running;
  _abort = new AbortController();
  const { signal } = _abort;
  _state = { status: 'working', step: 'detect', downloadedBytes: 0, totalBytes: plannedBytes(paths(release), release), error: null };
  _running = _install(release, signal)
    .then(() => _set({ status: 'done', step: null }))
    .catch((err) => {
      if (signal.aborted) return _set({ status: 'cancelled', step: null });
      console.error('[python] La instalación falló:', err.message);
      return _set({ status: 'error', step: null, error: err.message });
    })
    .finally(() => { _running = null; _abort = null; });
  return _running;
}

function cancel() {
  if (!_abort) return false;
  _abort.abort();
  return true;
}

// Borra solo lo descargado (venv, modelos y caché); el código del sidecar no se toca.
async function remove(release = RELEASE) {
  if (_running) throw new Error('Cancela la instalación antes de quitar Python');
  await require('./python.sidecar').stop();
  const p = paths(release);
  for (const dir of [p.venv, p.models, p.cache]) fs.rmSync(dir, { recursive: true, force: true });
  _state = { ...IDLE_STATE };
}

module.exports = {
  RELEASE,
  rootDir,
  paths,
  getState,
  getInfo,
  detectPython,
  parseProbe,
  isInstalled,
  modelReady,
  imageConfigReady,
  videoConfigReady,
  zimageReady,
  installZimage,
  audioReady,
  installAudio,
  voiceReady,
  installVoice,
  isReady,
  plannedBytes,
  requirementsHash,
  createPipProgress,
  pipArgs,
  verifyFile,
  downloadFile,
  killTree,
  start,
  cancel,
  remove,
  setDeps
};
