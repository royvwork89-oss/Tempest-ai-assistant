const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-image-gen-'));
process.env.APP_DATA_DIR = path.join(TMP, 'appdata');
process.env.TEMPEST_PYTHON_DIR = path.join(TMP, 'python');

const imageGen = require('../services/image.generation.service');
const sidecar = require('../services/engine/python.sidecar');
const runtime = require('../services/engine/python.runtime');
const store = require('../services/profiles/profile.store');
const { detect } = require('../services/model.router/task.detector');
const { FUNCTIONS, functionForTask } = require('../services/model.router/function.registry');

const MODEL = path.join(TMP, 'sd15.safetensors');
fs.writeFileSync(MODEL, 'x');

test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const profileWith = (imageGenFn) => ({
  name: 'Prueba',
  functions: { general: { enabled: true }, ...(imageGenFn ? { imageGen: imageGenFn } : {}) }
});

test('el registro define Generar imagen con motor Python y disparadores visibles', () => {
  const fn = FUNCTIONS.find((f) => f.key === 'imageGen');
  assert.deepStrictEqual(fn.engines, ['python']);
  assert.strictEqual(fn.kind, 'image');
  assert.ok(fn.triggers.includes('dibuja'));
  assert.strictEqual(functionForTask('image-gen'), 'imageGen');
});

test('los disparadores reconocen pedidos de imagen y extraen la descripción', () => {
  assert.ok(imageGen.matches('Dibuja un gato astronauta'));
  assert.ok(imageGen.matches('genera una imagen de un faro'));
  assert.ok(!imageGen.matches('explica cómo funciona un faro'));
  for (const ok of ['crea imagen de un eco', 'Realiza una imagen de un faro', 'pinta una imagen de un bosque', 'genera 3 imágenes de gatos', 'créame una nueva foto de un faro', 'haz una ilustración de un dragón', 'Genérame una imagen']) {
    assert.ok(imageGen.matches(ok), ok);
  }
  for (const no of ['explica esta imagen', 'crea un texto sobre una imagen adjunta', 'regenera una imagen', 'realiza un análisis de la foto del informe', 'haz un resumen de la imagen']) {
    assert.ok(!imageGen.matches(no), no);
  }
  assert.strictEqual(imageGen.extractPrompt('realiza una imagen de un faro'), 'un faro');
  assert.strictEqual(imageGen.extractPrompt('genera una imagen de un faro al atardecer'), 'un faro al atardecer');
  assert.strictEqual(imageGen.extractPrompt('Dibuja un gato astronauta'), 'un gato astronauta');
  assert.strictEqual(imageGen.extractPrompt('dibuja'), 'dibuja');
});

test('el detector manda a image-gen solo sin adjuntos y fuera del modo código', () => {
  assert.strictEqual(detect({ rawMessage: 'dibuja un faro', mode: 'general' }).profile, 'image-gen');
  assert.notStrictEqual(detect({ rawMessage: 'dibuja un faro', mode: 'general', files: [{ size: 1 }] }).profile, 'image-gen');
  assert.notStrictEqual(detect({ rawMessage: 'dibuja un faro', mode: 'coder' }).profile, 'image-gen');
});

test('el perfil acepta imageGen con .safetensors y rechaza parámetros ajenos', () => {
  const base = { origin: 'user', hardwareClass: 'laptop' };
  const ok = { ...base, ...profileWith({ enabled: true, engine: 'python', model: { path: MODEL }, params: { steps: { value: 20, origin: 'suggested' }, width: { value: 512, origin: 'suggested' } } }) };
  ok.functions.general = { enabled: true, engine: 'node-llama-cpp', model: { modelId: 'x' } };
  assert.deepStrictEqual(store.validateProfile(ok, { knownModelIds: ['x'] }), []);

  const bad = JSON.parse(JSON.stringify(ok));
  bad.functions.imageGen.model.path = path.join(TMP, 'modelo.gguf');
  bad.functions.imageGen.params.width.value = 513;
  bad.functions.imageGen.params.gpuLayers = { value: 1, origin: 'edited' };
  const errors = store.validateProfile(bad, { knownModelIds: ['x'] }).join(' | ');
  assert.match(errors, /\.safetensors/);
  assert.match(errors, /múltiplo de 8/);
  assert.match(errors, /gpuLayers/);

  const noModel = JSON.parse(JSON.stringify(ok));
  noModel.functions.imageGen.model = { path: null };
  assert.match(store.validateProfile(noModel, { knownModelIds: ['x'] }).join(' | '), /falta el modelo/);

  const chatEngine = JSON.parse(JSON.stringify(ok));
  chatEngine.functions.imageGen.engine = 'ollama';
  assert.match(store.validateProfile(chatEngine, { knownModelIds: ['x'] }).join(' | '), /solo funciona con el motor Python/);
});

