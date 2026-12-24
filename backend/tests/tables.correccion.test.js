'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const XLSX = require('xlsx');
const tables = require('../services/tables/table.service');
const store = require('../services/tables/table.store');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tables-fix-'));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

let counter = 0;
async function load(name, content) {
  const filePath = path.join(root, `${++counter}-${name}`);
  fs.writeFileSync(filePath, content);
  const read = await tables.readFile({ path: filePath, originalname: name });
  assert.equal(read.error, undefined, read.error);
  const dir = fs.mkdtempSync(path.join(root, 'chat-'));
  store.save(dir, 'doc', read.tables);
  const documents = [{ id: 'doc', name, status: 'active' }];
  return (message) => tables.answerTurn({ message, dir, documents, attachedIds: ['doc'] });
}

const BASE = 'Fecha;Ciudad;Grupo;Monto;Saldo\n'
  + '10/01/2024;Lima;A;100;-50\n'
  + '10/02/2025;Cusco;B;200;-10\n'
  + '10/03/2026;Piura;B;300;20\n'
  + '10/03/2026;Lima;C;400;40\n';

function rows(result, message) {
  assert.ok(result?.analysis, `${message}: ${result ? result.text : 'flujo normal'}`);
  return result.analysis.rows;
}

function refused(result, message) {
  assert.ok(result, `${message}: pasó al flujo normal`);
  assert.equal(result.kind, 'ask', `${message}: ${result.text}`);
}

test('lo que debe calcular', async () => {
  const ask = await load('base.csv', BASE);
  for (const [message, expected] of [
    ['suma el monto del grupo B', [[500]]],
    ['suma el monto del grupo A', [[100]]],
    ['suma el monto de enero a marzo', [[1000]]],
    ['suma el monto entre enero y marzo', [[1000]]],
    ['suma el monto de 2024 a 2026', [[1000]]],
    ['suma el monto en Lima o Cusco', [[700]]],
    ['suma el monto en marzo', [[700]]],
    ['suma el monto con saldo mayor a -30', [[900]]],
    ['suma el monto con saldo menor a 0', [[300]]],
    ['suma el monto con monto mayor o igual a 200', [[900]]],
    ['suma el monto con saldo > 0 y monto menor a 350', [[300]]],
    ['suma el monto en Lima y del grupo C', [[400]]],
    ['cuál es el monto máximo', [[400]]],
    ['top 2 ciudades por monto', [['Lima', 500], ['Piura', 300]]],
    ['suma el monto en Lima, Cusco y Piura', [[1000]]],
    ['suma el monto de base.csv por grupo', [['A', 100], ['B', 500], ['C', 400]]],
  ]) assert.deepEqual(rows(ask(message), message), expected, message);
});

test('ante la duda no calcula', async () => {
  const ask = await load('base.csv', BASE);
  for (const message of [
    'suma el monto de Lima o del grupo B',
    'suma el monto con saldo mayor a 0 o monto menor a 200',
    'suma el monto con monto mayor a 1.234',
    'suma el monto de marzo a enero',
    'suma el monto de marzo 2026 y enero 2024',
    'suma el monto entre 2024 y 2026',
    'suma el monto del 10 de enero',
    'suma el monto del 1/3/2026',
    'suma el monto 2024-2026',
    'suma el monto > 5 %',
    'suma el monto excepto Lima',
    'suma el monto solo en Lima',
    'suma los primeros 2 montos',
    'top 2 ciudades por monto menos Lima',
    'suma el monto de más de 2 ciudades',
    'cuántas ciudades hay',
    'suma las ciudades',
    'fecha máxima',
    'cuál ciudad tiene el mayor monto',
    'suma monto por saldo',
    'suma y promedio del monto',
    'promedio mensual del monto',
    'suma el monto en Arequipa',
    'suma el monto 5',
    'suma el monto de 200 mil',
    'suma',
  ]) {
    const result = ask(message);
    if (message === 'suma') assert.equal(result, null, message);
    else refused(result, message);
  }
});

test('no intercepta mensajes normales ni lee la tabla', async () => {
  const ask = await load('base.csv', BASE);
  const original = store.load;
  let reads = 0;
  store.load = (...args) => { reads += 1; return original(...args); };
  try {
    for (const message of [
      'escribe un correo para Lima',
      'redacta un resumen del total',
      'explícame el monto por ciudad',
      'hola, qué tal',
      'háblame de Lima',
    ]) assert.equal(ask(message), null, message);
    assert.equal(reads, 0);
  } finally {
    store.load = original;
  }
  assert.equal(ask('cuántos días faltan para viajar a Lima'), null);
});

