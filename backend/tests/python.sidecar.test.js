const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-python-sidecar-'));
process.env.APP_DATA_DIR = path.join(TMP, 'appdata');
process.env.TEMPEST_PYTHON_DIR = path.join(TMP, 'python');

const sidecar = require('../services/engine/python.sidecar');
const runtime = require('../services/engine/python.runtime');

const PID_FILE = path.join(TMP, 'python-sidecar.pid');

test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

function fakeProc(pid) {
  const proc = new EventEmitter();
  proc.pid = pid;
  proc.exitCode = null;
  proc.signalCode = null;
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  return proc;
}

function json(status, body) {
  return { ok: status < 400, status, json: async () => body };
}

test('sin el motor instalado no arranca nada y avisa', async (t) => {
  let spawned = false;
  sidecar.setDeps({ pidFile: PID_FILE, runtime: { ...runtime, isReady: () => false }, spawn: () => { spawned = true; } });
  t.after(() => sidecar.setDeps(null));
  await assert.rejects(sidecar.describe({ imagePath: 'x.png' }), (err) => err.code === 'PYTHON_MISSING');
  assert.strictEqual(spawned, false);
});

test('arranca en el primer uso con token propio, describe y descarga el modelo', async (t) => {
  const killed = [];
  const calls = [];
  let spawnArgs = null;
  const proc = fakeProc(4242);
  sidecar.setDeps({
    pidFile: PID_FILE,
    runtime: { ...runtime, isReady: () => true },
    killTree: (pid) => { killed.push(pid); proc.exitCode = 1; proc.emit('exit', 1); },
    spawn: (cmd, args, opts) => { spawnArgs = { cmd, args, opts }; return proc; },
    fetch: async (url, opts) => {
      calls.push({ url, opts });
      if (url.endsWith('/v1/health')) return json(200, { ok: true, service: 'tempest-python-sidecar', python: '3.14.11', loaded: calls.some((c) => c.url.endsWith('/v1/vision/describe')), model: 'Qwen/Qwen3-VL-2B-Instruct' });
      if (url.endsWith('/v1/vision/describe')) return json(200, { ok: true, description: 'Un círculo rojo.', truncated: false, timings: { load_ms: 1, generate_ms: 2 } });
      if (url.endsWith('/v1/unload')) return json(200, { ok: true, unloaded: true });
      return json(404, {});
    }
  });
  t.after(() => sidecar.setDeps(null));

  const out = await sidecar.describe({ imagePath: 'C:/img.png', question: '¿Qué hay?', language: 'es', maxNewTokens: 64 });
  assert.strictEqual(out.description, 'Un círculo rojo.');
  assert.deepStrictEqual(spawnArgs.args.slice(0, 1), ['-I']);
  assert.ok(spawnArgs.args[1].endsWith('tempest_sidecar.py'));
  const env = spawnArgs.opts.env;
  assert.match(env.TEMPEST_SIDECAR_TOKEN, /^[0-9a-f]{64}$/);
  assert.strictEqual(env.HF_HUB_OFFLINE, '1');
  assert.strictEqual(env.TEMPEST_PARENT_PID, String(process.pid));
  assert.strictEqual(spawnArgs.opts.windowsHide, true);

  const describeCall = calls.find((c) => c.url.endsWith('/v1/vision/describe'));
  assert.match(describeCall.url, /^http:\/\/127\.0\.0\.1:\d+\/v1\/vision\/describe$/);
  assert.strictEqual(describeCall.opts.headers.Authorization, `Bearer ${env.TEMPEST_SIDECAR_TOKEN}`);
  assert.deepStrictEqual(JSON.parse(describeCall.opts.body), { image_path: 'C:/img.png', question: '¿Qué hay?', language: 'es', max_new_tokens: 64 });
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(PID_FILE, 'utf8')).pid, 4242);

  assert.strictEqual((await sidecar.peek()).loaded, true);
  assert.strictEqual(await sidecar.unload(), true);
  await sidecar.stop();
  assert.deepStrictEqual(killed, [4242]);
  assert.ok(!fs.existsSync(PID_FILE));
  assert.strictEqual(await sidecar.unload(), false);
  assert.strictEqual(await sidecar.peek(), null);
});

test('un error del sidecar llega con su detalle', async (t) => {
  const proc = fakeProc(5151);
  sidecar.setDeps({
    pidFile: PID_FILE,
    runtime: { ...runtime, isReady: () => true },
    killTree: () => { proc.exitCode = 1; proc.emit('exit', 1); },
    spawn: () => proc,
    fetch: async (url) => (url.endsWith('/v1/health')
      ? json(200, { service: 'tempest-python-sidecar', python: '3.14.11' })
      : json(507, { detail: 'la GPU no tiene memoria suficiente para analizar la imagen' }))
  });
  t.after(async () => { await sidecar.stop(); sidecar.setDeps(null); });
  await assert.rejects(sidecar.describe({ imagePath: 'x.png' }), /507: la GPU no tiene memoria/);
});

test('al iniciar cierra un sidecar huérfano solo si su comando es el del sidecar', { skip: process.platform !== 'win32' }, async (t) => {
  const killed = [];
  let commandLine = 'C:\\venv\\Scripts\\python.exe -I C:\\app\\backend\\python\\sidecar\\tempest_sidecar.py';
  sidecar.setDeps({
    pidFile: PID_FILE,
    killTree: (pid) => killed.push(pid),
    execFile: (cmd, args, opts, cb) => cb(null, commandLine)
  });
  t.after(() => sidecar.setDeps(null));

  fs.writeFileSync(PID_FILE, JSON.stringify({ pid: 777, port: 1234 }));
  assert.strictEqual(await sidecar.reapOrphan(), true);
  assert.deepStrictEqual(killed, [777]);
  assert.ok(!fs.existsSync(PID_FILE));

  commandLine = 'C:\\Windows\\notepad.exe';
  fs.writeFileSync(PID_FILE, JSON.stringify({ pid: 778, port: 1234 }));
  assert.strictEqual(await sidecar.reapOrphan(), false);
  assert.deepStrictEqual(killed, [777]);
  assert.strictEqual(await sidecar.reapOrphan(), false);
});
