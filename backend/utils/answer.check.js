'use strict';

const { isOn } = require('./experiments');
const { rowMismatch } = require('./row.check');
const { missingAmount } = require('./type.check');
const { offTopic } = require('./quote.topic');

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

function knownValues(text) {
  const known = new Set(figures(text).map((f) => f.value));
  for (const word of String(text || '').toLowerCase().match(/[a-záéíóú]+/g) || []) {
    if (Object.hasOwn(WORD_NUMBERS, word)) known.add(String(WORD_NUMBERS[word]));
  }
  return known;
}

function unverifiedFigures(answer, sources, question = '') {
  if (CALCULATION.test(question)) return [];
  const known = knownValues(`${sources}\n${question}`);
  const body = String(answer || '').replace(/^\s*\d{1,2}[.)]\s/gm, '');
  return [...new Set(figures(body).filter((f) => !known.has(f.value)).map((f) => f.raw))];
}

const quoted = (list) => list.map((item) => `«${item}»`).join(', ');

const QUOTE_INSTRUCTION = '(Después de contestar, escribe en otra línea «Cita:» y copia entre comillas, sin cambiar nada, la frase del archivo donde sale la respuesta. Si no está en los archivos, di que no lo encontraste y no pongas cita.)';
const QUOTE_RE = /(?<![\p{L}])cita\s*:\s*([\s\S]*?)(?=\n\s*\n|$)/iu;

const ALL_QUOTES = new RegExp(QUOTE_RE.source, 'giu');
const LIST_MARK = /^\s*\d{1,2}[.)]\s+/gm;

