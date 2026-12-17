const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { engineDir, relocateEnginePath } = require('../config/appPaths');

const base = () => fs.mkdtempSync(path.join(os.tmpdir(), 'motores-'));

test('mueve la carpeta vieja de un motor a motores sin perder archivos', () => {
  const root = base();
  fs.mkdirSync(path.join(root, 'localai', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(root, 'localai', 'bin', 'local-ai.exe'), 'x');
  const dir = engineDir('localai', root);
  assert.strictEqual(dir, path.join(root, 'motores', 'localai'));
  assert.ok(fs.existsSync(path.join(dir, 'bin', 'local-ai.exe')));
  assert.ok(!fs.existsSync(path.join(root, 'localai')));
});

test('sin carpeta vieja usa motores, y no pisa una que ya exista', () => {
  const root = base();
  assert.strictEqual(engineDir('localai', root), path.join(root, 'motores', 'localai'));
  fs.mkdirSync(path.join(root, 'motores', 'localai'), { recursive: true });
  fs.mkdirSync(path.join(root, 'localai'));
  assert.strictEqual(engineDir('localai', root), path.join(root, 'motores', 'localai'));
  assert.ok(fs.existsSync(path.join(root, 'localai')));
});

test('una ruta guardada dentro de la carpeta vieja apunta a motores, y una de fuera no cambia', () => {
  const root = base();
  fs.mkdirSync(path.join(root, 'localai', 'bin'), { recursive: true });
  const saved = path.join(root, 'localai', 'bin', 'local-ai.exe');
  fs.writeFileSync(saved, 'x');
  const moved = relocateEnginePath(saved, 'localai', root);
  assert.strictEqual(moved, path.join(root, 'motores', 'localai', 'bin', 'local-ai.exe'));
  assert.ok(fs.existsSync(moved));
  const outside = path.join(root, 'otra', 'local-ai.exe');
  assert.strictEqual(relocateEnginePath(outside, 'localai', root), outside);
});
