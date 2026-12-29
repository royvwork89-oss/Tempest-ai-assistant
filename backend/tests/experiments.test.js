const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const PDFDocument = require('pdfkit');
const XLSX = require('xlsx');
const { isOn } = require('../utils/experiments');
const { extractText } = require('../services/attachment.service');
const { readPdfText } = require('../services/attachment/extractors/pdf.text');
const { sheetRows } = require('../services/attachment/extractors/xlsx.rows');
const { reviewReply } = require('../utils/answer.check');
const { dropQuietVerbs } = require('../utils/quiet.verbs');
const { missingAmount } = require('../utils/type.check');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-exp-'));
const flags = path.join(dir, 'flags.json');
test.after(() => {
  delete process.env.TEMPEST_EXPERIMENTS;
  fs.rmSync(dir, { recursive: true, force: true });
});

function withFlags(value, run) {
  fs.writeFileSync(flags, JSON.stringify(value));
  process.env.TEMPEST_EXPERIMENTS = flags;
  const done = () => delete process.env.TEMPEST_EXPERIMENTS;
  const out = run();
  if (out?.then) return out.finally(done);
  done();
  return out;
}

function pdf(name, draw) {
  const file = path.join(dir, name);
  return new Promise((resolve) => {
    const doc = new PDFDocument();
    const stream = fs.createWriteStream(file);
    stream.on('finish', () => resolve(file));
    doc.pipe(stream);
    draw(doc);
    doc.end();
  });
}

test('tres interruptores nacen encendidos y el archivo puede apagarlos', () => {
  delete process.env.TEMPEST_EXPERIMENTS;
  for (const name of ['pdfColumns', 'excelRows', 'rowCheck']) assert.equal(isOn(name), true);
  for (const name of ['typeCheck', 'quietVerbs']) assert.equal(isOn(name), false);
  withFlags({ rowCheck: false, typeCheck: true }, () => {
    assert.equal(isOn('rowCheck'), false);
    assert.equal(isOn('typeCheck'), true);
    assert.equal(isOn('excelRows'), true);
    fs.writeFileSync(flags, '{roto');
    assert.equal(isOn('rowCheck'), true);
    assert.equal(isOn('typeCheck'), false);
  });
});

test('lee un PDF de una columna y separa los párrafos', async () => {
  const file = await pdf('una.pdf', (doc) => {
    doc.text('Primera frase del reglamento inventado.', 72, 72);
    doc.text('Segunda frase del reglamento inventado.');
    doc.text('Otro apartado aparte.', 72, 200);
  });
  const text = await readPdfText(file);
  assert.match(text, /inventado\.\nSegunda/);
  assert.match(text, /inventado\.\n\nOtro apartado/);
  assert.match(text, /Page \(0\) Break/);
});

test('lee dos columnas sin mezclarlas', async () => {
  const file = await pdf('dos.pdf', (doc) => {
    ['La entrada de apertura', 'es por la puerta norte', 'antes del primer turno.'].forEach((l, i) => doc.text(l, 60, 100 + i * 16, { lineBreak: false }));
    ['El cierre de la tarde', 'se hace por la puerta sur', 'con dos personas.'].forEach((l, i) => doc.text(l, 330, 100 + i * 16, { lineBreak: false }));
  });
  const text = await withFlags({ pdfColumns: true }, () => extractText({ originalname: 'dos.pdf', path: file }, 20000));
  assert.match(text.content, /apertura\nes por la puerta norte\nantes del primer turno\.\n+El cierre/);
});

test('lee una tabla dibujada por filas', async () => {
  const file = await pdf('tabla.pdf', (doc) => {
    [['Grupo', 'Cupo'], ['Iniciación', '14'], ['Mixto', '18']].forEach((row, i) => row.forEach((cell, c) => doc.text(cell, 72 + c * 200, 100 + i * 20, { lineBreak: false })));
  });
  assert.match(await readPdfText(file), /Grupo Cupo\nIniciación 14\nMixto 18/);
});

test('un PDF que pdfjs no puede leer sale vacío', async () => {
  const file = path.join(dir, 'malo.pdf');
  fs.writeFileSync(file, 'esto no es un pdf');
  assert.equal(await readPdfText(file), '');
});

