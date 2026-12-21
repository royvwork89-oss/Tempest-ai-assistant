'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-locations-'));
const globalDir = path.join(root, 'global');
const customDir = path.join(root, 'otro-disco');
for (const dir of [globalDir, customDir]) fs.mkdirSync(dir, { recursive: true });
process.env.APP_DATA_DIR = path.join(root, 'app');
process.env.MODELS_DIR = globalDir;
process.env.MODELS_DIR_DEFAULT = globalDir;

const locations = require('../services/localai/model.locations');
const catalog = require('../services/localai/models.catalog');
const { DATA_DIR } = require('../config/appPaths');

const SOUND = 'mmaudio-large-44k-v2';
const entry = (id) => catalog.getCatalogEntry(id, 'laptop');
const savedLocations = () => {
  try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'app-settings.json'), 'utf8')).modelLocations || {}; } catch { return {}; }
};

test.after(() => fs.rmSync(root, { recursive: true, force: true }));
test.afterEach(() => { for (const id of [SOUND, 'llava-1.6', 'sd15-fp16']) locations.applyLocation(id, null); });

test('sin ubicación propia se usa la carpeta de modelos', () => {
  assert.strictEqual(locations.getModelBaseDir(SOUND), globalDir);
  assert.ok(catalog.resolveSoundPieces(SOUND).model.startsWith(path.join(globalDir, 'audio-mmaudio')));
  assert.strictEqual(entry(SOUND).location.custom, false);
});

test('la ubicación propia manda sobre la carpeta elegida y se guarda por modelo', () => {
  locations.applyLocation(SOUND, customDir);
  assert.strictEqual(locations.getModelBaseDir(SOUND), customDir);
  assert.ok(catalog.resolveSoundPieces(SOUND).model.startsWith(path.join(customDir, 'audio-mmaudio')));
  assert.strictEqual(entry(SOUND).location.custom, true);
  assert.deepStrictEqual(savedLocations(), { [SOUND]: customDir });
  assert.strictEqual(locations.getModelBaseDir('wan21-t2v-1.3b'), globalDir);
});

test('restablecer, o elegir la carpeta general, quita la ubicación propia', () => {
  locations.applyLocation(SOUND, customDir);
  locations.applyLocation(SOUND, null);
  assert.deepStrictEqual(savedLocations(), {});
  locations.applyLocation(SOUND, customDir);
  locations.applyLocation(SOUND, globalDir);
  assert.deepStrictEqual(savedLocations(), {});
});

test('el complemento de visión hereda la ubicación del modelo principal', () => {
  locations.applyLocation('llava-1.6', customDir);
  assert.strictEqual(catalog.resolveCatalogPath('llava-1.6-mmproj'), path.join(customDir, 'mmproj-model-f16.gguf'));
  assert.ok(catalog.resolveCatalogPath('llava-1.6').startsWith(customDir));
});

test('Whisper y los programas no se pueden mover', () => {
  assert.strictEqual(locations.canRelocate('whisper-large-v3'), false);
  assert.strictEqual(locations.canRelocate('whisper-cli'), false);
  assert.throws(() => locations.applyLocation('whisper-large-v3', customDir), { code: 'FIXED' });
  assert.strictEqual(locations.checkReadyToDownload('whisper-large-v3'), null);
});

test('rutas inválidas se rechazan: relativa, inexistente, de red y dentro de la instalación', () => {
  assert.throws(() => locations.validateLocation('carpeta\\relativa'), { code: 'VALIDATION' });
  assert.throws(() => locations.validateLocation(path.join(root, 'no-existe')), { code: 'VALIDATION' });
  assert.throws(() => locations.validateLocation('\\\\servidor\\modelos'), /red/);
  assert.throws(() => locations.validateLocation('//servidor/modelos'), /red/);
  assert.throws(() => locations.validateLocation(path.resolve(__dirname, '..')), { code: 'VALIDATION' });
});

test('una ubicación que desaparece se marca como no disponible y no se descarga', () => {
  const gone = path.join(root, 'usb');
  fs.mkdirSync(gone);
  locations.applyLocation(SOUND, gone);
  fs.rmdirSync(gone);
  assert.strictEqual(locations.getLocationInfo(SOUND).available, false);
  assert.strictEqual(locations.checkReadyToDownload(SOUND).code, 'LOCATION_MISSING');
});

test('sin espacio libre no se descarga, y con espacio sí', () => {
  const real = fs.statfsSync;
  try {
    fs.statfsSync = () => ({ bavail: 1000, bsize: 4096 });
    const blocked = locations.checkReadyToDownload('sd15-fp16');
    assert.strictEqual(blocked.code, 'NO_SPACE');
    assert.ok(blocked.needBytes > blocked.freeBytes);
    fs.statfsSync = () => ({ bavail: 1e9, bsize: 4096 });
    assert.strictEqual(locations.checkReadyToDownload('sd15-fp16'), null);
  } finally {
    fs.statfsSync = real;
  }
});

test('la vista previa dice si el modelo ya está en esa carpeta', () => {
  assert.strictEqual(locations.previewLocation('sd15-fp16', customDir).exists, false);
  fs.writeFileSync(path.join(customDir, 'v1-5-pruned-emaonly-fp16.safetensors'), 'x');
  const preview = locations.previewLocation('sd15-fp16', customDir);
  assert.strictEqual(preview.exists, true);
  assert.strictEqual(preview.needBytes, 0);
  fs.rmSync(path.join(customDir, 'v1-5-pruned-emaonly-fp16.safetensors'));
});
