'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const XLSX = require('xlsx');
const tables = require('../services/tables/table.service');
const store = require('../services/tables/table.store');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tables-'));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

function file(name, content) {
  const filePath = path.join(root, name);
  fs.writeFileSync(filePath, content);
  return { path: filePath, originalname: name };
}

function book(sheets) {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

let counter = 0;
async function load(name, content) {
  const read = await tables.readFile(file(name, content));
  assert.equal(read.error, undefined, read.error);
  const dir = fs.mkdtempSync(path.join(root, 'chat-'));
  const id = `doc-${++counter}`;
  store.save(dir, id, read.tables);
  const documents = [{ id, name, status: 'active' }];
  return { dir, documents, tables: read.tables, ask: (message) => tables.answerTurn({ message, dir, documents, attachedIds: [id] }) };
}

const SALES = 'Fecha;Ciudad;Producto;Monto;Unidades\n'
  + '05/03/2026;Lima;Café;1.234,50;3\n'
  + '17/03/2026;Cusco;Té;1,5;1\n'
  + '02/04/2026;Lima;Té;100,25;2\n'
  + '09/04/2026;Piura;Café;64;4\n'
  + 'Total;;;1.400,25;10\n';

test('CSV en español: decimales, fechas y fila de total', async () => {
  const { tables: [table] } = await load('ventas.csv', SALES);
  assert.equal(table.excludedTotals, 1);
  assert.deepEqual(table.columns.map((c) => c.type), ['date', 'text', 'text', 'number', 'number']);
  assert.deepEqual(table.rows.map((r) => r[3]), [1234.5, 1.5, 100.25, 64]);
  assert.equal(table.rows[0][0], '2026-03-05');
});

test('CSV en Windows-1252', async () => {
  const { tables: [table] } = await load('latin.csv', Buffer.from('Año;Niño\n2026;José\n', 'latin1'));
  assert.equal(table.columns[0].name, 'Año');
  assert.equal(table.rows[0][1], 'José');
});

test('suma, agrupa, filtra y cuenta', async () => {
  const { ask } = await load('ventas.csv', SALES);
  assert.deepEqual(ask('suma el monto').analysis.rows, [[1400.25]]);
  assert.deepEqual(ask('suma de monto por ciudad').analysis.rows, [['Cusco', 1.5], ['Lima', 1334.75], ['Piura', 64]]);
  assert.deepEqual(ask('¿cuál es el total del monto en Lima?').analysis.rows, [[1334.75]]);
  assert.deepEqual(ask('promedio de unidades').analysis.rows, [[2.5]]);
  assert.deepEqual(ask('total de monto por mes').analysis.rows, [['2026-03', 1236], ['2026-04', 164.25]]);
  assert.deepEqual(ask('suma del monto en abril').analysis.rows, [[164.25]]);
  assert.deepEqual(ask('cuántas filas hay con monto mayor a 50').analysis.rows, [[3]]);
  assert.deepEqual(ask('top 2 ciudades por monto').analysis.rows, [['Lima', 1334.75], ['Piura', 64]]);
  assert.deepEqual(ask('¿cuántas ciudades distintas hay?').analysis.rows, [[3]]);
});

test('lo que no entiende no se calcula', async () => {
  const { ask } = await load('ventas.csv', SALES);
  const unknown = ask('suma el monto en Arequipa');
  assert.equal(unknown.kind, 'ask');
  assert.match(unknown.text, /arequipa/);
  assert.equal(ask('suma el total por ciudad').kind, 'ask');
  assert.equal(ask('suma el monto sin contar Lima').kind, 'ask');
  assert.equal(ask('explícame este archivo'), null);
  assert.equal(ask('cuántas páginas tiene el informe'), null);
  assert.equal(ask('hola'), null);
});

test('monedas mezcladas no se suman', async () => {
  const { ask } = await load('monedas.csv', 'Cliente;Importe\nA;$ 10\nB;€ 20\n');
  assert.match(ask('suma el importe').text, /mezcla monedas/);
});

test('xlsx: fechas sin corrimiento, varias hojas y seguimiento', async () => {
  const data = await load('libro.xlsx', book({
    Ventas: [['Informe 2026'], [], ['Fecha', 'Vendedor', 'Monto'], [46082, 'Ana', 10.1], [46083, 'Luis', 20.2]],
    Gastos: [['Concepto', 'Monto'], ['Luz', 5]],
  }));
  assert.equal(data.tables[0].columns[2].name, 'Monto');
  assert.equal(ask(data, 'suma el monto').reason, 'sheet');
  assert.deepEqual(ask(data, 'suma el monto de la hoja ventas').analysis.rows, [[30.3]]);
});

function ask(data, message) {
  return data.ask(message);
}

test('las fechas de Excel no se corren de día', async () => {
  const wb = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([['Fecha', 'Monto'], [46082, 1]]);
  sheet.A2.z = 'dd/mm/yyyy';
  XLSX.utils.book_append_sheet(wb, sheet, 'H');
  const { tables: [table] } = await load('fechas.xlsx', XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  assert.equal(table.rows[0][0], '2026-03-01');
});

test('nombrar el archivo no estorba ni borra la columna', async () => {
  const data = await load('ventas.csv', SALES);
  assert.deepEqual(data.ask('suma el monto de ventas.csv').analysis.rows, [[1400.25]]);
  assert.deepEqual(data.ask('suma el monto de ventas').analysis.rows, [[1400.25]]);
  const column = await load('monto.csv', SALES);
  assert.deepEqual(column.ask('suma el monto').analysis.rows, [[1400.25]]);
});

test('documento quitado no se usa', async () => {
  const data = await load('ventas.csv', SALES);
  data.documents[0].status = 'removed';
  assert.equal(data.ask('suma el monto'), null);
});

test('límites: columnas de más y archivo dañado', async () => {
  const wide = await tables.readFile(file('ancho.csv', `${Array.from({ length: 101 }, (_, i) => `c${i}`).join(';')}\n`));
  assert.equal(wide.code, 'TABLE_LIMIT');
  const broken = await tables.readFile(file('roto.xlsx', Buffer.from('PK\x03\x04basura')));
  assert.ok(broken.error || broken.tables.length === 0);
});

test('la tabla se asocia al documento que guarda el chat', async () => {
  const chatDocs = require('../services/chatdocs/chat-docs.service');
  const chatDocsStore = require('../services/chatdocs/chat-docs.store');
  const { extractText } = require('../services/attachment.service');
  for (const source of [file('asociar.csv', SALES), file('asociar.xlsx', book({ H: [['Ciudad', 'Monto'], ['Lima', 2]] }))]) {
    const dirInfo = { projectDir: fs.mkdtempSync(path.join(root, 'proj-')), chatId: 'chat1' };
    let hash = null;
    await chatDocs.prepareTurn({
      dirInfo,
      message: 'suma el monto',
      docFiles: [source],
      extractFull: async (f) => {
        const item = await extractText(f, chatDocsStore.MAX_STORAGE_CHARS);
        hash = chatDocsStore.hashContent(item.content);
        return item;
      },
      provisionalBudgetChars: 100000,
    });
    assert.ok(chatDocsStore.listDocuments(dirInfo).some((d) => d.contentHash === hash), source.originalname);
  }
});

test('un archivo que no se pudo preparar avisa solo si piden un cálculo', () => {
  assert.equal(tables.readErrorTurn('suma el monto', ['x']).kind, 'ask');
  assert.equal(tables.readErrorTurn('resume el archivo', ['x']), null);
});
