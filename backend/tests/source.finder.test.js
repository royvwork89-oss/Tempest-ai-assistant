'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { findSources } = require('../utils/source.finder');

const file = (name, ...lines) => [`--- ${name} ---`, ...lines].join('\n');
const mark = (n) => `----------------Page (${n}) Break----------------`;
const PDF = file('docs/guia.pdf',
  'La sala azul abre a las 09:15 para visitantes.', mark(0),
  'El taller de cerámica admite doce alumnos por sesión.', mark(1),
  'El archivo histórico cierra a las 18:45 los viernes.', mark(2));

test('da la primera página', () => {
  const [source] = findSources({ question: '¿A qué hora abre la sala azul?', answer: 'La sala azul abre a las 09:15.', sources: PDF });
  assert.strictEqual(source.page, 1);
  assert.strictEqual(source.file, 'docs/guia.pdf');
  assert.strictEqual(source.kind, 'pdf');
  assert.strictEqual(source.via, 'code');
  assert.strictEqual(source.v, 1);
});

test('da la última página y no mezcla texto de otra', () => {
  const [source] = findSources({ question: '¿Cuándo cierra el archivo histórico?', answer: 'El archivo histórico cierra a las 18:45.', sources: PDF });
  assert.strictEqual(source.page, 3);
  assert.strictEqual(`${source.before}${source.after}`, '');
});

test('une una frase partida en dos líneas', () => {
  const sources = file('docs/reglas.txt', 'La bodega principal se revisa', 'cada 14 días por el encargado.');
  const [source] = findSources({ question: '¿Cada cuánto se revisa la bodega principal?', answer: 'La bodega principal se revisa cada 14 días.', sources });
  assert.strictEqual(source.match, 'La bodega principal se revisa cada 14 días por el encargado.');
});

test('entre dos filas con la misma cifra elige la que identifica', () => {
  const sources = file('docs/cupos.xlsx',
    '[Hoja Cupos] Actividad: Ajedrez; Cupo: 12',
    '[Hoja Cupos] Actividad: Pintura; Cupo: 12');
  const found = findSources({ question: '¿Cuál es el cupo de Pintura?', answer: 'El cupo de Pintura es 12.', sources });
  assert.strictEqual(found.length, 1);
  assert.strictEqual(found[0].match, '[Hoja Cupos] Actividad: Pintura; Cupo: 12');
  assert.strictEqual(found[0].sheet, 'Cupos');
});

test('un empate entre textos distintos no muestra nada', () => {
  const sources = file('docs/a.txt', 'El pedido de papel llega en 6 días.', 'El pedido de tinta llega en 6 días.');
  assert.deepStrictEqual(findSources({ question: '¿En cuánto llega el pedido?', answer: 'El pedido llega en 6 días.', sources }), []);
});

test('la negación distinta no sirve de apoyo', () => {
  const sources = file('docs/a.txt', 'Los visitantes pueden tocar las piezas expuestas del museo.');
  const question = '¿Qué pasa con los visitantes?';
  assert.deepStrictEqual(findSources({ question, answer: 'Los visitantes no pueden tocar las piezas expuestas del museo.', sources }), []);
  assert.strictEqual(findSources({ question, answer: 'Los visitantes pueden tocar las piezas expuestas del museo.', sources }).length, 1);
});

test('una cifra que no sale en lo leído no muestra nada', () => {
  assert.deepStrictEqual(findSources({ question: '¿A qué hora abre la sala azul?', answer: 'La sala azul abre a las 10:30.', sources: PDF }), []);
});

test('no muestra con aviso de fila, cálculo ni abstención', () => {
  const question = '¿A qué hora abre la sala azul?';
  const answer = 'La sala azul abre a las 09:15.';
  assert.deepStrictEqual(findSources({ question, answer: `${answer}\n\nAviso: esa fila es de «A», no de «B».`, sources: PDF }), []);
  assert.deepStrictEqual(findSources({ question: 'Suma las horas de la sala azul', answer, sources: PDF }), []);
  assert.deepStrictEqual(findSources({ question, answer: 'No lo encontré.', sources: PDF }), []);
});

test('el HTML de un archivo queda como texto', () => {
  const sources = file('docs/a.txt', 'El código <img src=x onerror=alert(1)> del cartel vence en 30 días.');
  const [source] = findSources({ question: '¿Cuándo vence el código del cartel?', answer: 'El código del cartel vence en 30 días.', sources });
  assert.strictEqual(source.match, 'El código <img src=x onerror=alert(1)> del cartel vence en 30 días.');
});
