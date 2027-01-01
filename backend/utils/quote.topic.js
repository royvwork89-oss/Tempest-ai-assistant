'use strict';

const STOPWORDS = new Set(('a al ante bajo como con contra cual cuales cuando cuanto cuanta cuantos cuantas de del desde donde durante el ella ellas ellos en entre era eran es esa esas ese eso esos esta estan estas este esto estos fue fueron ha han hasta hay la las le les lo los mas me mi mientras muy ni no nos o otra otras otro otros para pero por porque puede pueden que quien quienes se segun ser si sin sobre son su sus tambien tanto te tiene tienen toda todas todo todos tu u un una unas uno unos y ya debe deben cada solo').split(' '));
const MIN_SHARED = 2;
const ROOT_LENGTH = 5;

const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const root = (word) => (word.length > 4 ? word.replace(/(es|s)$/, '') : word).slice(0, ROOT_LENGTH);
const roots = (text) => new Set(plain(text).split(' ').filter((w) => w.length > 2 && !/\d/.test(w) && !STOPWORDS.has(w)).map(root));
const figures = (text) => String(text || '').match(/\d+(?:[.,:]\d+)*/g) || [];

// La frase copiada no tiene ninguna cifra de la pregunta ni de la respuesta y casi ninguna de sus palabras.
function offTopic(quote, answer, question = '') {
  const said = `${question}\n${answer}`;
  const saidFigures = new Set(figures(said));
  if (figures(quote).some((f) => saidFigures.has(f))) return false;
  const saidRoots = roots(said);
  return [...roots(quote)].filter((r) => saidRoots.has(r)).length < MIN_SHARED;
}

module.exports = { offTopic, roots, STOPWORDS };
