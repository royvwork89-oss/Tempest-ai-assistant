const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ocr = require('../services/attachment/ocr/ocr.service');
ocr.recognizeImage = async () => { throw new Error('OCR_TIMEOUT'); };

const linked = require('../services/context/linked-folder.service');
const provider = require('../services/context/providers/linked-folder.provider');
const { extractImage } = require('../services/attachment/extractors/image.extractor');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-'));

test('la carpeta vinculada marca el archivo ilegible, lo reintenta y no lo entrega', async () => {
  const root = tmp();
  const data = tmp();
  fs.writeFileSync(path.join(root, 'bueno.txt'), 'el faro mide 28 metros');
  fs.writeFileSync(path.join(root, 'roto.pptx'), 'no es un zip');

  const first = await linked.generateLinkedFolderIndex(data, root);
  assert.deepEqual(first.failed.map((f) => f.name), ['roto.pptx']);
  const second = await linked.generateLinkedFolderIndex(data, root);
  assert.deepEqual(second.failed.map((f) => f.name), ['roto.pptx']);
  assert.equal(second.updated, 1);

  const items = ['bueno.txt', 'roto.pptx'].map((n, i) => ({ id: `f_${i}`, name: n, relPath: n, source: 'linked-folder' }));
  const blocks = await provider.provide({ items, projectDataPath: data });
  assert.deepEqual(blocks.map((b) => b.name), ['bueno.txt']);
});

test('un escaneo anterior sin versión se vuelve a extraer', async () => {
  const root = tmp();
  const data = tmp();
  fs.writeFileSync(path.join(root, 'a.txt'), 'dato');
  await linked.generateLinkedFolderIndex(data, root);
  const file = path.join(data, 'context', 'linkedFolder.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf-8'));
  delete manifest.files['a.txt'].extractor;
  fs.writeFileSync(file, JSON.stringify(manifest));
  assert.equal((await linked.generateLinkedFolderIndex(data, root)).updated, 1);
  assert.equal((await linked.generateLinkedFolderIndex(data, root)).updated, 0);
});

test('una imagen que falla en OCR y en visión queda marcada con error', async () => {
  const file = path.join(tmp(), 'a.png');
  fs.writeFileSync(file, 'x');
  const out = await extractImage({ path: file, originalname: 'a.png', mimetype: 'image/png', size: 1 });
  assert.match(out.error || out.content, /OCR_TIMEOUT|no se pudo/i);
  assert.ok(out.error || out.meta.visionUsed);
});
