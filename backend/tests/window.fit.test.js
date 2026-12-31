const test = require('node:test');
const assert = require('node:assert');
const { fitWindow, suggestWindow } = require('../services/engine/window.fit');

const GB = 1024 ** 3;
let seq = 0;
const engineWith = ({ free = 0, total = 12 * GB, loaded = 0, base = 5 * GB, perToken = GB / 8192, fail = false }) => ({
  detectHardware: async () => ({ vramFree: free, vramTotal: total }),
  getLoadedModelInfo: () => (loaded ? { sizeBytes: loaded } : null),
  estimate: async ({ contextSize }) => {
    if (fail) throw new Error('GGUF ilegible');
    return { gpuVramBytes: base + contextSize * perToken };
  }
});
const model = (system = null) => ({ modelPath: `modelo-${++seq}.gguf`, gpuLayers: 99, systemFree: async () => system });

test('deja la ventana grande cuando cabe con margen', async () => {
  const engine = engineWith({ free: 8 * GB });
  assert.strictEqual(await fitWindow({ engine, ...model(), wanted: 16384, normal: 8192 }), 16384);
});

test('baja a la normal cuando otra aplicación ocupa la tarjeta', async () => {
  const engine = engineWith({ free: 7 * GB });
  assert.strictEqual(await fitWindow({ engine, ...model(), wanted: 16384, normal: 8192 }), 8192);
});

test('cree a la lectura del sistema cuando el motor no ve lo que ocupan otros programas', async () => {
  const engine = engineWith({ free: 11 * GB });
  assert.strictEqual(await fitWindow({ engine, ...model(7 * GB), wanted: 16384, normal: 8192 }), 8192);
  assert.strictEqual(await fitWindow({ engine, ...model(10 * GB), wanted: 16384, normal: 8192 }), 16384);
});

test('con muy poca memoria baja por debajo de la normal, hasta el mínimo', async () => {
  const engine = engineWith({ free: 6.6 * GB });
  assert.strictEqual(await fitWindow({ engine, ...model(), wanted: 16384, normal: 8192, floor: 4096 }), 4096);
  assert.strictEqual(await fitWindow({ engine: engineWith({ free: null }), ...model(), wanted: 16384, normal: 8192, floor: 4096 }), 8192);
});

test('con otra respuesta en curso usa la última medida en reposo', async () => {
  const target = model();
  const base = { ...target, wanted: 16384, normal: 8192 };
  const full = engineWith({ free: 1 * GB });
  assert.strictEqual(await fitWindow({ engine: full, ...base, busy: true }), 16384);
  assert.strictEqual(await fitWindow({ engine: engineWith({ free: 7 * GB }), ...base }), 8192);
  assert.strictEqual(await fitWindow({ engine: full, ...base, busy: true }), 8192);
});

test('cuenta como disponible la memoria del modelo ya cargado', async () => {
  const engine = engineWith({ free: 3 * GB, loaded: 5 * GB });
  assert.strictEqual(await fitWindow({ engine, ...model(), wanted: 16384, normal: 8192 }), 16384);
});

test('sin datos de memoria o del modelo usa la ventana normal', async () => {
  assert.strictEqual(await fitWindow({ engine: engineWith({ free: null }), ...model(), wanted: 16384, normal: 8192 }), 8192);
  assert.strictEqual(await fitWindow({ engine: engineWith({ free: 8 * GB, fail: true }), ...model(), wanted: 16384, normal: 8192 }), 8192);
});

test('la sugerencia sigue al modelo y a la VRAM del equipo', async () => {
  assert.strictEqual(await suggestWindow({ engine: engineWith({}), ...model(), trainContext: 131072 }), 16384);
  assert.strictEqual(await suggestWindow({ engine: engineWith({}), ...model(), trainContext: 8192 }), 8192);
  assert.strictEqual(await suggestWindow({ engine: engineWith({ total: 6 * GB, base: 2 * GB, perToken: GB / 4096 }), ...model(), trainContext: 32768 }), 8192);
  assert.strictEqual(await suggestWindow({ engine: engineWith({}), ...model(), trainContext: null }), 4096);
  assert.strictEqual(await suggestWindow({ engine: engineWith({ total: null }), ...model(), trainContext: 131072 }), 4096);
});
