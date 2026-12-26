const test = require('node:test');
const assert = require('node:assert/strict');
const { isBareTopic } = require('../utils/short.topic');

test('solo un tema suelto se amplía', () => {
  for (const topic of ['agujeros negros', 'la fotosíntesis', 'Roma']) assert.equal(isBareTopic(topic), true, topic);
  for (const other of ['¿En qué año se fundó?', 'Cuanto cuesta', 'eso no es cierto', 'y quién firma', 'A qué hora abren', 'gracias']) {
    assert.equal(isBareTopic(other), false, other);
  }
});
