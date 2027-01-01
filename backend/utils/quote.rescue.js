'use strict';

const { roots } = require('./quote.topic');

const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// La frase copiada no respalda la respuesta: se calla el aviso solo si otra frase de lo leído sí la respalda entera.
function isSupported({ answer, question = '', sources = '' }) {
  const { findSources } = require('./source.finder');
  const { claimsOnly, knownValues, properNames } = require('./answer.check');
  const found = findSources({ answer, question, sources }).map((s) => s.match).join(' ');
  if (!found) return false;
  const stated = claimsOnly(answer);
  const asked = new Set(plain(question).split(' '));
  const values = knownValues(found);
  const words = new Set(plain(found).split(' '));
  const figures = (stated.match(/\d+(?:[.,]\d+)*/g) || []).flatMap((f) => [...knownValues(f)]);
  const names = properNames(stated).map(plain).filter((n) => !asked.has(n));
  const foundRoots = roots(found);
  return figures.every((v) => values.has(v)) && names.every((n) => words.has(n))
    && [...roots(question)].filter((r) => !foundRoots.has(r)).length <= 1;
}

module.exports = { isSupported };
