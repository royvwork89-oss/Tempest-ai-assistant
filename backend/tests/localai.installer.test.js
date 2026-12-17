'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const childProcess = require('child_process');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-localai-'));
process.env.APP_DATA_DIR = root;
const installer = require('../services/engine/localai.installer');
const settings = require('../services/settings.service');

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const exeData = crypto.randomBytes(300000);

function backendArchive() {
  const dir = path.join(root, 'src');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'llama-cpp-cpu-all.exe'), 'motor');
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
  childProcess.execFileSync(tar, ['-czf', '../backend.tar.gz', '.'], { cwd: dir });
  return fs.readFileSync(path.join(root, 'backend.tar.gz'));
}

async function serve(files) {
  const ranges = [];
  const server = http.createServer((req, res) => {
    const { data, slow } = files[req.url];
    const from = Number(/bytes=(\d+)-/.exec(req.headers.range || '')?.[1] || 0);
    if (from) ranges.push(from);
    res.writeHead(from ? 206 : 200, { 'Content-Length': data.length - from });
    if (!slow) return res.end(data.subarray(from));
    res.write(data.subarray(from, from + 100000));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, ranges, close: () => { server.closeAllConnections(); server.close(); } };
}

function release(base, archive, exeHash = sha(exeData)) {
  return {
    version: '9.9.9',
    license: { name: 'MIT', url: '' },
    exe: { name: 'local-ai-v9.9.9.exe', url: `${base}/exe`, size: exeData.length, sha256: exeHash },
    backend: { url: `${base}/backend`, size: archive.length, sha256: sha(archive), uri: 'x', digest: 'sha256:x', dirName: 'windows-llama-cpp', binary: 'llama-cpp-cpu-all.exe' }
  };
}

test('instalador de LocalAI: cancelar, reanudar, verificar, instalar y quitar', async () => {
  const archive = backendArchive();
  const slow = await serve({ '/exe': { data: exeData, slow: true } });
  const running = installer.start(release(slow.base, archive));
  while (installer.getState().downloadedBytes < 100000) await new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => setTimeout(r, 100));
  assert.strictEqual(installer.cancel(), true);
  await running;
  slow.close();
  assert.strictEqual(installer.getState().status, 'cancelled');

  const bad = await serve({ '/exe': { data: exeData }, '/backend': { data: archive } });
  await installer.start(release(bad.base, archive, 'f'.repeat(64)));
  assert.strictEqual(installer.getState().status, 'error');
  assert.ok(bad.ranges[0] >= 100000, 'debe continuar el archivo a medias');
  bad.close();
  assert.ok(!fs.existsSync(path.join(installer.installDir(), 'local-ai-v9.9.9.exe.part')));

  const good = await serve({ '/exe': { data: exeData }, '/backend': { data: archive } });
  await installer.start(release(good.base, archive));
  good.close();
  assert.strictEqual(installer.getState().status, 'done', installer.getState().error || '');
  const dir = installer.installDir();
  assert.strictEqual(settings.getLocalAiExePath(), path.join(dir, 'local-ai-v9.9.9.exe'));
  assert.ok(fs.existsSync(path.join(dir, 'backends', 'windows-llama-cpp', 'llama-cpp-cpu-all.exe')));
  assert.ok(fs.existsSync(path.join(dir, 'backends', 'llama-cpp', 'metadata.json')));

  installer.remove();
  assert.ok(!fs.existsSync(dir));
});
