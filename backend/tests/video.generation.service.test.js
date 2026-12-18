'use strict';

const test = require('node:test');
const assert = require('node:assert');
const service = require('../services/video.generation.service');

const pieces = { transformer: 't.safetensors', textEncoder: 'e.safetensors', vae: 'v.safetensors' };

function fakes({ jobs, ready = true, ran = true } = {}) {
  const calls = { cancel: 0, start: null };
  const queue = [...(jobs || [])];
  service.setDeps({
    fileExists: () => true,
    sleep: async () => {},
    runtime: { paths: () => ({}), isInstalled: () => true, videoConfigReady: () => ready },
    residency: { runImageTask: async (task) => (ran ? { ran: true, result: await task() } : { ran: false, skipped: 'busy' }) },
    sidecar: {
      startVideo: async (body) => { calls.start = body; return 'job-1'; },
      videoStatus: async () => queue.shift(),
      cancelVideo: async () => { calls.cancel++; }
    }
  });
  return calls;
}

const running = (stage, step) => ({ status: 'running', stage, step, steps: 25, elapsed_ms: 1 });
const done = { status: 'done', elapsed_ms: 2, result: { seed: 7, steps: 25, video: { width: 512, height: 288, frames: 33, fps: 16 }, model: 'm' } };

test('genera el video, informa el progreso y devuelve el enlace', async () => {
  const calls = fakes({ jobs: [running('text', 0), running('text', 0), running('denoise', 1), done] });
  const seen = [];
  const out = await service.generate({ prompt: 'un zorro', chatId: 'a/b', pieces, onProgress: (p) => seen.push(p.stage) });
  assert.equal(out.ok, true);
  assert.match(out.url, /^\/outputs\/videos\/a_b\/vid-\d+\.mp4$/);
  assert.deepEqual(seen, ['text', 'denoise']);
  assert.equal(calls.start.frames, 33);
  service.setDeps(null);
});

test('al abortar pide cancelar una sola vez y espera el final', async () => {
  const controller = new AbortController();
  const calls = fakes({ jobs: [running('denoise', 1), running('denoise', 2), { status: 'cancelled' }] });
  const out = await service.generate({ prompt: 'x', pieces, signal: controller.signal, onProgress: () => controller.abort() });
  assert.equal(out.state, 'cancelled');
  assert.equal(calls.cancel, 1);
  service.setDeps(null);
});

test('avisa sin arrancar el motor si falta la configuración o la GPU está ocupada', async () => {
  let calls = fakes({ ready: false });
  assert.equal((await service.generate({ prompt: 'x', pieces })).state, 'config-missing');
  assert.equal(calls.start, null);
  calls = fakes({ ran: false });
  assert.equal((await service.generate({ prompt: 'x', pieces })).state, 'skipped');
  assert.equal((await service.generate({ prompt: 'x', pieces: { vae: 'v' } })).state, 'no-model');
  service.setDeps(null);
});
