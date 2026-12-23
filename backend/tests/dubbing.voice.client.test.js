'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-voice-client-'));
process.env.APP_DATA_DIR = path.join(TMP, 'appdata');
process.env.TEMPEST_PYTHON_DIR = path.join(TMP, 'python');

const sidecar = require('../services/engine/python.sidecar');
const runtime = require('../services/engine/python.runtime');

test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

function fakeProc() {
  const proc = new EventEmitter();
  Object.assign(proc, { pid: 5151, exitCode: null, signalCode: null, stdout: new EventEmitter(), stderr: new EventEmitter() });
  return proc;
}

const json = (status, body) => ({ ok: status < 400, status, json: async () => body });

test('startVoice, voiceStatus y cancelVoice hablan con las rutas de voz con el cuerpo esperado', async (t) => {
  const calls = [];
  const proc = fakeProc();
  sidecar.setDeps({
    pidFile: path.join(TMP, 'sidecar.pid'),
    runtime: { ...runtime, isReady: () => true, isInstalled: () => true },
    killTree: () => { proc.exitCode = 1; proc.emit('exit', 1); },
    spawn: () => proc,
    fetch: async (url, opts) => {
      calls.push({ url, body: opts && opts.body ? JSON.parse(opts.body) : null, method: opts && opts.method });
      if (url.endsWith('/v1/health')) return json(200, { ok: true, service: 'tempest-python-sidecar', python: '3.14.11', loaded: false, model: 'x' });
      if (url.endsWith('/v1/voice/jobs')) return json(200, { ok: true, job_id: 'a'.repeat(32) });
      if (url.includes('/cancel')) return json(200, { ok: true, status: 'running', cancel_requested: true });
      return json(200, { ok: true, status: 'done', done: 2, total: 2 });
    }
  });
  t.after(() => sidecar.setDeps(null));

  const id = await sidecar.startVoice({
    modelDir: 'D:/voz', referencePath: 'D:/ref.wav',
    items: [{ id: 's1', text: 'Hola', language: 'es', outputPath: 'D:/out/s1.wav' }],
    exaggeration: 0.5, cfgWeight: 0, temperature: 0.8, seed: -1
  });
  assert.strictEqual(id.length, 32);
  const start = calls.find((c) => c.url.endsWith('/v1/voice/jobs'));
  assert.strictEqual(start.method, 'POST');
  assert.deepStrictEqual(start.body.items, [{ id: 's1', text: 'Hola', language: 'es', output_path: 'D:/out/s1.wav' }]);
  assert.strictEqual(start.body.model_dir, 'D:/voz');
  assert.strictEqual(start.body.reference_path, 'D:/ref.wav');
  assert.strictEqual(start.body.cfg_weight, 0);
  assert.match(start.body.job_id, /^[0-9a-f]{32}$/);

  const status = await sidecar.voiceStatus(id);
  assert.strictEqual(status.done, 2);
  assert.strictEqual(await sidecar.cancelVoice(id), true);
  assert.ok(calls.some((c) => c.url.includes(`/v1/voice/jobs/${id}/cancel`) && c.method === 'POST'));
});

test('los paquetes de voz se instalan sin dependencias y sus nombres coinciden con dist-info', () => {
  const lines = fs.readFileSync(path.join(__dirname, '..', 'python', 'requirements-voice.txt'), 'utf8').split(/\r?\n/).filter(Boolean);
  assert.strictEqual(lines.length, 5);
  for (const line of lines) assert.match(line, /^[A-Za-z0-9_]+==\d+\.\d+\.\d+$/);
  assert.deepStrictEqual(runtime.pipArgs('https://pypi.org/simple', 'r.txt', { noDeps: true }).includes('--no-deps'), true);
  assert.strictEqual(typeof runtime.installVoice, 'function');
});
