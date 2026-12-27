const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ocr = require('../services/attachment/ocr/ocr.service');
ocr.recognizeImage = async () => ({ text: '', confidence: 0, wordCount: 0, words: [], cached: false });
const classifier = require('../services/attachment/image.classifier');
classifier.computeBackgroundVariance = async () => 5000;
classifier.classifyImage = () => 'visual';
const vision = require('../services/attachment/vision.service');
let looks = 0;
vision.isVisionAvailable = async () => true;
vision.getVisionModel = () => 'modelo-de-prueba';
vision.describeImage = async () => { looks++; return { description: 'una casa roja', model: 'modelo-de-prueba' }; };
const residency = require('../services/engine/gpu.residency');
residency.runVisionTask = async (task) => ({ ran: true, result: await task() });

const linked = require('../services/context/linked-folder.service');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'img-'));

test('cada modo de imágenes de una carpeta lee lo que promete y relee al cambiar', async () => {
  const root = tmp();
  const data = tmp();
  fs.writeFileSync(path.join(root, 'nota.txt'), 'el faro mide 28 metros');
  fs.writeFileSync(path.join(root, 'foto.png'), 'x');
  const scan = (images) => linked.generateLinkedFolderIndex(data, root, { folder: { id: 'a', label: 'docs', images } });

  const text = await scan('text');
  assert.deepEqual([text.total, text.undescribedImages, text.failed.length, looks], [2, 1, 0, 0]);
  assert.equal((await scan('text')).updated, 0);

  const full = await scan('full');
  assert.deepEqual([full.updated, full.undescribedImages, looks], [1, 0, 1]);

  const skip = await scan('skip');
  assert.deepEqual([skip.total, skip.skippedImages, skip.removed, looks], [1, 1, 1, 1]);
});
