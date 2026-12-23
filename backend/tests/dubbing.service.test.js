'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-dubbing-'));
process.env.APP_DATA_DIR = path.join(TMP, 'appdata');

const dubbing = require('../services/dubbing/dubbing.service');
const wav = require('../services/dubbing/wav.util');
const store = require('../services/dubbing/job.store');

test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const USER = { id: 'u1', role: 'user' };
const UPLOADS = path.join(TMP, 'appdata', 'uploads', 'dubbing');

function profile(overrides = {}) {
  return {
    name: 'Perfil de prueba',
    functions: { dubbing: { enabled: true, engine: 'python', model: { modelId: 'chatterbox-mtl-v3', path: null }, translator: { source: 'translategemma' }, params: {}, ...overrides } }
  };
}

function setup(t, { activeProfile = profile(), voiceSeconds = () => 2, voiceHold = null, translate = null, shorten = null, transcription = null } = {}) {
  const calls = { voice: [], shorten: [], mix: [], fit: [], translate: [] };
  const sidecarJobs = new Map();
  dubbing.setDeps({
    profiles: { getActiveProfile: () => activeProfile },
    catalog: {
      resolveCatalogPath: (id) => path.join(TMP, 'models', id, 'main.bin'),
      resolveCatalogExtraPaths: () => [],
      getWhisperModelPath: () => 'whisper.bin'
    },
    runtime: { paths: () => ({}), isInstalled: () => true, voiceReady: () => true },
    whisper: { WHISPER_BIN: 'whisper-cli' },
    mixer: {
      FFMPEG_BIN: 'ffmpeg',
      fitSegmentFile: async ({ input, output, tempo }) => { calls.fit.push({ input, tempo }); fs.copyFileSync(input, output); },
      mixDub: async ({ outputPath, segments, backgroundDb, onProgress }) => {
        calls.mix.push({ outputPath, segments, backgroundDb });
        fs.mkdirSync(path.dirname(outputPath), { recursive: true });
        fs.writeFileSync(outputPath, 'dub');
        if (onProgress) onProgress(1);
      }
    },
    media: {
      FFPROBE_BIN: 'ffprobe',
      probe: async () => ({ duration: 10, hasVideo: true, hasAudio: true }),
      extractSourceAudio: async (input, output) => fs.writeFileSync(output, 'x'),
      extractReference: async (input, output) => fs.writeFileSync(output, 'ref'),
      pickReferenceWindow: () => ({ start: 0, seconds: 3 })
    },
    fileExists: () => true,
    sleep: () => new Promise((resolve) => setImmediate(resolve)),
    transcribe: transcription || (async () => ({ language: 'en', segments: [
      { start: 0, end: 3, text: 'Hello there.' },
      { start: 4, end: 8, text: 'How are you today friend.' }
    ] })),
    translateSegments: translate || (async (segments, options) => {
      calls.translate.push(options.targetCode);
      return segments.map((s) => ({ id: s.id, text: `${options.targetCode}: ${s.text}`, status: 'ok' }));
    }),
    shorten: shorten || (async (text, options) => { calls.shorten.push(options.targetCode); return text.slice(0, 5); }),
    residency: { runExclusiveTask: async (task) => ({ ran: true, result: await task() }) },
    sidecar: {
      startVoice: async (body) => {
        calls.voice.push(body.items.map((i) => i.id));
        const id = `s${sidecarJobs.size}`;
        sidecarJobs.set(id, body);
        if (!voiceHold) {
          for (const item of body.items) {
            fs.mkdirSync(path.dirname(item.outputPath), { recursive: true });
            wav.writeWavMono16(item.outputPath, new Float32Array(Math.round(24000 * voiceSeconds(item, calls.voice.length))).fill(0.1), 24000);
          }
        }
        return id;
      },
      voiceStatus: async (id) => {
        if (voiceHold) return voiceHold(id, sidecarJobs.get(id));
        return { status: 'done', done: sidecarJobs.get(id).items.length, total: sidecarJobs.get(id).items.length, result: {} };
      },
      cancelVoice: async () => true
    }
  });
  t.after(() => dubbing.setDeps(null));
  return calls;
}

function upload(name = 'clase.mp4') {
  fs.mkdirSync(UPLOADS, { recursive: true });
  const file = path.join(UPLOADS, `${Date.now()}-${Math.random().toString(16).slice(2)}-${name}`);
  fs.writeFileSync(file, 'media');
  return file;
}

