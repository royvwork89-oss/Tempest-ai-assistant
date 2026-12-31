const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.APP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-contexto-'));
fs.mkdirSync(require('../config/appPaths').DATA_DIR, { recursive: true });
const profiles = require('../services/profiles/profile.service');
const store = require('../services/profiles/profile.store');
const { getEffectiveContextSize, getContextSize } = require('../services/localai/token.profiles');

const setDocuments = (value, extra = {}) => store.mutate((d) => {
  const active = d.profiles.find((p) => p.id === d.activeProfileId);
  Object.assign(active, extra);
  active.functions.documents.params.contextSize = { value, origin: extra.origin === 'user' ? 'edited' : 'suggested', suggested: value };
});

test('Storm lee documentos con 16k y las demás funciones siguen con la ventana del modelo', () => {
  const { getFactoryContext } = require('../services/profiles/profile.params');
  const active = profiles.getActiveProfile();
  const { functions } = store.read().profiles.find((p) => p.id === 'auto-storm');
  assert.strictEqual(functions.documents.params.contextSize.value, 16384);
  for (const key of ['general', 'codeFast', 'codeHeavy', 'patch', 'explain']) {
    assert.strictEqual(functions[key].params.contextSize.value, getContextSize(functions[key].model.modelId), key);
  }
  const model = active.functions.documents.model.modelId;
  assert.strictEqual(getFactoryContext(model, 'documents'), active.functions.documents.params.contextSize.value);
  assert.strictEqual(getFactoryContext(model, 'dubbing'), null);
  assert.strictEqual(getFactoryContext('otro-modelo', 'documents'), null);
});

test('Breeze conserva la ventana normal de sus modelos', () => {
  profiles.getActiveProfile();
  const { functions } = store.read().profiles.find((p) => p.id === 'auto-breeze');
  for (const key of ['general', 'codeFast', 'codeHeavy', 'patch', 'explain', 'documents']) {
    assert.strictEqual(functions[key].params.contextSize.value, getContextSize(functions[key].model.modelId), key);
  }
});

test('un perfil automático con un valor antiguo recibe el de fábrica', () => {
  const expected = profiles.getActiveProfile().functions.documents.params.contextSize.value;
  setDocuments(1234);
  assert.strictEqual(profiles.getActiveProfile().functions.documents.params.contextSize.value, expected);
});

test('en un perfil propio manda el valor de su función y no se reescribe', () => {
  const model = profiles.getActiveProfile().functions.documents.model.modelId;
  setDocuments(12288, { origin: 'user' });
  assert.strictEqual(profiles.getActiveProfile().functions.documents.params.contextSize.value, 12288);
  assert.strictEqual(getEffectiveContextSize(model, 'documents'), 12288);
});
