const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rutas-'));
process.env.APP_DATA_DIR = root;

const linked = require('../services/context/linked-folder.service');
const context = require('../services/context/context.service');
const provider = require('../services/context/providers/linked-folder.provider');

const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};

test('dos carpetas con el mismo nombre no se mezclan y quitar una no toca la otra', async () => {
  const data = path.join(root, 'proyecto');
  const one = path.join(root, 'uno', 'Manuales');
  const two = path.join(root, 'dos', 'Manuales');
  write(path.join(one, 'a', 'b.txt'), 'texto uno');
  write(path.join(two, 'a', 'b.txt'), 'texto dos');

  const first = { id: 'f1', path: one, label: linked.uniqueLabel(one, []) };
  const second = { id: 'f2', path: two, label: linked.uniqueLabel(two, [first.label]) };
  assert.equal(second.label, 'Manuales (dos)');
  await linked.generateLinkedFolderIndex(data, one, { folder: first });
  await linked.generateLinkedFolderIndex(data, two, { folder: second });

  const files = linked.loadLinkedFolderManifest(data).files;
  assert.deepEqual(Object.keys(files).sort(), ['Manuales (dos)/a/b.txt', 'Manuales/a/b.txt']);
  const contentDir = path.join(data, 'context', 'linked-folder-files');
  assert.equal(fs.readdirSync(contentDir).length, 2);

  linked.removeLinkedFolder(data, 'f1');
  const left = linked.loadLinkedFolderManifest(data);
  assert.deepEqual(Object.keys(left.files), ['Manuales (dos)/a/b.txt']);
  assert.deepEqual(Object.keys(left.folders), ['f2']);
  assert.equal(fs.readdirSync(contentDir).length, 1);
  assert.ok(fs.existsSync(path.join(one, 'a', 'b.txt')));
});

test('una ruta repetida o dentro de otra se detecta', () => {
  const folder = { path: path.join(root, 'uno') };
  assert.equal(linked.findOverlap([folder], path.join(root, 'uno')).same, true);
  assert.equal(linked.findOverlap([folder], path.join(root, 'uno', 'Manuales')).same, false);
  assert.equal(linked.findOverlap([folder], root).same, false);
  assert.equal(linked.findOverlap([folder], path.join(root, 'uno-bis')), null);
});

test('la carpeta única anterior se convierte sin volver a leerla', async () => {
  const folderPath = path.join(root, 'vieja');
  write(path.join(folderPath, 'nota.txt'), 'El extintor se revisa cada seis meses.');
  const data = context.getProjectDataPath('demo', 'ana');
  fs.mkdirSync(data, { recursive: true });
  await linked.generateLinkedFolderIndex(data, folderPath);
  const before = linked.loadLinkedFolderManifest(data);
  const raw = { ...before, version: undefined, folderRoot: folderPath };
  write(path.join(data, 'context', 'linkedFolder.json'), JSON.stringify(raw));
  context.saveIndex('demo', { version: 1, items: [{ id: 'f_001', source: 'linked-folder', relPath: 'nota.txt', enabled: false, alwaysInclude: true }] }, 'ana');
  write(path.join(data, 'projectSettings.json'), JSON.stringify({ linkedFolder: { path: folderPath, enabled: false, status: 'ok' } }));
  fs.rmSync(path.join(folderPath, 'nota.txt'));

  const settings = context.loadSettings('demo', 'ana');
  assert.equal(settings.linkedFolder, undefined);
  assert.equal(settings.linkedFolders.length, 1);
  assert.equal(settings.linkedFolders[0].label, 'vieja');
  const { items } = context.loadIndex('demo', 'ana');
  assert.equal(items[0].relPath, 'vieja/nota.txt');
  assert.equal(items[0].enabled, true);
  assert.equal(items[0].alwaysInclude, false);
  const blocks = await provider.provide({ items, projectDataPath: data });
  assert.match(blocks[0].content, /extintor/);
  assert.deepEqual(context.loadSettings('demo', 'ana').linkedFolders, settings.linkedFolders);
});