test('convierte cada fila de Excel en una línea con sus encabezados', async () => {
  const sheet = XLSX.utils.aoa_to_sheet([['Grupo', 'Periodo', 'Cupo'], ['Mixto', 'Otoño 1', 18], ['Base', '', 9]]);
  assert.equal(sheetRows(XLSX, sheet, 'Turnos'), '[Hoja Turnos] Grupo: Mixto; Periodo: Otoño 1; Cupo: 18\n[Hoja Turnos] Grupo: Base; Cupo: 9');
  assert.equal(sheetRows(XLSX, XLSX.utils.aoa_to_sheet([[1, 2], [3, 4]]), 'N'), '');
  assert.equal(sheetRows(XLSX, XLSX.utils.aoa_to_sheet([['A', 'A'], [3, 4]]), 'N'), '');
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Turnos');
  const file = path.join(dir, 'libro.xlsx');
  XLSX.writeFile(book, file);
  const read = (options) => extractText({ originalname: 'libro.xlsx', path: file }, 20000, '', 'es', options);
  assert.match((await read({ excelRows: true })).content, /^\[Hoja Turnos\] Grupo: Mixto/);
  assert.match((await read()).content, /^\[Hoja: Turnos\]\nGrupo,Periodo,Cupo/);
  await withFlags({ excelRows: false }, async () => {
    assert.match((await read({ excelRows: true })).content, /^\[Hoja: Turnos\]/);
  });
});

const TABLE = '[Hoja: Turnos]\nGrupo,Periodo,Día,Cupo\nMixto,Otoño 1,Lunes,18\nMixto,Otoño 2,Lunes,21\nBase,Otoño 1,Martes,9\n';

test('avisa si la fila del valor contestado es de otro', () => {
  const review = (answer, question, extra = {}) => withFlags({ rowCheck: true }, () => reviewReply({ answer, question, sources: TABLE, ...extra }).notice);
  assert.match(review('Son 21.', '¿Cuál es el cupo de Mixto en Otoño 1?'), /esa fila es de «Otoño 2», no de «Otoño 1»/);
  assert.equal(review('Son 18.', '¿Cuál es el cupo de Mixto en Otoño 1?'), '');
  assert.match(review('Son 9.', '¿Cuál es el cupo de Mixto en Otoño 1?'), /«Base», no de «Mixto»/);
  assert.match(review('Son 21.\nCita: Mixto,Otoño 2,Lunes,21', '¿Cuál es el cupo de Mixto en Otoño 1?', { quoted: true }), /«Otoño 2»/);
  const lines = '[Hoja T] Grupo: Mixto; Periodo: Otoño 2; Cupo: 21\n[Hoja T] Grupo: Base; Periodo: Otoño 1; Cupo: 9';
  assert.match(withFlags({ rowCheck: true }, () => reviewReply({ answer: 'Son 21.', question: '¿Cupo en Otoño 1?', sources: lines }).notice), /«Otoño 2»/);
  const off = withFlags({ rowCheck: false }, () => reviewReply({ answer: 'Son 21.', question: '¿Cuál es el cupo de Mixto en Otoño 1?', sources: TABLE }).notice);
  assert.equal(off, '');
});

test('avisa si se pide una cantidad y no hay ningún número', () => {
  assert.equal(missingAmount('Lo decide la coordinación.', '¿Cuántos petos hay?'), true);
  assert.equal(missingAmount('A media tarde.', '¿A qué hora abre?'), false);
  assert.equal(missingAmount('Veinticinco.', '¿De cuánto es el fondo?'), false);
  assert.equal(missingAmount('Se revisa semanalmente.', '¿Cada cuánto se revisa?'), false);
  assert.equal(missingAmount('La coordinación.', '¿Quién abre?'), false);
  const notice = (answer) => withFlags({ typeCheck: true }, () => reviewReply({ answer, question: '¿Cuántos petos hay?', sources: 'Hay petos.' }).notice);
  assert.match(notice('Los que diga la coordinación.'), /ningún número/);
  assert.equal(notice('No lo encontré.'), '');
});

test('no cuenta como ausentes los verbos de relleno', () => {
  const sources = 'La apertura se revisa a diario. El grupo entrena.';
  assert.deepEqual(dropQuietVerbs(['toca', 'empieza', 'revisan', 'firmó', 'cuesta', 'depósito', 'gimnasio'], sources), ['firmó', 'cuesta', 'depósito', 'gimnasio']);
});
