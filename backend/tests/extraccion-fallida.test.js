const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const JSZip = require('jszip');
const XLSX = require('xlsx');
const attachment = require('../services/attachment.service');
const chatDocs = require('../services/chatdocs/chat-docs.service');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ext-'));
const write = (name, data) => {
  const file = path.join(tmp(), name);
  fs.writeFileSync(file, data);
  return { path: file, originalname: name, size: fs.statSync(file).size };
};
const turn = (content, extra = {}) => chatDocs.prepareTurn({
  dirInfo: { projectDir: tmp(), chatId: 'c1' },
  message: 'analiza este documento',
  docFiles: [{ originalname: 'x' }],
  extractFull: async () => ({ name: 'x', type: 'text', content, ...extra }),
  provisionalBudgetChars: 40000,
  fragmentTokens: 1500,
});

test('un resultado con error avisa y no se guarda como documento', async () => {
  const out = await turn('[PDF escaneado: x]\n[Error al procesar OCR]', { error: 'no se pudo leer' });
  assert.equal(out.shortCircuit.reason, 'extraction_error');
  assert.match(out.shortCircuit.text, /no se pudo leer/);
});

test('un .txt que empieza por [Error se acepta como documento', async () => {
  const out = await turn('[Error] 12:00 fallo del servicio, línea de registro');
  assert.equal(out.shortCircuit, null);
  assert.equal(out.attachedNow.length, 1);
});

test('PPTX sin diapositivas o sin texto marca error', async () => {
  for (const files of [{}, { 'ppt/slides/slide1.xml': '<p:sld></p:sld>' }]) {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types/>');
    for (const [name, xml] of Object.entries(files)) zip.file(name, xml);
    const out = await attachment.extractText(write('a.pptx', await zip.generateAsync({ type: 'nodebuffer' })), 5000);
    assert.ok(out.error, JSON.stringify(out));
  }
});

test('PPTX con texto no marca error', async () => {
  const zip = new JSZip();
  zip.file('ppt/slides/slide1.xml', '<p:sld><a:p><a:r><a:t>Faro de Punta Norte</a:t></a:r></a:p></p:sld>');
  const out = await attachment.extractText(write('b.pptx', await zip.generateAsync({ type: 'nodebuffer' })), 5000);
  assert.equal(out.error, undefined);
  assert.match(out.content, /Faro/);
});

test('Excel sin datos marca error y con datos no', async () => {
  const book = (rows) => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Hoja1');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  };
  assert.ok((await attachment.extractText(write('v.xlsx', book([])), 5000)).error);
  assert.equal((await attachment.extractText(write('d.xlsx', book([['faro', 1912]])), 5000)).error, undefined);
});

test('el adjunto fallido no llega al modelo como contenido', async () => {
  const good = write('bueno.txt', 'el faro tiene 28 metros');
  const bad = { ...write('malo.pptx', 'esto no es un zip'), mimetype: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
  const { context, meta } = await attachment.buildAttachmentContext([good, bad], { maxChars: 5000 });
  assert.match(context, /28 metros/);
  assert.match(context, /No se pudo leer este archivo/);
  assert.ok(meta.find((m) => m.name === 'malo.pptx').error);
});