test('exportar e importar un perfil con imageGen vuelve a encontrar el .safetensors en modelos', () => {
  const modelsDir = path.join(TMP, 'modelos');
  fs.mkdirSync(modelsDir, { recursive: true });
  fs.writeFileSync(path.join(modelsDir, 'sd15.safetensors'), 'x');
  process.env.MODELS_DIR = modelsDir;
  const profiles = require('../services/profiles/profile.service');
  const general = profiles.buildAutoProfile('laptop').functions.general;
  const exported = {
    format: 'tempest-profile',
    formatVersion: 2,
    name: 'Con imagen',
    functions: {
      general: { ...general, model: { modelId: general.model.modelId } },
      imageGen: { enabled: true, engine: 'python', model: { fileName: 'sd15.safetensors' }, params: { steps: { value: 20, origin: 'suggested' } } }
    }
  };
  const imported = profiles.importProfile(exported);
  assert.strictEqual(imported.functions.imageGen.model.path, path.join(modelsDir, 'sd15.safetensors'));

  const missing = JSON.parse(JSON.stringify(exported));
  missing.functions.imageGen.model.fileName = 'otro.safetensors';
  assert.throws(() => profiles.importProfile(missing), (err) => err.code === 'MODEL_MISSING');

  const wrongExtension = JSON.parse(JSON.stringify(exported));
  wrongExtension.functions.imageGen.model.fileName = 'sd15.gguf';
  assert.throws(() => profiles.importProfile(wrongExtension), (err) => err.code === 'MODEL_MISSING');
  delete process.env.MODELS_DIR;
});

function statusDeps({ profile, installed = true, config = true }) {
  return {
    profiles: { getActiveProfile: () => profile },
    runtime: { paths: () => ({}), isInstalled: () => installed, imageConfigReady: () => config }
  };
}

test('getStatus distingue apagada, sin modelo, sin Python y sin configuración', (t) => {
  t.after(() => imageGen.setDeps(null));
  const on = { enabled: true, engine: 'python', model: { path: MODEL }, params: { steps: { value: 30 } } };

  imageGen.setDeps(statusDeps({ profile: profileWith(null) }));
  assert.strictEqual(imageGen.getStatus().state, 'off');
  assert.match(imageGen.noticeFor(imageGen.getStatus()), /desactivada/);

  imageGen.setDeps(statusDeps({ profile: profileWith({ ...on, model: { path: null } }) }));
  assert.strictEqual(imageGen.getStatus().state, 'no-model');

  imageGen.setDeps(statusDeps({ profile: profileWith(on), installed: false }));
  assert.strictEqual(imageGen.getStatus().state, 'python-missing');

  imageGen.setDeps(statusDeps({ profile: profileWith(on), config: false }));
  assert.strictEqual(imageGen.getStatus().state, 'config-missing');

  imageGen.setDeps(statusDeps({ profile: profileWith(on) }));
  const ready = imageGen.getStatus();
  assert.strictEqual(ready.state, 'ready');
  assert.strictEqual(ready.params.steps, 30);
  assert.strictEqual(ready.params.width, 512);
});

