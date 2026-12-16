const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-upgrade-'));
process.env.APP_DATA_DIR = dir;
const dataDir = require('../config/appPaths').DATA_DIR;
fs.mkdirSync(dataDir, { recursive: true });
const fn = (modelId) => ({ enabled: true, engine: 'node-llama-cpp', model: { modelId, path: null }, mmprojPath: null, params: {} });
const file = path.join(dataDir, 'model-profiles.json');
fs.writeFileSync(file, JSON.stringify({
  schemaVersion: 1, mode: 'basic', activeProfileId: 'user-1', lastGoodProfileId: null, hardwareChoice: 'user', detected: null,
  profiles: [{ id: 'user-1', name: 'Mio', origin: 'user', hardwareClass: 'laptop', routing: { source: 'functions' }, parallel: false,
    functions: { general: fn('qwen2.5-3b-q4'), code: fn('qwen2.5-coder-3b-q8') } }]
}));
const profiles = require('../services/profiles/profile.service');

test('un perfil del esquema 1 conserva sus modelos y deja copia', () => {
  const active = profiles.getActiveProfile();
  assert.deepStrictEqual(Object.keys(active.functions).sort(), ['codeFast', 'codeHeavy', 'general', 'patch']);
  assert.strictEqual(active.functions.patch.model.modelId, 'qwen2.5-coder-3b-q8');
  assert.strictEqual(profiles.getState().schemaVersion, 2);
  assert.ok(fs.existsSync(path.join(dataDir, 'model-profiles.pre-v2.json')));
  const pool = profiles.buildPool(active);
  assert.strictEqual(pool['explain-deep'].fn, 'general');
  assert.strictEqual(pool['coder-heavy'].modelId, 'qwen2.5-coder-3b-q8');
});

test('los parámetros son los de la función que atiende, aunque repitan archivo', async () => {
  const { getParamsFor, useFunction } = require('../services/profiles/profile.params');
  const active = profiles.getActiveProfile();
  const param = (value) => ({ temperature: { value, origin: 'edited' } });
  active.functions.general.params = param(0.1);
  active.functions.explain = { ...fn('qwen2.5-3b-q4'), params: param(0.9) };
  profiles.updateProfile('user-1', { functions: active.functions });
  assert.strictEqual(getParamsFor('qwen2.5-3b-q4').temperature, 0.1);
  await (async () => {
    useFunction('explain');
    assert.strictEqual(getParamsFor('qwen2.5-3b-q4').temperature, 0.9);
  })();
});
