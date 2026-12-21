'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-folder-'));
const current = path.join(root, 'actual');
const other = path.join(root, 'otra');
for (const dir of [current, path.join(current, 'whisper'), other, path.join(other, 'whisper')]) fs.mkdirSync(dir, { recursive: true });
process.env.APP_DATA_DIR = path.join(root, 'app');
process.env.MODELS_DIR = current;
process.env.MODELS_DIR_DEFAULT = current;

const { resolveModelsDir } = require('../utils/modelsDirSetting');
const { followModelsDir } = require('../utils/migrateModelsDir');
const folder = require('../services/localai/models.folder');
const { DATA_DIR } = require('../config/appPaths');

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('la vista previa no cuenta Whisper, que tiene carpeta fija', () => {
  fs.writeFileSync(path.join(other, 'whisper', 'ggml-large-v3.bin'), 'x');
  const preview = folder.previewFolder(other);
  assert.ok(!preview.found.concat(preview.missing).some((m) => m.modelId === 'whisper-large-v3'));
  assert.ok(!preview.found.concat(preview.missing).some((m) => m.modelId === 'whisper-cli'));
});

test('una carpeta que no existe o una ruta relativa se rechazan', () => {
  assert.throws(() => folder.previewFolder(path.join(root, 'no-existe')), { code: 'VALIDATION' });
  assert.throws(() => folder.previewFolder('modelos'), { code: 'VALIDATION' });
});

test('la carpeta elegida gana sobre la variable de entorno y se puede restablecer', () => {
  const saved = folder.setFolder(other);
  assert.strictEqual(saved.pendingPath, other);
  const next = resolveModelsDir({ envDir: path.join(root, 'env'), defaultDir: current, dataDir: DATA_DIR });
  assert.deepStrictEqual([next.dir, next.origin, next.available, next.previous], [other, 'user', true, current]);
  folder.setFolder(null);
  const reset = resolveModelsDir({ envDir: current, defaultDir: current, dataDir: DATA_DIR });
  assert.deepStrictEqual([reset.dir, reset.origin], [current, 'default']);
});

test('una carpeta elegida que desaparece queda como no disponible, sin volver a la de fábrica', () => {
  const gone = path.join(root, 'usb');
  fs.mkdirSync(gone);
  folder.setFolder(gone);
  fs.rmdirSync(gone);
  const next = resolveModelsDir({ envDir: current, defaultDir: current, dataDir: DATA_DIR });
  assert.deepStrictEqual([next.dir, next.available], [gone, false]);
  folder.setFolder(null);
});

test('al cambiar de carpeta las rutas siguen al archivo y los ocultos siguen ocultos', () => {
  fs.writeFileSync(path.join(other, 'a.gguf'), 'x');
  const file = path.join(DATA_DIR, 'model-library.json');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({
    schemaVersion: 1,
    models: [{ id: '1', path: path.join(current, 'a.gguf') }, { id: '2', path: path.join(current, 'solo-aqui.gguf') }],
    hidden: [path.join(current, 'Oculto.gguf').toLowerCase()]
  }));
  followModelsDir({ dataDir: DATA_DIR, previousDir: current, newDir: other });
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(data.models[0].path, path.join(other, 'a.gguf'));
  assert.strictEqual(data.models[1].path, path.join(current, 'solo-aqui.gguf'));
  assert.ok(data.hidden.includes(path.join(other, 'Oculto.gguf').toLowerCase()));
});

test('Whisper se busca primero en la carpeta de fábrica y la elegida es solo respaldo', () => {
  const catalog = require('../services/localai/models.catalog');
  const saved = [process.env.MODELS_DIR, process.env.MODELS_DIR_DEFAULT];
  const factory = path.join(root, 'fabrica');
  const chosenFile = path.join(other, 'whisper', 'ggml-large-v3.bin');
  const factoryFile = path.join(factory, 'whisper', 'ggml-large-v3.bin');
  try {
    process.env.MODELS_DIR = other;
    process.env.MODELS_DIR_DEFAULT = factory;
    fs.rmSync(chosenFile, { force: true });
    assert.strictEqual(catalog.getWhisperModelPath(), factoryFile);
    fs.writeFileSync(chosenFile, 'x');
    assert.strictEqual(catalog.getWhisperModelPath(), chosenFile);
    fs.mkdirSync(path.dirname(factoryFile), { recursive: true });
    fs.writeFileSync(factoryFile, 'x');
    assert.strictEqual(catalog.getWhisperModelPath(), factoryFile);
  } finally {
    [process.env.MODELS_DIR, process.env.MODELS_DIR_DEFAULT] = saved;
    if (saved[0] === undefined) delete process.env.MODELS_DIR;
    if (saved[1] === undefined) delete process.env.MODELS_DIR_DEFAULT;
  }
});