async function finish(id, accepted = ['done', 'error', 'cancelled', 'review']) {
  for (let i = 0; i < 400; i++) {
    const job = dubbing.get(id, USER);
    if (accepted.includes(job.status)) return job;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('el doblaje no terminó');
}

const request = (extra = {}) => ({ inputPath: upload(), originalName: 'clase.mp4', targets: ['es'], ...extra });

test('apagada, sin modelo o sin archivos: avisa y no arranca nada', (t) => {
  setup(t, { activeProfile: profile({ enabled: false }) });
  assert.throws(() => dubbing.start(USER, request()), (err) => err.code === 'NOT_READY' && /desactivada/.test(err.message) && err.state === 'off');
  setup(t, { activeProfile: profile({ model: { modelId: null, path: null } }) });
  assert.strictEqual(dubbing.getStatus().state, 'no-model');
  dubbing.setDeps({ ...{}, profiles: { getActiveProfile: () => profile() }, catalog: { resolveCatalogPath: () => 'x', resolveCatalogExtraPaths: () => [] }, fileExists: () => false });
  assert.strictEqual(dubbing.getStatus().state, 'model-missing');
  assert.match(dubbing.getStatus().notice, /Configuración → Modelos/);
});

test('un doblaje a un idioma termina, entrega un archivo con el nombre original y conserva el original y la voz hasta borrarlo', async (t) => {
  const calls = setup(t);
  const input = upload();
  const started = dubbing.start(USER, { ...request(), inputPath: input });
  assert.ok(['queued', 'running'].includes(started.status));
  const job = await finish(started.id);
  assert.strictEqual(job.status, 'done');
  assert.strictEqual(job.percent, 100);
  assert.strictEqual(job.remainingSeconds, 0);
  assert.strictEqual(job.outputs.length, 1);
  assert.strictEqual(job.outputs[0].fileName, 'clase.mp4');
  assert.match(job.outputs[0].url, /^\/outputs\/dubbing\/[0-9a-f]{32}\/clase\.mp4$/);
  assert.deepStrictEqual(calls.translate, ['es']);
  assert.strictEqual(calls.mix.length, 1);
  assert.strictEqual(calls.mix[0].segments.length, 2);
  assert.ok(fs.existsSync(input));
  assert.ok(fs.existsSync(path.join(store.workDir(job.id), 'voice')));
  assert.strictEqual(dubbing.remove(job.id, USER), true);
  assert.ok(!fs.existsSync(input));
});

test('remezclar repite solo la mezcla con otro volumen y no vuelve a generar voz', async (t) => {
  const calls = setup(t);
  const done = await finish(dubbing.start(USER, request({ backgroundDb: -18 })).id);
  const voiceRounds = calls.voice.length;
  const translations = calls.translate.length;
  assert.strictEqual(calls.mix.length, 1);
  dubbing.remix(done.id, USER, -50);
  const again = await finish(done.id);
  assert.strictEqual(again.status, 'done');
  assert.strictEqual(calls.voice.length, voiceRounds);
  assert.strictEqual(calls.translate.length, translations);
  assert.strictEqual(calls.mix.length, 2);
  assert.strictEqual(calls.mix[1].backgroundDb, -50);
});

test('un segundo remezclar con el primero en marcha devuelve el trabajo y no falla', async (t) => {
  const calls = setup(t);
  const done = await finish(dubbing.start(USER, request()).id);
  const first = dubbing.remix(done.id, USER, -50);
  const second = dubbing.remix(done.id, USER, -30);
  assert.ok(first && second);
  assert.strictEqual(second.id, done.id);
  assert.strictEqual(second.status, 'running');
  await finish(done.id);
  assert.strictEqual(calls.mix.length, 2);
  assert.strictEqual(calls.mix[1].backgroundDb, -50);
});

test('remezclar sin la voz guardada avisa que hay que repetir el doblaje', async (t) => {
  setup(t);
  const done = await finish(dubbing.start(USER, request()).id);
  fs.rmSync(path.join(store.workDir(done.id), 'voice'), { recursive: true, force: true });
  dubbing.remix(done.id, USER);
  const failed = await finish(done.id);
  assert.strictEqual(failed.status, 'error');
  assert.strictEqual(failed.errorCode, 'NO_VOICE');
});

test('con varios idiomas hay una carpeta por idioma y el idioma del archivo se omite', async (t) => {
  const calls = setup(t);
  const job = await finish(dubbing.start(USER, request({ targets: ['es', 'en', 'fr'] })).id);
  assert.strictEqual(job.status, 'done');
  assert.deepStrictEqual(calls.translate, ['es', 'fr']);
  assert.deepStrictEqual(job.outputs.map((o) => o.language), ['es', 'fr']);
  assert.match(job.outputs[0].url, /\/es\/clase\.mp4$/);
  assert.deepStrictEqual(calls.voice[0].sort(), ['es-1', 'es-2', 'fr-1', 'fr-2']);
});

test('si el destino es el idioma del archivo, falla con un mensaje claro', async (t) => {
  setup(t);
  const job = await finish(dubbing.start(USER, request({ targets: ['en'] })).id);
  assert.strictEqual(job.status, 'error');
  assert.strictEqual(job.errorCode, 'SAME_LANGUAGE');
});

test('una frase que no cabe se acorta una vez y solo esa se vuelve a hablar', async (t) => {
  const calls = setup(t, { voiceSeconds: (item, round) => (item.id === 'es-1' && round === 1 ? 10 : 2) });
  const job = await finish(dubbing.start(USER, request()).id);
  assert.strictEqual(job.status, 'done');
  assert.deepStrictEqual(calls.shorten, ['es']);
  assert.strictEqual(calls.voice.length, 2);
  assert.deepStrictEqual(calls.voice[1], ['es-1']);
});

test('una frase algo larga se acelera sin pasar por General', async (t) => {
  const calls = setup(t, { voiceSeconds: (item) => (item.id === 'es-1' ? 7 : 2) });
  const job = await finish(dubbing.start(USER, request()).id);
  assert.strictEqual(job.status, 'done');
  assert.strictEqual(calls.shorten.length, 0);
  assert.strictEqual(calls.fit.length, 1);
  assert.ok(calls.fit[0].tempo > 1 && calls.fit[0].tempo <= 1.5);
});

test('con revisión se detiene, deja editar el texto y sigue al continuar', async (t) => {
  const calls = setup(t);
  const job = await finish(dubbing.start(USER, request({ review: true })).id);
  assert.strictEqual(job.status, 'review');
  assert.strictEqual(job.sourceLanguage, 'en');
  assert.strictEqual(job.translations.es.length, 2);
  assert.strictEqual(calls.voice.length, 0);
  const edited = dubbing.editTranslation(job.id, USER, 'es', [{ id: 1, text: '  Hola   a todos. ' }]);
  assert.strictEqual(edited.translations.es[0].text, 'Hola a todos.');
  dubbing.continueReview(job.id, USER);
  const done = await finish(job.id, ['done', 'error']);
  assert.strictEqual(done.status, 'done');
  assert.strictEqual(calls.voice.length, 1);
});

test('cancelar a mitad de la voz deja el trabajo cancelado y reanudar no repite lo ya hecho', async (t) => {
  let hold = true;
  const calls = setup(t, {
    voiceHold: async (id, body) => {
      if (hold) {
        const first = body.items[0];
        fs.mkdirSync(path.dirname(first.outputPath), { recursive: true });
        if (!fs.existsSync(first.outputPath)) wav.writeWavMono16(first.outputPath, new Float32Array(48000).fill(0.1), 24000);
        return { status: 'running', done: 1, total: body.items.length };
      }
      for (const item of body.items) {
        fs.mkdirSync(path.dirname(item.outputPath), { recursive: true });
        wav.writeWavMono16(item.outputPath, new Float32Array(48000).fill(0.1), 24000);
      }
      return { status: 'done', done: body.items.length, total: body.items.length, result: {} };
    }
  });
  const started = dubbing.start(USER, request());
  for (let i = 0; i < 100 && dubbing.get(started.id, USER).stage !== 'voice'; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.throws(() => dubbing.start(USER, request()), (err) => err.code === 'BUSY');
  dubbing.cancel(started.id, USER);
  const cancelled = await finish(started.id);
  assert.strictEqual(cancelled.status, 'cancelled');
  hold = false;
  dubbing.resume(started.id, USER);
  const done = await finish(started.id, ['done', 'error']);
  assert.strictEqual(done.status, 'done');
  assert.strictEqual(calls.translate.length, 1);
  assert.deepStrictEqual(calls.voice[1], ['es-2']);
});

test('un trabajo de otro usuario no se ve ni se cancela, y entregar copia con « (2)» si el nombre existe', async (t) => {
  setup(t);
  const job = await finish(dubbing.start(USER, request()).id);
  assert.strictEqual(dubbing.get(job.id, { id: 'otro', role: 'user' }), null);
  assert.strictEqual(dubbing.get(job.id, { id: 'adm', role: 'admin' }).id, job.id);
  const folder = path.join(TMP, 'entrega');
  const first = await dubbing.deliver(job.id, USER, folder);
  const second = await dubbing.deliver(job.id, USER, folder);
  assert.strictEqual(path.basename(first[0].path), 'clase.mp4');
  assert.strictEqual(path.basename(second[0].path), 'clase (2).mp4');
  await assert.rejects(dubbing.deliver(job.id, USER, 'relativa/carpeta'), (err) => err.code === 'VALIDATION');
  assert.strictEqual(dubbing.remove(job.id, USER), true);
  assert.strictEqual(dubbing.get(job.id, USER), null);
});

test('el progreso pondera las etapas y estima el tiempo restante', () => {
  const pipeline = require('../services/dubbing/pipeline');
  assert.ok(pipeline.overall('prepare', 0) === 0);
  assert.ok(pipeline.overall('voice', 0) > pipeline.overall('translate', 1) - 1e-9);
  assert.ok(pipeline.overall('mix', 1) <= 0.999);
  let now = 0;
  const track = pipeline.createTracker(() => now);
  assert.strictEqual(track(0).remainingSeconds, null);
  now = 60000;
  const half = track(0.5);
  assert.strictEqual(half.percent, 50);
  assert.strictEqual(half.remainingSeconds, 60);
});

test('un doblaje que quedó a medias al cerrar la app se ve interrumpido y se puede reanudar', async (t) => {
  const calls = setup(t);
  const id = store.newId();
  store.save({
    id, userId: USER.id, status: 'running', createdAt: 1,
    request: { inputPath: upload(), originalName: 'clase.mp4', targets: ['es'], sourceLanguage: 'auto', outputKind: 'video', voiceMode: 'original', samplePath: null, review: false },
    settings: dubbing.getStatus().settings, translations: {}
  });
  const view = dubbing.get(id, USER);
  assert.strictEqual(view.status, 'error');
  assert.strictEqual(view.interrupted, true);
  assert.ok(dubbing.list(USER).some((item) => item.id === id && item.interrupted));
  dubbing.resume(id, USER);
  const done = await finish(id, ['done', 'error']);
  assert.strictEqual(done.status, 'done');
  assert.strictEqual(done.interrupted, false);
  assert.strictEqual(calls.mix.length, 1);
});

test('entregar con un nombre elegido lo respeta y sigue sin pisar un archivo existente', async (t) => {
  setup(t);
  const job = await finish(dubbing.start(USER, request()).id);
  const folder = path.join(TMP, 'entrega-nombre');
  const first = await dubbing.deliver(job.id, USER, folder, 'Mi doblaje.mp4');
  const second = await dubbing.deliver(job.id, USER, folder, 'Mi doblaje.mp4');
  assert.strictEqual(path.basename(first[0].path), 'Mi doblaje.mp4');
  assert.strictEqual(path.basename(second[0].path), 'Mi doblaje (2).mp4');
});

test('detecta términos antes de traducir, los protege aparte y los expone en el trabajo', async (t) => {
  let received = null;
  setup(t, {
    transcription: async () => ({ language: 'en', segments: [
      { start: 0, end: 3, text: 'We face Coffin Maker and then use the AoEs.' },
      { start: 4, end: 8, text: 'Dodge Coffin Maker again, you move.' }
    ] }),
    translate: async (segments, options) => {
      received = options;
      return segments.map((s) => ({ id: s.id, text: `es: ${s.text}`, status: 'ok' }));
    }
  });
  const job = await finish(dubbing.start(USER, request()).id);
  assert.strictEqual(job.status, 'done');
  const terms = job.autoTerms.map((x) => x.term);
  assert.ok(terms.includes('Coffin Maker') && terms.includes('AoEs'));
  assert.ok(!terms.includes('You'));
  const guard = received.protector('Hit Coffin Maker with you.');
  assert.strictEqual(guard.count, 1);
  assert.strictEqual(received.fallbackProtector, null);
});

test('en la revisión, cambiar los términos retraduce solo las frases afectadas y respeta las editadas a mano', async (t) => {
  const calls = [];
  setup(t, {
    transcription: async () => ({ language: 'en', segments: [
      { start: 0, end: 3, text: 'We face Coffin Maker now.' },
      { start: 4, end: 8, text: 'Dodge Coffin Maker again, move.' },
      { start: 9, end: 12, text: 'Then move away.' }
    ] }),
    translate: async (segments, options) => {
      calls.push(segments.map((s) => s.id));
      return segments.map((s) => ({ id: s.id, text: `es${calls.length}: ${s.text}`, status: 'ok' }));
    }
  });
  const reviewed = await finish(dubbing.start(USER, request({ review: true })).id);
  assert.strictEqual(reviewed.status, 'review');
  assert.ok(reviewed.autoTerms.some((x) => x.term === 'Coffin Maker'));
  dubbing.editTranslation(reviewed.id, USER, 'es', [{ id: 2, text: 'Esquiva a Coffin Maker otra vez.' }, { id: 1, text: 'es1: We face Coffin Maker now.' }]);
  dubbing.retranslate(reviewed.id, USER, []);
  const again = await finish(reviewed.id);
  assert.strictEqual(again.status, 'review');
  assert.deepStrictEqual(calls.at(-1), [1]);
  assert.deepStrictEqual(again.retranslated, { affected: 1, skipped: 1 });
  assert.deepStrictEqual(again.autoTerms, []);
  assert.strictEqual(again.translations.es.find((x) => x.id === 2).text, 'Esquiva a Coffin Maker otra vez.');
  assert.match(again.translations.es.find((x) => x.id === 1).text, /^es2:/);
  assert.strictEqual(again.translations.es.find((x) => x.id === 3).text, 'es1: Then move away.');
});
