const test = require('node:test');
const assert = require('node:assert');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { buildFileName, suggestFileName, reserveOutputPath, languageDirectory } = require('../services/dubbing/output.naming');

test('conserva el nombre original y solo cambia la extensión', () => {
  assert.strictEqual(buildFileName('explicación (demo).mp4', 'mp4'), 'explicación (demo).mp4');
  assert.strictEqual(buildFileName('clase.mkv', 'wav'), 'clase.wav');
});

test('si existe, añade (2), (3) como Windows', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dub-'));
  try {
    assert.strictEqual(suggestFileName(dir, 'clase.mp4', 'mp4'), 'clase.mp4');
    await fsp.writeFile(path.join(dir, 'clase.mp4'), '');
    assert.strictEqual(suggestFileName(dir, 'clase.mp4', 'mp4'), 'clase (2).mp4');
    await fsp.writeFile(path.join(dir, 'clase (2).mp4'), '');
    assert.strictEqual(suggestFileName(dir, 'clase.mp4', 'mp4'), 'clase (3).mp4');
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('reserva sin pisar un archivo creado mientras tanto', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dub-'));
  try {
    const first = await reserveOutputPath(dir, 'clase.mp4', 'mp4');
    const second = await reserveOutputPath(dir, 'clase.mp4', 'mp4');
    assert.strictEqual(path.basename(first), 'clase.mp4');
    assert.strictEqual(path.basename(second), 'clase (2).mp4');
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('crea la carpeta si no existe y separa por idioma', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dub-'));
  try {
    const target = languageDirectory(dir, 'fr');
    assert.strictEqual(path.basename(target), 'fr');
    const file = await reserveOutputPath(target, 'clase.mp4', 'mp4');
    assert.ok((await fsp.stat(file)).isFile());
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});
