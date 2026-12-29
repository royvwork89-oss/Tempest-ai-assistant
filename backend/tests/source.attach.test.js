'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const XLSX = require('xlsx');
const linked = require('../services/context/linked-folder.service');
const { buildSources, withoutQuote } = require('../services/context/source.attach');

async function folder(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-sources-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const docs = path.join(root, 'docs');
  const data = path.join(root, 'data');
  fs.mkdirSync(docs);
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([['Actividad', 'Cupo'], ['Ajedrez', 8], [], ['Pintura', 12]], { origin: 'A3' });
  XLSX.utils.book_append_sheet(book, sheet, 'Cupos');
  XLSX.writeFile(book, path.join(docs, 'cupos.xlsx'));
  await linked.generateLinkedFolderIndex(data, docs);
  const [entry] = Object.values(linked.loadLinkedFolderManifest(data).files);
  const contentDir = path.join(data, 'context', 'linked-folder-files');
  return { docs, data, entry, rows: path.join(contentDir, `${entry.contentId}.rows.json`), text: path.join(contentDir, `${entry.contentId}.txt`) };
}

test('da la fila real del Excel y ninguna ruta absoluta', async (t) => {
  const { data, entry, text } = await folder(t);
  const found = buildSources({
    answer: 'El cupo de Pintura es 12.',
    question: '¿Cuál es el cupo de Pintura?',
    files: [{ relPath: entry.relativePath, content: fs.readFileSync(text, 'utf8') }],
    mode: 'query',
    projectDataPath: data,
  });
  assert.strictEqual(found.length, 1);
  assert.strictEqual(found[0].row, 6);
  assert.strictEqual(found[0].file, 'cupos.xlsx');
  assert.strictEqual(found[0].relPath, entry.relativePath);
  assert.ok(!JSON.stringify(found).includes(os.tmpdir()));
});

test('en modo mapa o resumen no busca', async (t) => {
  const { data, entry, text } = await folder(t);
  const files = [{ relPath: entry.relativePath, content: fs.readFileSync(text, 'utf8') }];
  for (const mode of ['map', 'global', 'none', undefined]) {
    assert.deepStrictEqual(buildSources({ answer: 'El cupo de Pintura es 12.', question: '¿Cuál es el cupo de Pintura?', files, mode, projectDataPath: data }), []);
  }
});

test('un Excel sin mapa de filas se relee sin cambiar el texto', async (t) => {
  const { docs, data, rows, text } = await folder(t);
  const before = fs.readFileSync(text, 'utf8');
  fs.rmSync(rows);
  const result = await linked.generateLinkedFolderIndex(data, docs);
  assert.strictEqual(result.updated, 0);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(rows, 'utf8')), { Cupos: [4, 6] });
  assert.strictEqual(fs.readFileSync(text, 'utf8'), before);
});

test('da la página aunque el trozo enviado acabe antes de la marca', async (t) => {
  const { data, entry, text } = await folder(t);
  const manifest = path.join(data, 'context', 'linkedFolder.json');
  const pdf = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  pdf.files['docs/guia.pdf'] = { ...entry, relativePath: 'docs/guia.pdf' };
  fs.writeFileSync(manifest, JSON.stringify(pdf));
  fs.writeFileSync(text, 'Portada.\n----------------Page (0) Break----------------\nLa sala azul abre a las\n09:15 para visitantes.\n----------------Page (1) Break----------------\n');
  const [source] = buildSources({
    answer: 'La sala azul abre a las 09:15.',
    question: '¿A qué hora abre la sala azul?',
    files: [{ relPath: 'docs/guia.pdf', content: 'La sala azul abre a las\n09:15 para visitantes.' }],
    mode: 'query',
    projectDataPath: data,
  });
  assert.strictEqual(source.page, 2);
});

test('quita la cita y conserva el aviso', () => {
  assert.strictEqual(withoutQuote('Son 12.\n\nCita: "el cupo es 12"'), 'Son 12.');
  assert.strictEqual(withoutQuote('Son 12.\nCita: "el cupo es 12"\n\nAviso: revisa.'), 'Son 12.\n\nAviso: revisa.');
});
