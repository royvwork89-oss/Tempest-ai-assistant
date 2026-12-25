const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const folderMap = require('../services/context/folder.map');
const folderIndex = require('../services/context/folder.index');
const linked = require('../services/context/linked-folder.service');
const { selectFiles } = require('../services/context/file.selector');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fmap-'));
const block = (relPath, content) => ({ id: relPath, name: relPath.split('/').pop(), relPath, includeWhenMentioned: true, content, source: 'linked-folder', hash: relPath, description: folderMap.describe({ ext: path.extname(relPath), content }) });
const BLOCKS = [
  block('src/pagos/cobro.js', '// Calcula el total de una factura\nfunction total(items) { return items.length; }\n'),
  block('manual/bombas.md', '# Mantenimiento de bombas\nEl filtro se cambia cada 17 días.\n'),
  block('config/app.json', '{"port": 3005, "secretKey": "no-debe-salir"}'),
];

test('la descripción no incluye valores de configuración', () => {
  assert.equal(BLOCKS[0].description, 'Calcula el total de una factura');
  assert.equal(BLOCKS[1].description, 'Mantenimiento de bombas');
  assert.equal(BLOCKS[2].description, 'claves: port, secretKey');
  assert.equal(folderMap.describe({ ext: '.yaml', content: 'password: hunter2\n' }), 'claves: password');
});

test('preguntar qué hay devuelve el mapa sin contenido', () => {
  for (const question of ['¿Qué archivos hay en la carpeta?', 'qué documentos tienes', 'cuántos archivos tiene el proyecto']) {
    const r = selectFiles({ blocks: BLOCKS, question, maxChars: 8000 });
    assert.equal(r.report.mode, 'map', question);
    assert.match(r.note, /src\/pagos\//);
    assert.match(r.note, /bombas\.md: Mantenimiento/);
    assert.equal(r.blocks.length, 0);
  }
  const one = selectFiles({ blocks: BLOCKS, question: 'qué hay en la carpeta manual', maxChars: 8000 });
  assert.match(one.note, /bombas/);
  assert.doesNotMatch(one.note, /cobro/);
  assert.notEqual(selectFiles({ blocks: BLOCKS, question: 'qué archivos hablan de la factura', maxChars: 8000 }).report.mode, 'map');
});

test('el mapa grande se recorta al presupuesto', () => {
  const many = [...Array(200)].map((_, i) => ({ relPath: `dir${i % 20}/archivo-numero-${i}.txt`, description: 'x'.repeat(90) }));
  assert.ok(folderMap.render(many, 2000).length <= 2000);
  assert.match(folderMap.render(many, 300), /muestro \d+ de 20 carpetas/);
});

test('sin palabras en el texto, ubica por la ruta', () => {
  const r = selectFiles({ blocks: BLOCKS, question: '¿y los pagos?', maxChars: 8000 });
  assert.equal(r.report.mode, 'located');
  assert.deepEqual(r.report.used.map((u) => u.name), ['cobro.js']);
});

test('el escaneo lee subcarpetas, guarda la descripción y avisa la profundidad', async () => {
  const root = tmp(); const data = tmp();
  const deep = path.join(root, 'a', 'b', 'c');
  fs.mkdirSync(deep, { recursive: true });
  fs.writeFileSync(path.join(deep, 'nota.md'), '# Nota profunda\ntexto\n');
  const first = await linked.generateLinkedFolderIndex(data, root);
  assert.equal(linked.loadLinkedFolderManifest(data).files['a/b/c/nota.md'].description, 'Nota profunda');
  assert.equal(first.truncated, false);
  assert.equal((await linked.generateLinkedFolderIndex(data, root, { maxDepth: 1 })).truncated, true);
});

test('el índice por significado ordena, guarda y respeta la función apagada', async () => {
  const data = tmp();
  const seen = [];
  const embedder = {
    isAvailable: () => true,
    rankTexts: async ({ items, cache }) => { seen.push(cache); return { order: ['manual/bombas.md', 'config/app.json', 'src/pagos/cobro.js'], top: 0.6, indexed: true, cache: { model: 'm', files: {} } }; },
  };
  const config = { enabled: true, model: { modelId: 'bge-m3' }, params: { threshold: { value: 0.45 } } };
  const args = { projectDataPath: data, blocks: BLOCKS, question: '¿cada cuándo se limpia el colador?', embedder };
  assert.equal((await folderIndex.preselect({ ...args, config }))[0], 'manual/bombas.md');
  await folderIndex.preselect({ ...args, config });
  assert.equal(seen[1].model, 'm');
  assert.deepEqual(await folderIndex.preselect({ ...args, config: { enabled: false } }), []);
});
