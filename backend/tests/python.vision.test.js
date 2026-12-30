const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-python-vision-'));
process.env.APP_DATA_DIR = path.join(TMP, 'appdata');
process.env.TEMPEST_PYTHON_DIR = path.join(TMP, 'python');

function stub(rel, exports) {
  const file = require.resolve(rel);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

let activeProfile = null;
const describeCalls = [];
stub('../services/settings.service', { getHardwareProfile: () => 'laptop' });
stub('../services/profiles/profile.service', { getActiveProfile: () => activeProfile });
stub('../services/engine/python.sidecar', {
  describe: async (args) => { describeCalls.push(args); return { description: 'Un triángulo azul. Y un texto cortad', truncated: true, timings: { load_ms: 10, generate_ms: 20 }, vram_peak_bytes: 123, tokens: { input: 900, output: 40 } }; },
  unload: async () => true,
  peek: async () => ({ loaded: true, model: 'Qwen/Qwen3-VL-2B-Instruct' })
});

const vision = require('../services/attachment/vision.service');
const store = require('../services/profiles/profile.store');

test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const pythonVision = { enabled: true, engine: 'python', model: { modelId: null, path: null }, mmprojPath: null, params: {} };

test('sin perfil de usuario con Python, Imagen sigue en Ollama', () => {
  activeProfile = { origin: 'auto', functions: { vision: { ...pythonVision } } };
  assert.strictEqual(vision.getVisionEngine(), 'ollama');
  activeProfile = { origin: 'user', functions: { vision: { ...pythonVision, enabled: false } } };
  assert.strictEqual(vision.getVisionEngine(), 'ollama');
});

test('con Python en el perfil, describe va al sidecar y recorta la frase cortada', async () => {
  activeProfile = { origin: 'user', functions: { vision: { ...pythonVision } } };
  assert.strictEqual(vision.getVisionEngine(), 'python');
  assert.strictEqual(vision.getVisionModel(), 'Qwen/Qwen3-VL-2B-Instruct');
  const file = path.join(TMP, 'img.png');
  fs.writeFileSync(file, 'x');
  const out = await vision.describeImage(file, '¿Qué figura hay?', 'es');
  assert.strictEqual(out.description, 'Un triángulo azul.');
  assert.strictEqual(out.engine, 'python');
  assert.strictEqual(out.vramPeakBytes, 123);
  assert.deepStrictEqual(out.tokens, { input: 900, output: 40 });
  assert.match(describeCalls[0].question, /¿Qué figura hay\?/);
  assert.strictEqual(describeCalls[0].maxNewTokens, 768);
  assert.strictEqual(describeCalls[0].language, 'es');
});

test('sin el motor instalado, falta "python" y la visión no está disponible', async () => {
  activeProfile = { origin: 'user', functions: { vision: { ...pythonVision } } };
  assert.strictEqual(await vision.isVisionAvailable(), false);
  assert.strictEqual(await vision.getMissingVisionRequirement(), 'python');
  const status = await vision.getVisionSetupStatus();
  assert.strictEqual(status.engine, 'python');
  assert.strictEqual(status.pythonReady, false);
});

test('la residencia descarga y lista el modelo de Python, no el de Ollama', async (t) => {
  const residency = require('../services/engine/gpu.residency');
  let ollamaCalled = false;
  residency.setDeps({
    vision,
    sidecar: require('../services/engine/python.sidecar'),
    profiles: { getActiveProfile: () => activeProfile },
    lifecycle: { getState: () => ({ activePath: null }) },
    fetch: async () => { ollamaCalled = true; return { ok: true }; }
  });
  t.after(() => residency.setDeps(null));
  assert.strictEqual(await residency.unloadVisionModel(), true);
  const state = await residency.getResidencyState();
  assert.deepStrictEqual(state.residents, [{ fn: 'vision', engine: 'python', model: 'Qwen/Qwen3-VL-2B-Instruct' }]);
  assert.strictEqual(ollamaCalled, false);
});

test('el perfil acepta Python solo en Imagen y sin archivo de modelo', () => {
  const errors = [];
  const general = { enabled: true, engine: 'node-llama-cpp', model: { modelId: null, path: null }, params: {} };
  const base = {
    id: 'p1', name: 'Prueba', origin: 'user', hardwareClass: 'laptop', parallel: false,
    functions: { general: { ...general, engine: 'node-llama-cpp', model: { modelId: 'qwen', path: null } }, vision: { ...pythonVision } }
  };
  errors.push(...store.validateProfile(base, { knownModelIds: ['qwen'] }));
  assert.deepStrictEqual(errors.filter((e) => e.startsWith('vision')), []);
  const bad = store.validateProfile({ ...base, functions: { ...base.functions, general: { ...base.functions.general, engine: 'python' } } }, { knownModelIds: ['qwen'] });
  assert.ok(bad.some((e) => /general: el motor Python solo sirve para la función Imagen/.test(e)));
});
