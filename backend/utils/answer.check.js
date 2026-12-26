'use strict';

const ABSTAIN = /no (lo )?(encontr|s[eé](?![a-záéíóú])|se (menciona|indica|especifica)|aparece|menciona|especifica|indica|tengo|dispongo|cuento|hay (información|datos|registro)|está)|sin información|desconozco/i;
const CALCULATION = /(?<![a-záéíóú])(suma|resta|total|promedio|calcula|multiplica|divide|porcentaje|convierte|cuánto es)(?![a-záéíóú])|%|\d\s*[-+*/x]\s*\d/i;
const WORD_NUMBERS = {
  un: 1, una: 1, uno: 1, primer: 1, primero: 1, dos: 2, segundo: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7,
  ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, veinte: 20, treinta: 30,
  cuarenta: 40, cincuenta: 50, cien: 100, mil: 1000,
};

const canonical = (raw) => (/^\d{1,3}([.,]\d{3})+$/.test(raw) ? raw.replace(/[.,]/g, '') : raw.replace(',', '.').replace(/^0+(?=\d)/, ''));

function figures(text) {
  return (String(text || '').match(/\d+(?:[.,]\d+)*/g) || []).map((raw) => ({ raw, value: canonical(raw) }));
}

function unverifiedFigures(answer, sources, question = '') {
  if (CALCULATION.test(question)) return [];
  const known = new Set(figures(`${sources}\n${question}`).map((f) => f.value));
  for (const word of String(sources || '').toLowerCase().match(/[a-záéíóú]+/g) || []) {
    if (Object.hasOwn(WORD_NUMBERS, word)) known.add(String(WORD_NUMBERS[word]));
  }
  const body = String(answer || '').replace(/^\s*\d{1,2}[.)]\s/gm, '');
  return [...new Set(figures(body).filter((f) => !known.has(f.value)).map((f) => f.raw))];
}

const quoted = (list) => list.map((item) => `«${item}»`).join(', ');

// Aviso que escribe Tempest debajo de la respuesta; no bloquea nada.
function sourceNotice({ answer, sources, question = '', absent = [] }) {
  if (!answer || ABSTAIN.test(answer)) return '';
  const notes = [];
  if (absent.length > 0) notes.push(`en tus archivos no aparece ${quoted(absent.slice(0, 4))}`);
  const unknown = unverifiedFigures(answer, sources, question).slice(0, 4);
  if (unknown.length > 0) notes.push(`${unknown.length > 1 ? 'las cifras' : 'la cifra'} ${quoted(unknown)} no sale en lo que leí`);
  return notes.length > 0 ? `\n\nAviso: ${notes.join(' y ')}. Compruébalo antes de darlo por bueno.` : '';
}

// Pregunta de dato en un proyecto con archivos, contestada sin haber leído ninguno.
function memoryNotice({ answer, report, factQuestion }) {
  if (!factQuestion || !answer || ABSTAIN.test(answer)) return '';
  if (!report || !report.total || report.used?.length || report.mode === 'map') return '';
  return '\n\nAviso: contesté de memoria, no leí tus archivos para esto. Compruébalo antes de darlo por bueno.';
}

module.exports = { sourceNotice, memoryNotice, unverifiedFigures };
