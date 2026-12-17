const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-python-runtime-'));
process.env.APP_DATA_DIR = path.join(TMP, 'appdata');
process.env.TEMPEST_PYTHON_DIR = path.join(TMP, 'python');

const runtime = require('../services/engine/python.runtime');
const { RELEASE } = require('../services/engine/python.release');

test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

test('la raíz sale de TEMPEST_PYTHON_DIR y el código del sidecar queda en el repo', () => {
  const p = runtime.paths();
  assert.strictEqual(p.root, path.resolve(process.env.TEMPEST_PYTHON_DIR));
  assert.strictEqual(p.venv, path.join(p.root, 'venv'));
  assert.ok(p.modelDir.startsWith(path.join(p.root, 'models')));
  assert.ok(p.sidecarScript.endsWith(path.join('python', 'sidecar', 'tempest_sidecar.py')));
  assert.ok(fs.existsSync(p.sidecarScript));
  assert.ok(fs.existsSync(p.requirements.torch) && fs.existsSync(p.requirements.packages));
});

test('sin variable y fuera de Electron empaquetado, la raíz es backend/python', () => {
  const saved = process.env.TEMPEST_PYTHON_DIR;
  delete process.env.TEMPEST_PYTHON_DIR;
  try {
    assert.strictEqual(runtime.isPackaged(), false);
    assert.strictEqual(runtime.rootDir(), path.join(__dirname, '..', 'python'));
  } finally {
    process.env.TEMPEST_PYTHON_DIR = saved;
  }
});

test('el sondeo acepta Python 3.12 a 3.14 de 64 bits y rechaza lo demás', () => {
  const ok = runtime.parseProbe('{"exe":"C:/py/python.exe","version":[3,14,11],"bits":64}');
  assert.deepStrictEqual(ok, { exe: 'C:/py/python.exe', version: '3.14.11', tested: true });
  assert.strictEqual(runtime.parseProbe('{"exe":"x","version":[3,13,1],"bits":64}').tested, false);
  assert.strictEqual(runtime.parseProbe('{"exe":"x","version":[3,11,9],"bits":64}'), null);
  assert.strictEqual(runtime.parseProbe('{"exe":"x","version":[3,14,0],"bits":32}'), null);
});

test('detectPython prueba candidatos en orden y se queda con el primero válido', async (t) => {
  const calls = [];
  runtime.setDeps({
    execFile: (cmd, args, opts, cb) => {
      calls.push([cmd, ...args.slice(0, 1)]);
      if (calls.length === 1) return cb(new Error('no existe'));
      cb(null, '{"exe":"C:/py314/python.exe","version":[3,14,11],"bits":64}\n');
    }
  });
  t.after(() => runtime.setDeps(null));
  const found = await runtime.detectPython({ force: true });
  assert.strictEqual(found.exe, 'C:/py314/python.exe');
  assert.strictEqual(calls.length, 2);
});

test('el progreso de pip suma los archivos que se descargan uno tras otro', () => {
  const seen = [];
  const progress = runtime.createPipProgress((bytes) => seen.push(bytes));
  for (const line of ['Collecting torch', 'Progress 0 of 100', 'Progress 60 of 100', 'Progress 100 of 100', 'Progress 0 of 50', 'Progress 50 of 50']) progress.line(line);
  assert.strictEqual(progress.total(), 150);
  assert.strictEqual(seen[seen.length - 1], 150);
  assert.strictEqual(progress.line('Installing collected packages'), false);
});

test('pip se llama solo con binarios, índice fijo y -I', () => {
  const args = runtime.pipArgs(RELEASE.torchIndex, 'req.txt', { noDeps: true });
  assert.ok(args.includes('--only-binary=:all:'));
  assert.strictEqual(args[0], '-I');
  assert.strictEqual(args[args.indexOf('--index-url') + 1], 'https://download.pytorch.org/whl/cu130');
  assert.ok(args.includes('--no-deps'));
  assert.ok(!runtime.pipArgs(RELEASE.pypiIndex, 'req.txt').includes('--no-deps'));
});

test('los requisitos fijan versiones exactas y torch sale del índice CUDA 13.0', () => {
  const p = runtime.paths();
  const lines = (file) => fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  for (const line of [...lines(p.requirements.packages), ...lines(p.requirements.torch)]) assert.match(line, /^[A-Za-z0-9_.-]+==[^=\s]+$/);
  assert.ok(lines(p.requirements.torch).includes('torch==2.14.1+cu130'));
});

