'use strict';

const test = require('node:test');
const assert = require('node:assert');
const video = require('../services/video.generation.service');
const { TRIGGERS } = require('../services/model.router/function.registry');

const soundModel = 'mmaudio-large-44k-v2';

function setup({ sound, jobAudio = null, filesExist = () => true }) {
  const calls = {};
  video.setDeps({
    profiles: { getActiveProfile: () => ({ name: 'P', functions: {
      videoGen: { enabled: true, model: { path: 'm.safetensors' }, textEncoderPath: 'e', vaePath: 'v', params: {} },
      videoSound: sound
    } }) },
    catalog: {
      resolveSoundPieces: (id) => (id === soundModel ? { model: 'a.pth', vae: 'b', synchformer: 'c', clipDir: 'd', vocoderDir: 'e' } : null),
      resolveCatalogExtraPaths: () => ['b', 'c']
    },
    runtime: { paths: () => ({}), isInstalled: () => true, videoConfigReady: () => true, audioReady: () => true },
    sidecar: {
      startVideo: async (body) => { calls.start = body; return 'job'; },
      videoStatus: async () => ({ status: 'done', elapsed_ms: 1, result: { seed: 1, steps: 2, model: 'm', audio: jobAudio, video: { width: 1, height: 1, frames: 5, fps: 8 } } }),
      cancelVideo: async () => true
    },
    residency: { runImageTask: async (fn) => ({ ran: true, result: await fn() }) },
    fileExists: filesExist,
    sleep: async () => {}
  });
  return calls;
}

const on = { enabled: true, model: { modelId: soundModel }, params: { steps: { value: 10 } } };
const ask = (message) => video.generateFromMessage({ message, chatId: 'c' });

test.afterEach(() => video.setDeps(null));

test('con la función encendida el video lleva sonido y sus parámetros', async () => {
  const calls = setup({ sound: on, jobAudio: { status: 'ok' } });
  const result = await ask('crea un video de un zorro');
  assert.strictEqual(calls.start.audio.steps, 10);
  assert.strictEqual(calls.start.audio.cfgStrength, 4.5);
  assert.strictEqual(result.sound, 'ok');
  assert.ok(!result.soundNotice);
});

test('apagada o sin descargar: video mudo y aviso', async () => {
  let calls = setup({ sound: { enabled: false } });
  let result = await ask('crea un video de un zorro');
  assert.strictEqual(calls.start.audio, null);
  assert.match(result.soundNotice, /apagada/);
  calls = setup({ sound: on, filesExist: (file) => file !== 'c' });
  result = await ask('crea un video de un zorro');
  assert.strictEqual(calls.start.audio, null);
  assert.match(result.soundNotice, /no está descargado/);
});

test('«sin sonido» deja el video mudo, sin aviso y fuera de la descripción', async () => {
  const calls = setup({ sound: on });
  const result = await ask('crea un video de un zorro sin sonido');
  assert.strictEqual(calls.start.audio, null);
  assert.ok(!result.soundNotice);
  assert.ok(!/sonido/.test(calls.start.prompt));
  assert.ok(TRIGGERS.soundMute.test('crea un video mudo de un gato'));
  assert.ok(!TRIGGERS.soundMute.test('crea un video de un hombre mudo'));
});

test('si falla el audio se entrega el video con la razón', async () => {
  setup({ sound: on, jobAudio: { status: 'error', reason: 'sin memoria' } });
  const result = await ask('crea un video de un zorro');
  assert.strictEqual(result.ok, true);
  assert.match(result.soundNotice, /sin memoria/);
});
