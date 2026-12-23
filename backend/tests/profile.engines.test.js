const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.APP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-engines-'));
fs.mkdirSync(require('../config/appPaths').DATA_DIR, { recursive: true });
const profiles = require('../services/profiles/profile.service');

const fn = (modelId, engine) => ({ enabled: true, engine, model: { modelId, path: null }, mmprojPath: null, params: {} });

test('cada función de un perfil propio conserva su motor al crear', () => {
  const created = profiles.createProfile({
    name: 'Motores propios',
    functions: { general: fn('qwen2.5-3b-q4', 'localai'), codeFast: fn('qwen2.5-coder-3b-q8', 'node-llama-cpp') },
  });
  assert.strictEqual(created.functions.general.engine, 'localai');
  assert.strictEqual(created.functions.codeFast.engine, 'node-llama-cpp');
});

test('cambiar el motor de General al actualizar no mueve a las demás', () => {
  const created = profiles.createProfile({
    name: 'Motores al editar',
    functions: { general: fn('qwen2.5-3b-q4', 'node-llama-cpp'), codeFast: fn('qwen2.5-coder-3b-q8', 'node-llama-cpp') },
  });
  const updated = profiles.updateProfile(created.id, {
    functions: { general: fn('qwen2.5-3b-q4', 'localai'), codeFast: fn('qwen2.5-coder-3b-q8', 'node-llama-cpp') },
  });
  assert.strictEqual(updated.functions.general.engine, 'localai');
  assert.strictEqual(updated.functions.codeFast.engine, 'node-llama-cpp');
});

test('los perfiles recomendados usan llama.cpp u Ollama, salvo Generar imagen que usa Python', () => {
  const auto = profiles.getState().profiles.filter((p) => p.origin === 'auto');
  assert.ok(auto.length > 0);
  for (const p of auto) {
    for (const [key, f] of Object.entries(p.functions)) if (f && f.engine) assert.ok((['imageGen', 'videoGen', 'videoSound', 'dubbing'].includes(key) ? ['python'] : ['node-llama-cpp', 'ollama']).includes(f.engine), key);
  }
});
