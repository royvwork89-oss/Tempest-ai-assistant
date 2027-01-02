'use strict';

const retriever = require('../chatdocs/chat-docs.retriever');

const FACT_RE = /^[\s¿"«(]*(?:y\s+)?(?:(?:cada|de|a|en|con|para|por|hasta|desde)\s+)?(?:qu[eé]\s+(?:hora|d[ií]a|fecha)\b|cu[aá]nt[oa]s?(?![a-záéíóúñ])|cu[aá]ndo(?![a-záéíóúñ])|qui[eé]n(?:es)?(?![a-záéíóúñ])|d[oó]nde(?![a-záéíóúñ]))/i;
const GENERAL_RE = /^[\s¿"«(]*en\s+general\b/i;
const CHAT_RE = /(?<![a-záéíóúñ])(dijiste|dije|mencionaste|hablamos|respondiste|contestaste)(?![a-záéíóúñ])/i;
const MATH_RE = /\d\s*[-+*/x×÷]\s*\d/;
const WEAK_WORDS = new Set(['cuánto', 'cuanto', 'cuánta', 'cuanta', 'cuántos', 'cuantos', 'cuántas', 'cuantas', 'cuándo', 'cuando', 'quién', 'quien', 'dónde', 'donde',
  'cada', 'dan', 'hay', 'tiene', 'tienen', 'hace', 'hacen', 'debe', 'deben', 'puede', 'pueden', 'son', 'está', 'están', 'hora', 'fecha', 'día']);

function isFactQuestion(question) {
  const text = String(question || '').trim();
  // «Si pierdo el pase, ¿qué hora…?»: cuenta lo que sigue al último signo de apertura.
  return FACT_RE.test(text.slice(Math.max(text.lastIndexOf('¿'), 0))) && !GENERAL_RE.test(text) && !CHAT_RE.test(text) && !MATH_RE.test(text);
}

// Cómo se pide la respuesta («enuméralos», «con su título») no es un dato que deba estar en los archivos.
const COMMAND_RE = /(?<=(?:^|[.?!¿,;]|(?<![\p{L}])y)\s*)(?:enum[eé]ra|l[ií]sta|menci[oó]na|n[oó]mbra|[ií]ndica|expl[ií]ca|descr[ií]be|mu[eé]stra|res[uú]me|d[ií])(?:me|nos)?(?:l[oa]s?)?(?![\p{L}])/giu;
const FORMAT_RE = /(?<![\p{L}])con\s+sus?\s+(?:respectivos?\s+)?(?:t[ií]tulos?|nombres?|n[uú]meros?)(?![\p{L}])/giu;

const factWords = (question) => (String(question).toLowerCase().replace(COMMAND_RE, ' ').replace(FORMAT_RE, ' ').match(/[\p{L}\p{N}]+/gu) || [])
  .filter((w) => !WEAK_WORDS.has(w) && retriever.tokenize(w).length > 0)
  .join(' ');

function notice({ words, truncated }) {
  const searched = words.length > 0 ? ` Busqué: ${words.map((w) => `"${w}"`).join(', ')}.` : '';
  const cut = truncated ? ' Ojo: la carpeta tiene más de lo que leo, así que puede estar en un archivo que quedó fuera.' : '';
  return `No encontré eso en los archivos del proyecto.${searched}${cut} Si es una pregunta general, escríbela empezando con «En general:».`;
}

module.exports = { isFactQuestion, factWords, notice };