test('verifyFile comprueba el sha1 de git y el sha256', async () => {
  const file = path.join(TMP, 'f.json');
  const body = Buffer.from('{"a":1}\n');
  fs.writeFileSync(file, body);
  const gitSha1 = crypto.createHash('sha1').update(`blob ${body.length}\0`).update(body).digest('hex');
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');
  assert.strictEqual(await runtime.verifyFile(file, { size: body.length, gitSha1 }), true);
  assert.strictEqual(await runtime.verifyFile(file, { size: body.length, sha256 }), true);
  assert.strictEqual(await runtime.verifyFile(file, { size: body.length, sha256: '0'.repeat(64) }), false);
  assert.strictEqual(await runtime.verifyFile(file, { size: 3, sha256 }), false);
});

test('downloadFile continúa un .part con Range y borra lo que no coincide', async (t) => {
  const body = Buffer.from('0123456789abcdef');
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');
  const dest = path.join(TMP, 'model.bin');
  fs.writeFileSync(`${dest}.part`, body.subarray(0, 6));
  const ranges = [];
  runtime.setDeps({
    fetch: async (url, opts) => {
      ranges.push(opts.headers.Range || null);
      const from = opts.headers.Range ? Number(/bytes=(\d+)-/.exec(opts.headers.Range)[1]) : 0;
      return new Response(body.subarray(from), { status: from ? 206 : 200 });
    }
  });
  t.after(() => runtime.setDeps(null));
  const progress = [];
  await runtime.downloadFile('https://huggingface.co/x', { name: 'model.bin', size: body.length, sha256 }, dest, (b) => progress.push(b), undefined);
  assert.deepStrictEqual(ranges, ['bytes=6-']);
  assert.deepStrictEqual(fs.readFileSync(dest), body);
  assert.strictEqual(progress[progress.length - 1], body.length);

  const bad = path.join(TMP, 'bad.bin');
  await assert.rejects(runtime.downloadFile('https://huggingface.co/x', { name: 'bad.bin', size: body.length, sha256: '0'.repeat(64) }, bad, () => {}, undefined), /huella/);
  assert.ok(!fs.existsSync(`${bad}.part`) && !fs.existsSync(bad));
});

test('instalado exige venv, marca y requisitos sin cambios; listo exige además el modelo', () => {
  const p = runtime.paths();
  assert.strictEqual(runtime.isInstalled(p), false);
  fs.mkdirSync(path.dirname(p.venvPython), { recursive: true });
  fs.writeFileSync(p.venvPython, '');
  fs.writeFileSync(p.marker, JSON.stringify({ requirementsHash: runtime.requirementsHash(p) }));
  assert.strictEqual(runtime.isInstalled(p), true);
  assert.strictEqual(runtime.isReady(), false);
  const total = RELEASE.model.files.reduce((s, f) => s + f.size, 0);
  assert.strictEqual(runtime.plannedBytes(p), total);
  fs.writeFileSync(p.marker, JSON.stringify({ requirementsHash: 'otro' }));
  assert.strictEqual(runtime.isInstalled(p), false);
  assert.strictEqual(runtime.plannedBytes(p), total + RELEASE.estimatedBytes.torch + RELEASE.estimatedBytes.packages);
});

test('el tope de descarga planeado queda por debajo de 8 GB', () => {
  const model = RELEASE.model.files.reduce((s, f) => s + f.size, 0);
  assert.ok(model + RELEASE.estimatedBytes.torch + RELEASE.estimatedBytes.packages < 8e9);
  assert.ok(RELEASE.model.files.every((f) => f.sha256 || f.gitSha1));
});

test('quitar borra solo venv, modelos y caché', async () => {
  const p = runtime.paths();
  fs.mkdirSync(p.modelDir, { recursive: true });
  fs.mkdirSync(p.cache, { recursive: true });
  const keep = path.join(p.root, 'otro.txt');
  fs.writeFileSync(keep, 'x');
  await runtime.remove();
  assert.ok(!fs.existsSync(p.venv) && !fs.existsSync(p.models) && !fs.existsSync(p.cache));
  assert.ok(fs.existsSync(keep));
});
