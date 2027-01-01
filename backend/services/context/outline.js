'use strict';

const { isGlobalQuestion } = require('../chatdocs/chat-docs.retriever');

const HEADING = /^[ \t]*(cap[ií]tulo|t[ií]tulo|secci[oó]n|anexo)[ \t]+([IVXLC]+|\d+)\b[^\n]{0,80}$/gimu;
const STRUCTURE_QUESTION = /(cu[aá]nt[oa]s|cu[aá]les|qu[eé]|lista\w*|enumera\w*|menciona\w*|todos los|todas las)\b[^.?!\n]{0,40}\b(cap[ií]tulos|secciones|t[ií]tulos|anexos|apartados)\b|\b(cap[ií]tulo|secci[oó]n|t[ií]tulo|anexo|apartado) por \3\b|\b[ií]ndice\b/iu;
const NAMED_HEADING = /\b(cap[ií]tulo|t[ií]tulo|secci[oó]n|anexo)\s+([IVXLC]+|\d+)\b/iu;
const MIN_HEADINGS = 3;
const MAX_INDEX_CHARS = 1500;
const SENTENCE_STOP = /[.!?](?=\s|$)|\n(?=[ \t]*\r?\n)/g;

function headingsOf(text) {
  const byLabel = new Map();
  for (const m of String(text || '').matchAll(HEADING)) {
    byLabel.set(`${m[1]} ${m[2]}`.toLowerCase(), { title: m[0].trim(), start: m.index });
  }
  return [...byLabel.values()].sort((a, b) => a.start - b.start);
}

function wantsOutline(question, isGlobal) {
  const text = String(question || '');
  return !NAMED_HEADING.test(text) && (isGlobal || STRUCTURE_QUESTION.test(text));
}

// Analizar el documento o preguntar por su estructura necesita verlo entero, no solo lo parecido.
function wantsWhole(question) {
  return isGlobalQuestion(question) || wantsOutline(question, false);
}

function indexOf(headings) {
  const lines = [`ÍNDICE COMPLETO, sacado de todo el documento (${headings.length} apartados):`];
  let used = lines[0].length;
  for (const h of headings) {
    if (used + h.title.length + 1 > MAX_INDEX_CHARS) {
      lines.push(`(y ${headings.length - lines.length + 1} apartados más)`);
      break;
    }
    lines.push(h.title);
    used += h.title.length + 1;
  }
  return lines.join('\n');
}

// El mismo trozo del comienzo de cada apartado, para que ninguno quede fuera. Acaba en fin de frase: el modelo completa lo que ve cortado.
function spread(content, headings, room) {
  let left = room;
  return headings.map((h, i) => {
    const share = Math.max(Math.floor(left / (headings.length - i)), 0);
    const limit = headings[i + 1]?.start ?? content.length;
    let end = Math.min(h.start + share, limit);
    if (end < limit) {
      const body = h.start + h.title.length;
      const stop = [...content.slice(body, end + 1).matchAll(SENTENCE_STOP)]
        .map((m) => body + m.index + 1)
        .filter((at) => at <= end && content.slice(body, at).trim().length > 1)
        .pop();
      const space = content.lastIndexOf(' ', end);
      if (stop) end = stop;
      else if (space > h.start + share / 2) end = space;
    }
    left -= end - h.start;
    return { start: h.start, end };
  }).filter((r) => r.end > r.start);
}

module.exports = { MIN_HEADINGS, headingsOf, wantsOutline, wantsWhole, indexOf, spread };
