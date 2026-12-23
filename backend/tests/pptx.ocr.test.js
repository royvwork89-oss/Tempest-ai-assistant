const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const JSZip = require('jszip');

const ocr = require('../services/attachment/ocr/ocr.service');
let seen = { text: '', confidence: 0 };
ocr.recognizeImage = async () => seen;
const { extractText } = require('../services/attachment.service');

async function extract(slideText) {
  const zip = new JSZip();
  zip.file('ppt/slides/slide1.xml', `<p:sld>${slideText ? `<a:p><a:r><a:t>${slideText}</a:t></a:r></a:p>` : ''}</p:sld>`);
  zip.file('ppt/media/image1.png', 'x');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pptxocr-')), 'a.pptx');
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }));
  return extractText({ path: file, originalname: 'a.pptx', size: 1 }, 9999);
}

test('una presentación solo con imágenes legibles se lee por OCR', async () => {
  seen = { text: 'Ventas de enero 4821', confidence: 95 };
  const out = await extract('');
  assert.equal(out.type, 'pptx');
  assert.equal(out.error, undefined);
  assert.match(out.content, /4821/);
});

test('el texto de las diapositivas y el de las imágenes van juntos', async () => {
  seen = { text: 'dato de la imagen', confidence: 95 };
  const out = await extract('dato escrito');
  assert.match(out.content, /dato escrito[\s\S]*dato de la imagen/);
});

test('si la imagen no se lee y no hay texto, se marca error', async () => {
  seen = { text: '', confidence: 3 };
  const out = await extract('');
  assert.ok(out.error);
});
