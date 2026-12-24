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

async function book(data, adjust = () => {}) {
  const sheet = XLSX.utils.aoa_to_sheet(data);
  adjust(sheet);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Datos');
  return load('libro.xlsx', XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
}

test('totales: se excluyen los seguros y los dudosos no se calculan', async () => {
  const head = 'Zona;Vendedor;Monto\nLima;Ana;10\nLima;Eva;20\n';
  for (const extra of ['Subtotal Lima;;30', 'Lima Total;;30', 'Totales Ica;;30', 'Total Lima;;30']) {
    const ask = await load('t.csv', `${head}${extra}\n`);
    assert.deepEqual(rows(ask('suma el monto'), extra), [[30]]);
  }
  const bloques = await load('t.csv', `${head}Subtotal Lima;;30\nIca;Ana;5\nIca;Eva;7\nIca Total;;12\n`);
  assert.deepEqual(rows(bloques('suma el monto'), 'bloques'), [[42]]);
  for (const extra of ['Lima Total;;99', ';;30', 'Lima;Subtotal;30', 'Lima;Total;30', 'Total Energies;Ana;5']) {
    const ask = await load('t.csv', `${head}${extra}\n`);
    refused(ask('suma el monto'), extra);
  }
  const marca = await load('t.csv', `${head}Colgate Total;Ana;5\n`);
  assert.deepEqual(rows(marca('suma el monto'), 'marca'), [[35]]);
});

test('celdas combinadas: el texto se rellena y las cifras no se duplican', async () => {
  const data = [['Zona', 'Vendedor', 'Monto'], ['Lima', 'Ana', 10], ['', 'Eva', 20], ['Ica', 'Ana', 5]];
  const merge = (s, e) => (sheet) => { sheet['!merges'] = [{ s, e }]; };
  const zona = await book(data, merge({ r: 1, c: 0 }, { r: 2, c: 0 }));
  assert.deepEqual(rows(zona('suma el monto en Lima'), 'Lima'), [[30]]);
  assert.deepEqual(rows(zona('suma el monto por zona'), 'zona'), [['Ica', 5], ['Lima', 30]]);
  const cifras = await book(data, merge({ r: 1, c: 2 }, { r: 2, c: 2 }));
  refused(cifras('suma el monto'), 'cifras combinadas');
  const encabezado = await book([['Zona', 'Ventas', ''], ['', 'Ene', 'Feb'], ['Lima', 1, 2]], merge({ r: 0, c: 0 }, { r: 1, c: 0 }));
  refused(encabezado('suma la columna ventas'), 'encabezado');
});

test('porcentajes de Excel en puntos', async () => {
  const ask = await book([['V', 'Comision', 'Monto'], ['a', 0.05, 1], ['b', 0.1, 2]], (sheet) => { sheet.B2.z = '0%'; sheet.B3.z = '0%'; });
  assert.deepEqual(rows(ask('suma el monto con comision mayor a 5'), '5'), [[2]]);
  assert.deepEqual(rows(ask('suma el monto con comision mayor a 5%'), '5%'), [[2]]);
  assert.deepEqual(rows(ask('suma el monto con comision mayor a 0,5%'), '0,5%'), [[3]]);
  refused(ask('suma el monto con comision mayor a 0,05'), 'sin %');
  const promedio = ask('promedio de comision');
  assert.deepEqual(rows(promedio, 'promedio'), [[7.5]]);
  assert.equal(promedio.analysis.columns[0].label, 'Promedio de Comision (%)');
  assert.ok(promedio.analysis.notices.some((n) => n.includes('sin ponderar')));
  const literal = await book([['V', 'Tasa'], ['a', 5]], (sheet) => { sheet.B2.z = '0"%"'; });
  assert.deepEqual(rows(literal('suma la tasa'), 'literal'), [[5]]);
});

test('un valor igual a una operación no le gana a la operación', async () => {
  const ask = await load('p.csv', 'Cliente;Prioridad;Monto\nA;Mayor;100\nB;Media;200\nC;Menor;300\nD;Media;400\n');
  for (const [message, expected] of [
    ['cuál es el mayor monto', [[400]]],
    ['la media del monto', [[250]]],
    ['promedio del monto en prioridad Media', [[300]]],
    ['media del monto en prioridad media', [[300]]],
    ['suma el monto de prioridad Mayor', [[100]]],
    ['top 2 prioridad con mayor monto', [['Media', 600], ['Menor', 300]]],
  ]) assert.deepEqual(rows(ask(message), message), expected, message);
  assert.equal(rows(ask('ordena monto de mayor a menor'), 'orden').length, 4);
  refused(ask('suma del monto en Media'), 'en Media');
  refused(ask('prioridad mayor monto'), 'pegado');
});

test('una fila completa con «total» fuera de la primera celda es un dato', async () => {
  const pago = await load('p.csv', 'Fecha;Pago;Monto\n01/01/2026;Total;100\n02/01/2026;Parcial;50\n03/01/2026;Total;200\n04/01/2026;Parcial;30\n');
  assert.deepEqual(rows(pago('suma el monto'), 'pago'), [[380]]);
  const cliente = await load('c.csv', 'Cliente;Pago;Monto\nAna;Total;100\nEva;Parcial;80\n');
  assert.deepEqual(rows(cliente('suma el monto'), 'cliente'), [[180]]);
  const nota = await load('n.csv', 'Producto;Monto;Observacion\nA;100;ok\nB;100;Subtotal sin IGV\nC;150;ok\n');
  assert.deepEqual(rows(nota('suma el monto'), 'nota'), [[350]]);
});

test('la coma une valores aunque sean palabras de operación', async () => {
  const ask = await load('v.csv', 'Prioridad;Talla;Monto\nAlta;Menor;100\nMedia;Mayor;600\nAlta;Menor;0\nBaja;Menor;300\n');
  assert.deepEqual(rows(ask('promedio del monto de prioridad Alta, Media'), 'Alta, Media'), [[233.33333333333334]]);
  assert.deepEqual(rows(ask('máximo monto de talla Menor, Mayor'), 'Menor, Mayor'), [[600]]);
});

test('una cifra combinada se ve en el listado aunque no se opere', async () => {
  const ask = await book([['Pedido', 'Producto'], [7, 'A'], ['', 'B']], (sheet) => { sheet['!merges'] = [{ s: { r: 1, c: 0 }, e: { r: 2, c: 0 } }]; });
  const result = ask('muestra las filas de la tabla con producto B ordenadas');
  if (result?.analysis) assert.equal(result.analysis.rows[0][0], 7);
});

test('una fila «total» que también podría ser un dato no se calcula', async () => {
  for (const content of [
    'Cliente;Pago;Monto\nAna;Parcial;50\nEva;Parcial;50\nLuis;Total;100\nSol;Parcial;30\n',
    'N;Concepto;Monto\n1;A;50\n2;B;50\n3;C;50\n4;Total;150\n',
    'Zona;Concepto;Monto\nLima;A;10\nLima;B;10\nSubtotal Lima;;20\nIca;C;20\nIca;D;1\nSubtotal Ica;;21\nZ;Total general;41\n',
  ]) {
    const ask = await load('a.csv', content);
    refused(ask('suma el monto'), content);
  }
  const ceros = await load('z.csv', 'Cliente;Pago;Monto;Ajuste\nAna;Parcial;50;0\nEva;Parcial;50;0\nLuis;Total;70;0\n');
  assert.deepEqual(rows(ceros('suma el monto'), 'ceros'), [[170]]);
});
