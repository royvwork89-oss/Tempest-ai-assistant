const test = require('node:test');
const assert = require('node:assert/strict');
const { sourceNotice, unverifiedFigures } = require('../utils/answer.check');

const SOURCE = 'La renta es de 5,000 pesos, el aguinaldo de veinte días y la entrada a las 8:30.';

test('avisa cuando contesta un dato sin haber leído archivos', () => {
  const { memoryNotice } = require('../utils/answer.check');
  const report = { total: 2, used: [], mode: 'none' };
  assert.match(memoryNotice({ answer: 'Fue en 1920.', report, factQuestion: true }), /de memoria/);
  assert.equal(memoryNotice({ answer: 'No lo encontré.', report, factQuestion: true }), '');
  assert.equal(memoryNotice({ answer: 'Fue en 1920.', report: { ...report, used: [{}] }, factQuestion: true }), '');
  assert.equal(memoryNotice({ answer: 'Claro.', report, factQuestion: false }), '');
});

test('deja la cita solo si es real y sostiene la cifra', () => {
  const { reviewReply, unknownNames } = require('../utils/answer.check');
  const sources = 'Reglamento de la oficina de ejemplo. El programa se graba desde Tenerife. Corresponden 12 días si el dato no está duplicado.';
  const good = reviewReply({ answer: 'En Tenerife.\nCita: «El programa se graba desde Tenerife»', sources, quoted: true });
  assert.equal(good.notice, '');
  assert.match(good.text, /Cita:/);
  const title = reviewReply({ answer: 'Son 12 días.\nCita: Reglamento de la oficina de ejemplo.', sources, quoted: true });
  assert.equal(title.text, 'Son 12 días.');
  assert.match(title.notice, /de qué frase/);
  const none = reviewReply({ answer: 'No lo encontré.\nCita: El programa se graba desde Tenerife.', sources, quoted: true });
  assert.deepEqual(none, { text: 'No lo encontré.', notice: '' });
  assert.deepEqual(unknownNames('Se graba en las islas, parte de la Antártida. Claro.', sources), ['Antártida']);
});

test('las cifras que sí están no avisan, aunque se escriban distinto', () => {
  assert.deepEqual(unverifiedFigures('Son 5000 pesos, 20 días y a las 8:30.\n1. Uno', SOURCE), []);
  assert.deepEqual(unverifiedFigures('Fue en 1920.', SOURCE), ['1920']);
  assert.deepEqual(unverifiedFigures('En total son 10000.', SOURCE, '¿Cuál es el total de dos meses?'), []);
});

test('avisa lo ausente y calla si la respuesta ya dice que no lo sabe', () => {
  const notice = sourceNotice({ answer: 'La renta es de 5000 pesos.', sources: SOURCE, question: '¿Cuánto fue el depósito?', absent: ['depósito'] });
  assert.match(notice, /no aparece «depósito»/);
  assert.equal(sourceNotice({ answer: 'No lo encontré en los archivos.', sources: SOURCE, absent: ['depósito'] }), '');
  assert.equal(sourceNotice({ answer: 'Son 20 días.', sources: SOURCE }), '');
});
