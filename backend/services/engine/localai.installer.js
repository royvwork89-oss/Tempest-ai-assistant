'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const settings = require('../settings.service');
const { APP_DATA_DIR } = require('../../config/appPaths');
const { RELEASE } = require('./localai.release');

const REQUIRED_FREE_BYTES = 700 * 1024 * 1024;

let _state = { status: 'idle', part: null, downloadedBytes: 0, totalBytes: 0, error: null };
let _abort = null;
let _running = null;

function installDir() {
  return path.join(APP_DATA_DIR, 'localai', 'bin');
}

function _set(patch) {
  _state = { ..._state, ...patch };
}

function getState() {
  return { ..._state };
}

function getInfo(release = RELEASE) {
  return {
    version: release.version,
    license: release.license,
    downloadBytes: release.exe.size + release.backend.size,
    installed: fs.existsSync(path.join(installDir(), release.exe.name))
  };
}

async function _sha256(file) {
  const hash = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex');
}

function _size(file) {
  try { return fs.statSync(file).size; } catch { return 0; }
}

// Deja en dest el archivo verificado. Un .part previo se continúa con Range.
async function _download({ url, size, sha256 }, dest, doneBytes, signal) {
  if (_size(dest) === size && await _sha256(dest) === sha256) {
    _set({ downloadedBytes: doneBytes + size });
    return;
  }
  const part = `${dest}.part`;
  if (_size(part) > size) fs.rmSync(part, { force: true });
  let offset = _size(part);

  if (offset < size) {
    const res = await fetch(url, { signal, headers: offset ? { Range: `bytes=${offset}-` } : {} });
    if (!res.ok || !res.body) throw new Error(`La descarga falló: HTTP ${res.status}`);
    if (offset && res.status !== 206) offset = 0;
    let received = offset;
    const stream = Readable.fromWeb(res.body);
    stream.on('data', (chunk) => {
      received += chunk.length;
      _set({ downloadedBytes: doneBytes + received });
    });
    await pipeline(stream, fs.createWriteStream(part, { flags: offset ? 'a' : 'w' }), { signal });
  }

  if (_size(part) < size) throw new Error('La descarga quedó incompleta; vuelve a intentarlo para continuarla');
  _set({ status: 'verifying' });
  if (await _sha256(part) !== sha256) {
    fs.rmSync(part, { force: true });
    throw new Error('El archivo descargado no coincide con la huella esperada y se borró');
  }
  fs.renameSync(part, dest);
  _set({ status: 'downloading' });
}

function _extract(archive, target) {
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  return new Promise((resolve, reject) => {
    childProcess.execFile(tar, ['-xzf', path.basename(archive), '-C', path.basename(target)], { cwd: path.dirname(archive), windowsHide: true },
      (err) => (err ? reject(new Error(`No se pudo descomprimir el motor llama.cpp: ${err.message}`)) : resolve()));
  });
}

async function _installBackend(release, archive, dir) {
  const backends = path.join(dir, 'backends');
  const staging = path.join(dir, 'backend-tmp');
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  await _extract(archive, staging);
  if (!fs.existsSync(path.join(staging, release.backend.binary))) throw new Error('El motor descargado no trae el ejecutable esperado');

  const target = path.join(backends, release.backend.dirName);
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(backends, { recursive: true });
  fs.renameSync(staging, target);

  const common = { gallery_url: 'https://index.localai.io/backends', installed_at: new Date().toISOString() };
  fs.writeFileSync(path.join(target, 'metadata.json'), JSON.stringify({
    alias: 'llama-cpp', name: release.backend.dirName, ...common,
    uri: release.backend.uri, digest: release.backend.digest, localai_version: `v${release.version}`
  }, null, 2));
  const alias = path.join(backends, 'llama-cpp');
  fs.mkdirSync(alias, { recursive: true });
  fs.writeFileSync(path.join(alias, 'metadata.json'), JSON.stringify({ meta_backend_for: release.backend.dirName, name: 'llama-cpp', ...common }, null, 2));
}

async function _run(release, signal) {
  const dir = installDir();
  fs.mkdirSync(dir, { recursive: true });
  const disk = fs.statfsSync(dir);
  if (disk.bavail * disk.bsize < REQUIRED_FREE_BYTES) throw new Error('No hay espacio suficiente: hacen falta 700 MB libres');

  const exe = path.join(dir, release.exe.name);
  const archive = path.join(dir, 'llama-cpp-backend.tar.gz');
  _set({ part: 'LocalAI' });
  await _download(release.exe, exe, 0, signal);
  _set({ part: 'motor llama.cpp' });
  await _download(release.backend, archive, release.exe.size, signal);

  _set({ status: 'installing' });
  await _installBackend(release, archive, dir);
  fs.rmSync(archive, { force: true });
  fs.writeFileSync(path.join(dir, `LocalAI-v${release.version}-checksums.txt`), `${release.exe.sha256}  ${release.exe.name}\n`);
  settings.setLocalAiExePath(exe);
}

function start(release = RELEASE) {
  if (_running) return _running;
  _abort = new AbortController();
  const { signal } = _abort;
  _state = { status: 'downloading', part: null, downloadedBytes: 0, totalBytes: release.exe.size + release.backend.size, error: null };
  _running = _run(release, signal)
    .then(() => _set({ status: 'done', part: null }))
    .catch((err) => {
      if (signal.aborted) return _set({ status: 'cancelled', part: null });
      console.error('[localai] La instalación falló:', err.message);
      return _set({ status: 'error', part: null, error: err.message });
    })
    .finally(() => { _running = null; _abort = null; });
  return _running;
}

function cancel() {
  if (!_abort) return false;
  _abort.abort();
  return true;
}

function remove() {
  if (_running) throw new Error('Cancela la descarga antes de quitar LocalAI');
  const dir = installDir();
  const saved = settings.getLocalAiExePath();
  fs.rmSync(dir, { recursive: true, force: true });
  if (saved && path.resolve(saved).startsWith(path.resolve(dir) + path.sep)) settings.clearLocalAiExePath();
  _state = { status: 'idle', part: null, downloadedBytes: 0, totalBytes: 0, error: null };
}

module.exports = { installDir, getState, getInfo, start, cancel, remove };