test('generate arma una ruta segura dentro de outputs/images y devuelve la URL', async (t) => {
  t.after(() => imageGen.setDeps(null));
  let request = null;
  imageGen.setDeps({
    ...statusDeps({ profile: profileWith({ enabled: true, engine: 'python', model: { path: MODEL }, params: {} }) }),
    now: () => 1700000000000,
    residency: { runImageTask: async (task) => ({ ran: true, result: await task() }) },
    sidecar: {
      generateImage: async (args) => {
        request = args;
        return { ok: true, seed: 7, steps: 20, image: { width: 512, height: 512 }, model: 'sd15.safetensors', device: 'cuda', timings: { load_ms: 10, generate_ms: 20 }, vram_peak_bytes: 1 };
      }
    }
  });
  const result = await imageGen.generate({ message: 'dibuja un faro', chatId: '../../etc/pas swd' });
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.url, '/outputs/images/______etc_pas_swd/img-1700000000000.png');
  assert.strictEqual(request.prompt, 'un faro');
  assert.strictEqual(request.modelPath, MODEL);
  const images = path.join(process.env.APP_DATA_DIR, 'outputs', 'images');
  assert.ok(path.resolve(request.outputPath).startsWith(images + path.sep));
});

test('generate avisa sin llamar al sidecar si la función no está lista o la GPU no se liberó', async (t) => {
  t.after(() => imageGen.setDeps(null));
  let called = false;
  const sidecarStub = { generateImage: async () => { called = true; } };
  imageGen.setDeps({ ...statusDeps({ profile: profileWith(null) }), sidecar: sidecarStub });
  const off = await imageGen.generate({ message: 'dibuja un faro', chatId: 'c1' });
  assert.strictEqual(off.ok, false);
  assert.strictEqual(called, false);

  imageGen.setDeps({
    ...statusDeps({ profile: profileWith({ enabled: true, engine: 'python', model: { path: MODEL }, params: {} }) }),
    residency: { runImageTask: async () => ({ ran: false, skipped: 'busy' }) },
    sidecar: sidecarStub
  });
  const busy = await imageGen.generate({ message: 'dibuja un faro', chatId: 'c1' });
  assert.strictEqual(busy.ok, false);
  assert.match(busy.notice, /ocupado/);
  assert.strictEqual(called, false);
});

function fakeProc(pid) {
  const proc = new EventEmitter();
  proc.pid = pid;
  proc.exitCode = null;
  proc.signalCode = null;
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  return proc;
}

test('generateImage arranca el sidecar sin exigir el modelo de visión y envía el cuerpo del contrato', async (t) => {
  const proc = fakeProc(5151);
  let spawnOpts = null;
  let body = null;
  sidecar.setDeps({
    pidFile: path.join(TMP, 'sidecar.pid'),
    runtime: { ...runtime, isReady: () => false, isInstalled: () => true },
    killTree: () => { proc.exitCode = 1; proc.emit('exit', 1); },
    spawn: (cmd, args, opts) => { spawnOpts = opts; return proc; },
    fetch: async (url, opts) => {
      if (url.endsWith('/v1/health')) return { ok: true, status: 200, json: async () => ({ ok: true, service: 'tempest-python-sidecar', python: '3.14' }) };
      if (url.endsWith('/v1/image/generate')) {
        body = JSON.parse(opts.body);
        return { ok: true, status: 200, json: async () => ({ ok: true, output_path: body.output_path, seed: 5 }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, unloaded: true }) };
    }
  });
  t.after(async () => { await sidecar.stop(); sidecar.setDeps(null); });
  const out = path.join(TMP, 'out.png');
  const data = await sidecar.generateImage({ prompt: 'p', modelPath: MODEL, outputPath: out, steps: 10, guidanceScale: 7, width: 512, height: 512, seed: 5, scheduler: 'default' });
  assert.strictEqual(data.seed, 5);
  assert.deepStrictEqual(body, { prompt: 'p', negative_prompt: '', model_path: MODEL, output_path: out, steps: 10, guidance_scale: 7, width: 512, height: 512, seed: 5, scheduler: 'default' });
  assert.ok(spawnOpts.env.TEMPEST_SD15_CONFIG_DIR.endsWith('sd15-config'));
  assert.ok(spawnOpts.env.TEMPEST_IMAGE_OUTPUT_DIR.endsWith(path.join('outputs', 'images')));
});

