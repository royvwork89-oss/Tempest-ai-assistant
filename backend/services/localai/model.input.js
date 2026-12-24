'use strict';

const ERROR = 'Modelo no válido: elige uno de la lista.';

function isModelPath(value) {
  return typeof value !== 'string' || /[\\/]/.test(value) || /^[a-z]:/i.test(value);
}

function readModelInput(value) {
  if (value === undefined || value === null || value === '' || value === 'auto') return { model: 'auto', invalid: false };
  if (isModelPath(value)) return { model: 'auto', invalid: true };
  return { model: value, invalid: false };
}

module.exports = { readModelInput, ERROR };