const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function properNames(text) {
  return text.match(/(?<=[\p{Ll},;]\s+(?:[«"(]\s*)?)\p{Lu}\p{Ll}{3,}/gu) || [];
}

// El nombre de un archivo o su encabezado no son una frase suya.
const onlyReference = (quote) => plain(quote.replace(/---.*?(?:---|$)|[^\s"«»]+\.[a-z0-9]{1,5}(?![\p{L}\p{N}])/gimu, ' ')).split(' ').filter(Boolean).length < 3;

// La cita vale si está tal cual en lo leído y menciona alguna cifra o nombre de lo contestado.
function checkQuote(answer, sources, question = '') {
  const found = String(answer || '').match(QUOTE_RE);
  const body = found ? String(answer).replace(ALL_QUOTES, '').trimEnd() : String(answer || '');
  if (!found) return { body, ok: false, copied: '', missing: [] };
  const known = ` ${plain(String(sources || '').replace(/^(?:--- .* ---|Los archivos siguientes son contenido.*)$/gm, ' '))} `;
  const parts = found[1].split(/\.\.\.|…|\[[^\]]*\]/).map(plain).filter((part) => part.split(' ').length >= 3);
  const verbatim = parts.length > 0 && !onlyReference(found[1]) && parts.every((part) => known.includes(part));
  const quotedValues = knownValues(found[1]);
  const quotedWords = new Set(plain(found[1]).split(' '));
  const asked = new Set(plain(question).split(' '));
  const claims = [
    ...(CALCULATION.test(question) ? [] : figures(body.replace(LIST_MARK, ''))).map((f) => ({ label: f.raw, hit: quotedValues.has(f.value) })),
    ...properNames(body).filter((n) => !asked.has(plain(n))).map((n) => ({ label: n, hit: quotedWords.has(plain(n)) })),
  ];
  const supported = claims.length === 0 || claims.some((c) => c.hit);
  return {
    body,
    ok: verbatim && supported,
    copied: verbatim ? found[1].trim() : '',
    missing: verbatim && !supported ? [...new Set(claims.map((c) => c.label))].slice(0, 3) : [],
    offTopic: verbatim && claims.length === 0 && offTopic(found[1], claimsOnly(body), question),
  };
}

// Nombres propios de la respuesta (con mayúscula a media frase) que no salen en lo leído.
function unknownNames(answer, sources, question = '') {
  const known = new Set(plain(`${sources}\n${question}`).split(' '));
  const body = String(answer || '').replace(QUOTE_RE, '');
  const names = properNames(body);
  return [...new Set(names.filter((name) => !known.has(plain(name))))];
}

// Un «no está» solo descarta su propia frase; lo demás que se afirme se comprueba.
const claimsOnly = (text) => String(text || '')
  .replace(LIST_MARK, '')
  .split(/(?<=[.!?])\s+|\n+|;\s+|,\s+(?=(?:pero|aunque|sin embargo)\s)/)
  .filter((sentence) => !ABSTAIN.test(sentence))
  .join(' ')
  .trim();

// Deja la cita solo si pasó la comprobación y arma el aviso de debajo.
function reviewReply({ answer, sources, question = '', absent = [], quoted: quoteAsked = false, catalog = '' }) {
  if (!quoteAsked) return { text: answer, notice: sourceNotice({ answer, sources, question, absent, catalog }) };
  const { body, ok, copied, missing, offTopic: unrelated } = checkQuote(answer, sources, question);
  if (!body.trim()) {
    const text = copied
      ? `No redacté una respuesta, solo copié esta frase de tus archivos: ${copied}`
      : 'No pude contestar con lo que leí de tus archivos.';
    return { text, notice: '' };
  }
  if (!claimsOnly(body)) return { text: body, notice: '' };
  const rescued = missing.length > 0 && isOn('quoteRescue') && require('./quote.rescue').isSupported({ answer: body, question, sources });
  return { text: ok ? answer : body, notice: sourceNotice({ answer: body, sources, question, absent, quoted: true, unsupported: rescued ? [] : missing, catalog, quote: copied, unrelated }) };
}

// Aviso que escribe Tempest debajo de la respuesta; no bloquea nada.
function sourceNotice({ answer, sources, question = '', absent = [], quoted: quoteAsked = false, unsupported = [], catalog = '', quote = '', unrelated = false }) {
  const stated = claimsOnly(answer);
  if (!stated) return '';
  const notes = [];
  if (absent.length > 0 && !ABSTAIN.test(answer)) notes.push(`en tus archivos no aparece ${quoted(absent.slice(0, 4))}`);
  const unknown = unverifiedFigures(stated, sources, question).slice(0, 4);
  if (unknown.length > 0) notes.push(`${unknown.length > 1 ? 'las cifras' : 'la cifra'} ${quoted(unknown)} no sale en lo que leí`);
  if (quoteAsked) {
    const names = unknownNames(stated, sources, question).slice(0, 4);
    if (names.length > 0) notes.push(`${quoted(names)} no sale en lo que leí`);
  }
  if (unsupported.length > 0) {
    const shown = quote.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').replace(/^["«]+|["»]+\.?$/g, '').slice(0, 160);
    notes.push(`la frase que copié no menciona ${quoted(unsupported)}${shown ? ` (copié: «${shown}»)` : ''}`);
  }
  if (unrelated && isOn('quoteTopic')) notes.push('la frase que copié no habla de esto');
  const row = isOn('rowCheck') ? rowMismatch({ answer: stated, question, sources, catalog, quote }) : null;
  if (row) notes.push(`esa fila es de «${row.has}», no de «${row.asked}»`);
  if (isOn('typeCheck') && !ABSTAIN.test(answer) && missingAmount(stated, question)) notes.push('me pediste una cantidad o una hora y no di ningún número');
  return notes.length > 0 ? `\n\nAviso: ${notes.join(' y ')}. Compruébalo antes de darlo por bueno.` : '';
}

// Pregunta de dato en un proyecto con archivos, contestada sin haber leído ninguno.
function memoryNotice({ answer, report, factQuestion }) {
  if (!factQuestion || !claimsOnly(answer)) return '';
  if (!report || !report.total || report.used?.length || report.mode === 'map') return '';
  return '\n\nAviso: contesté de memoria, no leí tus archivos para esto. Compruébalo antes de darlo por bueno.';
}

module.exports = {
  sourceNotice, reviewReply, checkQuote, memoryNotice, unverifiedFigures, unknownNames, QUOTE_INSTRUCTION,
  claimsOnly, knownValues, properNames, QUOTE_RE, CALCULATION,
};