test('Breeze y Storm traen Generar imagen apagada con el modelo de la matriz', () => {
  const profiles = require('../services/profiles/profile.service');
  const { MATRIX } = require('../services/model.router/capability.matrix');
  for (const hardwareClass of ['laptop', 'desktop']) {
    const fn = profiles.buildAutoProfile(hardwareClass).functions.imageGen;
    assert.deepStrictEqual(
      { enabled: fn.enabled, engine: fn.engine, modelId: fn.model.modelId, path: fn.model.path },
      { enabled: false, engine: 'python', modelId: MATRIX[hardwareClass]['image-gen'].modelId, path: null }
    );
    assert.deepStrictEqual(Object.keys(fn.params).sort(), ['guidanceScale', 'height', 'scheduler', 'seed', 'steps', 'width']);
    assert.strictEqual(fn.params.steps.value, hardwareClass === 'desktop' ? 9 : 20);
  }
});

test('el modelo de imagen de la matriz no se elige como modelo de chat de último recurso', () => {
  const { resolve, MATRIX } = require('../services/model.router/capability.matrix');
  const everyChat = Object.values(MATRIX.laptop).filter((e) => e.provider !== 'python').map((e) => e.modelId);
  assert.throws(() => resolve('inexistente', 'laptop', everyChat), /No hay modelos disponibles/);
});

test('un clon de Breeze nace sin Generar imagen: apagada y sin modelo', () => {
  const profiles = require('../services/profiles/profile.service');
  const general = profiles.buildAutoProfile('laptop').functions.general.model.modelId;
  const clone = profiles.duplicateProfile('auto-breeze', new Map([[general, true], ['sd15-fp16', true]]), 'Clon sin imagen');
  assert.strictEqual(clone.functions.imageGen, undefined);
});

test('un perfil recomendado guardado sin Generar imagen la recibe apagada y conserva lo que el usuario encendió', () => {
  const profiles = require('../services/profiles/profile.service');
  const data = store.read();
  store.write({ ...data, profiles: data.profiles.map((p) => {
    if (p.id !== 'auto-breeze') return p;
    const { imageGen, ...rest } = p.functions;
    return { ...p, functions: rest };
  }) });
  assert.strictEqual(store.read().profiles.find((p) => p.id === 'auto-breeze').functions.imageGen, undefined);
  profiles.ensureStore();
  assert.strictEqual(store.read().profiles.find((p) => p.id === 'auto-breeze').functions.imageGen.enabled, false);
  profiles.setAutoFunction('auto-breeze', 'imageGen', true);
  assert.strictEqual(profiles.getProfile('auto-breeze').functions.imageGen.enabled, true);
  profiles.setAutoFunction('auto-breeze', 'imageGen', false);
  assert.strictEqual(profiles.getProfile('auto-breeze').functions.imageGen.enabled, false);
});

test('getStatus avisa que el modelo del perfil recomendado no está descargado y lo usa si existe', (t) => {
  t.after(() => imageGen.setDeps(null));
  const recommended = { enabled: true, engine: 'python', model: { modelId: 'sd15-fp16', path: null }, params: {} };
  imageGen.setDeps({ ...statusDeps({ profile: profileWith(recommended) }), catalogPath: () => MODEL, fileExists: () => false });
  const missing = imageGen.getStatus();
  assert.strictEqual(missing.state, 'model-missing');
  assert.match(imageGen.noticeFor(missing), /no está descargado/);
  imageGen.setDeps({ ...statusDeps({ profile: profileWith(recommended) }), catalogPath: () => MODEL, fileExists: () => true });
  const ready = imageGen.getStatus();
  assert.strictEqual(ready.state, 'ready');
  assert.strictEqual(ready.modelPath, MODEL);
});
