const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-docsearch-'));
process.env.APP_DATA_DIR = dir;
const service = require('../services/profiles/profile.service');
const store = require('../services/profiles/profile.store');
const matrix = require('../services/model.router/capability.matrix');

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('los recomendados traen bge-m3 con su corte y pasan la validación', () => {
  for (const hardware of ['laptop', 'desktop']) {
    const profile = service.buildAutoProfile(hardware);
    assert.strictEqual(profile.functions.docSearch.model.modelId, 'bge-m3');
    assert.strictEqual(profile.functions.docSearch.params.threshold.value, 0.45);
    assert.deepStrictEqual(store.validateProfile(profile).filter((e) => e.startsWith('docSearch')), []);
  }
});

test('un perfil guardado sin la función la recibe y conserva el apagado', () => {
  service.ensureStore();
  store.mutate((d) => { for (const p of d.profiles) delete p.functions.docSearch; });
  assert.ok(service.ensureStore().profiles.every((p) => p.functions.docSearch.enabled === true));
  service.setAutoFunction('auto-breeze', 'docSearch', false);
  assert.strictEqual(service.ensureStore().profiles.find((p) => p.id === 'auto-breeze').functions.docSearch.enabled, false);
});

test('un clon no hereda la función', () => {
  service.ensureStore();
  const copy = service.duplicateProfile('auto-breeze', new Map([['bge-m3', true], ['qwen2.5-3b-q5', true]]), 'copia');
  assert.strictEqual(copy.functions.docSearch, undefined);
});

test('el modelo de búsqueda nunca se elige para conversar', () => {
  for (const hardware of ['laptop', 'desktop']) {
    const every = Object.values(matrix.MATRIX[hardware]).map((e) => e.modelId).filter((id) => id !== 'bge-m3');
    assert.throws(() => matrix.resolve('general-fast', hardware, every));
  }
});

test('se rechazan un corte fuera de rango y un modelo que no es de búsqueda', () => {
  const profile = service.buildAutoProfile('laptop');
  profile.functions.docSearch.params.threshold.value = 2;
  profile.functions.docSearch.model.modelId = 'qwen2.5-3b-q5';
  assert.strictEqual(store.validateProfile(profile).filter((e) => e.startsWith('docSearch')).length, 2);
});
