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

const QUOTE_INSTRUCTION = '(Después de contestar, escribe en otra línea «Cita:» y copia entre comillas, sin cambiar nada, la frase del archivo donde sale la respuesta. Si no está en los archivos, di que no lo encontraste y no pongas cita.)';
const QUOTE_RE = /(?<![\p{L}])cita\s*:\s*([\s\S]*?)(?=\n\s*\n|$)/iu;

const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// La cita vale si está tal cual en lo leído y trae alguna de las cifras que se contestan.
function checkQuote(answer, sources) {
  const found = String(answer || '').match(QUOTE_RE);
  const body = found ? String(answer).replace(QUOTE_RE, '').trimEnd() : String(answer || '');
  if (!found) return { body, ok: false };
  const known = ` ${plain(sources)} `;
  const parts = found[1].split(/\.\.\.|…|\[[^\]]*\]/).map(plain).filter((part) => part.split(' ').length >= 3);
  const said = figures(body).map((f) => f.value);
  const quotedValues = new Set(figures(found[1]).map((f) => f.value));
  const ok = parts.length > 0 && parts.every((part) => known.includes(part))
    && (said.length === 0 || said.some((value) => quotedValues.has(value)));
  return { body, ok };
}

// Nombres propios de la respuesta (con mayúscula a media frase) que no salen en lo leído.
function unknownNames(answer, sources, question = '') {
  const known = new Set(plain(`${sources}\n${question}`).split(' '));
  const body = String(answer || '').replace(QUOTE_RE, '');
  const names = body.match(/(?<=[\p{Ll},;]\s+(?:[«"(]\s*)?)\p{Lu}\p{Ll}{3,}/gu) || [];
  return [...new Set(names.filter((name) => !known.has(plain(name))))];
}

// Deja la cita solo si pasó la comprobación y arma el aviso de debajo.
function reviewReply({ answer, sources, question = '', absent = [], quoted: quoteAsked = false }) {
  if (!quoteAsked) return { text: answer, notice: sourceNotice({ answer, sources, question, absent }) };
  const { body, ok } = checkQuote(answer, sources);
  if (ABSTAIN.test(body)) return { text: body, notice: '' };
  let notice = sourceNotice({ answer: body, sources, question, absent, quoted: true });
  if (!ok) {
    const unchecked = 'no pude comprobar de qué frase sale';
    notice = notice
      ? notice.replace('. Compruébalo', ` y ${unchecked}. Compruébalo`)
      : `\n\nAviso: ${unchecked}. Compruébalo antes de darlo por bueno.`;
  }
  return { text: ok ? answer : body, notice };
}

// Aviso que escribe Tempest debajo de la respuesta; no bloquea nada.
function sourceNotice({ answer, sources, question = '', absent = [], quoted: quoteAsked = false }) {
  if (!answer || ABSTAIN.test(answer)) return '';
  const notes = [];
  if (absent.length > 0) notes.push(`en tus archivos no aparece ${quoted(absent.slice(0, 4))}`);
  const unknown = unverifiedFigures(answer, sources, question).slice(0, 4);
  if (unknown.length > 0) notes.push(`${unknown.length > 1 ? 'las cifras' : 'la cifra'} ${quoted(unknown)} no sale en lo que leí`);
  if (quoteAsked) {
    const names = unknownNames(answer, sources, question).slice(0, 4);
    if (names.length > 0) notes.push(`${quoted(names)} no sale en lo que leí`);
  }
  return notes.length > 0 ? `\n\nAviso: ${notes.join(' y ')}. Compruébalo antes de darlo por bueno.` : '';
}

// Pregunta de dato en un proyecto con archivos, contestada sin haber leído ninguno.
function memoryNotice({ answer, report, factQuestion }) {
  if (!factQuestion || !answer || ABSTAIN.test(answer)) return '';
  if (!report || !report.total || report.used?.length || report.mode === 'map') return '';
  return '\n\nAviso: contesté de memoria, no leí tus archivos para esto. Compruébalo antes de darlo por bueno.';
}

module.exports = { sourceNotice, reviewReply, checkQuote, memoryNotice, unverifiedFigures, unknownNames, QUOTE_INSTRUCTION };