test('readErrorTurn usa palabras completas', () => {
  for (const message of ['escribe un sumario', 'cómo minimizar la ventana', 'un libro de topografía']) {
    assert.equal(tables.readErrorTurn(message, ['x']), null, message);
  }
  assert.equal(tables.readErrorTurn('suma el monto', ['x']).kind, 'ask');
});

test('añadir algo desconocido nunca produce una cifra', async () => {
  const ask = await load('base.csv', BASE);
  const words = 'suma el monto de enero a marzo en Lima'.split(' ');
  assert.ok(ask(words.join(' ')).analysis);
  for (const extra of ['zanahoria', '7', '-3', '>', 'sin', 'no', 'x']) {
    for (let i = 0; i <= words.length; i++) {
      const message = [...words.slice(0, i), extra, ...words.slice(i)].join(' ');
      assert.ok(!ask(message)?.analysis, message);
    }
  }
});

test('el nombre del archivo no borra un valor', async () => {
  const ask = await load('lima.csv', BASE);
  assert.deepEqual(rows(ask('suma el monto de Lima'), 'lima'), [[500]]);
});

test('decimales: claros se calculan, dudosos se rechazan', async () => {
  const medidas = await load('medidas.csv', 'Pieza;Monto\nA;0,100\nB;0,125\nC;0,500\nD;2,000\n');
  assert.deepEqual(rows(medidas('suma el monto con monto mayor a 0.125'), 'mayor'), [[2.5]]);
  assert.deepEqual(rows(medidas('suma el monto con monto mayor a -30'), 'negativo'), [[2.725]]);
  for (const [name, content] of [
    ['mezcla.csv', 'V;Monto\na;1,234.5\nb;1.234,5\n'],
    ['mezcla2.csv', 'V;Monto\na;12,5\nb;1,234.50\n'],
    ['miles.csv', 'V;Monto\na;1.234\nb;5.678\n'],
    ['grupos.csv', 'V;Monto\na;1.234.5\nb;2\n'],
    ['parentesis.csv', 'V;Monto\na;(-5)\nb;2\n'],
    ['porcentaje.csv', 'V;Monto\na;10%\nb;0,1\n'],
    ['ancha.csv', 'V,Monto\nLima,1,5\nCusco,2,5\n'],
    ['grantotal.csv', 'V;Monto\nA;1\nGran total;1\n'],
    ['totalventas.csv', 'V;Monto\nA;1\nTotal ventas;1\n'],
  ]) {
    const ask = await load(name, content);
    const result = ask('suma el monto');
    assert.ok(!result?.analysis, `${name}: ${result?.text}`);
  }
  const largos = await load('largos.csv', 'V;Monto\na;1234,567\nb;1.000.000\n');
  assert.deepEqual(rows(largos('suma el monto'), 'largos'), [[1001234.567]]);
});

test('xlsx: monedas distintas por formato no se suman y los errores se avisan', async () => {
  const sheet = XLSX.utils.aoa_to_sheet([['V', 'Monto', 'Otro'], ['a', 1, 1], ['b', 2, 2]]);
  sheet.B2.z = '"€"#,##0.00';
  sheet.B3.z = '"$"#,##0.00';
  sheet.C3 = { t: 'e', v: 0x07 };
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'H');
  const ask = await load('monedas.xlsx', XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
  assert.match(ask('suma el monto').text, /mezcla monedas/);
  assert.match(ask('suma el otro').text, /celdas con error/);
});

test('una tabla guardada con la versión anterior pide volver a adjuntar', () => {
  const dir = fs.mkdtempSync(path.join(root, 'v1-'));
  fs.writeFileSync(path.join(dir, 'doc.table.json'), JSON.stringify({ version: 1, tables: [{}] }));
  const documents = [{ id: 'doc', name: 'viejo.csv', status: 'active' }];
  assert.match(tables.answerTurn({ message: 'suma el monto', dir, documents }).text, /adjuntar/);
});

test('los números pequeños no se muestran como cero', () => {
  assert.equal(tables.formatCell(0.003), '0,003');
  assert.equal(tables.formatCell(2.725), '2,73');
});
