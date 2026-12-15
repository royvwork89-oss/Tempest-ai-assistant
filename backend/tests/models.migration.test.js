'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { migrateModelsDir } = require('../utils/migrateModelsDir');

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-mig-'));
  const legacy = path.join(root, 'models-localai');
  const modelsDir = path.join(root, 'modelos');
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(path.join(legacy, 'whisper'), { recursive: true });
  fs.mkdirSync(dataDir);
  fs.writeFileSync(path.join(legacy, 'a.gguf'), 'viejo');
  fs.writeFileSync(path.join(legacy, 'whisper', 'w.bin'), 'w');
  fs.writeFileSync(path.join(dataDir, 'model-library.json'), JSON.stringify({ models: [{ path: path.join(legacy, 'a.gguf') }] }));
  return { root, legacy, modelsDir, dataDir };
}

const library = (dataDir) => JSON.parse(fs.readFileSync(path.join(dataDir, 'model-library.json'), 'utf8'));

test('renombra la carpeta vieja y actualiza las rutas guardadas', () => {
  const { root, legacy, modelsDir, dataDir } = setup();
  assert.equal(migrateModelsDir({ modelsDir, dataDir }), modelsDir);
  assert.equal(fs.existsSync(legacy), false);
  assert.ok(fs.existsSync(path.join(modelsDir, 'whisper', 'w.bin')));
  assert.equal(library(dataDir).models[0].path, path.join(modelsDir, 'a.gguf'));
  fs.rmSync(root, { recursive: true, force: true });
});

test('con las dos carpetas une sin sobrescribir', () => {
  const { root, legacy, modelsDir, dataDir } = setup();
  fs.mkdirSync(modelsDir);
  fs.writeFileSync(path.join(modelsDir, 'a.gguf'), 'nuevo');
  migrateModelsDir({ modelsDir, dataDir });
  assert.equal(fs.readFileSync(path.join(modelsDir, 'a.gguf'), 'utf8'), 'nuevo');
  assert.equal(fs.readFileSync(path.join(legacy, 'a.gguf'), 'utf8'), 'viejo');
  assert.ok(fs.existsSync(path.join(modelsDir, 'whisper', 'w.bin')));
  fs.rmSync(root, { recursive: true, force: true });
});

test('una carpeta de modelos con otro nombre no se toca', () => {
  const { root, legacy, dataDir } = setup();
  const own = path.join(root, 'mis-modelos');
  assert.equal(migrateModelsDir({ modelsDir: own, dataDir }), own);
  assert.ok(fs.existsSync(legacy));
  fs.rmSync(root, { recursive: true, force: true });
});
