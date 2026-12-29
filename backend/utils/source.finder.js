'use strict';

const {
  claimsOnly, unverifiedFigures, checkQuote, knownValues, properNames, QUOTE_RE, CALCULATION,
} = require('./answer.check');

const HEADER = /^--- (.+?)(?: \([^()]*\))? ---$/;
const OMITTED = /^\[\.\.\. se omite texto \.\.\.\]$/;
const PAGE_MARK = /^-+Page \((\d+)\) Break-+$/;
const ROW = /^\[Hoja ([^\]:]+)\] (.+)$/;
const SHEET_FILE = /\.(xlsx|xlsm|xls|csv)$/i;
const BULLET = /^(?:[-*•]|\d{1,2}[.)])\s/;
const SENTENCE_END = /(?<=(?:[\p{L}\p{N}"»)]{2}|\d)[.!?])\s+(?=[«"(¿¡]?[\p{Lu}\p{N}])/u;
const CLAIM_END = /(?<=[.!?])\s+|;\s+/;
const BAD_NOTICE = /esa fila es de|no menciona/i;
const NEGATION = / (no|nunca|ni|sin|tampoco|jamas) /;
const YES_NO = /^\s*(sí|si|no)(?![\p{L}])/iu;
const ARTICLE_NUMBERS = /(?<![\p{L}])(un|una|uno|primer|primero|segundo)(?![\p{L}])/giu;
const STOPWORDS = new Set(('a al ante bajo como con contra cual cuales cuando cuanto cuanta cuantos cuantas de del desde donde durante el ella ellas ellos en entre era eran es esa esas ese eso esos esta estan estas este esto estos fue fueron ha han hasta hay la las le les lo los mas me mi mientras muy ni no nos o otra otras otro otros para pero por porque puede pueden que quien quienes se segun ser si sin sobre son su sus tambien tanto te tiene tienen toda todas todo todos tu u un una unas uno unos y ya debe deben cada solo').split(' '));
const MAX_SOURCES = 3;
const MAX_LENGTH = 600;
const MARGIN = 1.2;

const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const stem = (word) => (word.length > 4 ? word.replace(/(es|s)$/, '') : word);
const words = (text) => new Set(plain(text).split(' ').filter((w) => w.length > 2 && !/\d/.test(w) && !STOPWORDS.has(w)).map(stem));
const values = (text) => knownValues(String(text || '').replace(ARTICLE_NUMBERS, ' '));
const negated = (text) => NEGATION.test(` ${plain(text)} `);

function chunkUnits(lines, file, page) {
  const units = [];
  const paragraphs = [''];
  for (const line of lines) {
    if (!line) paragraphs.push('');
    else {
      if (BULLET.test(line)) paragraphs.push('');
      paragraphs[paragraphs.length - 1] += `${paragraphs[paragraphs.length - 1] ? ' ' : ''}${line}`;
    }
  }
  for (const paragraph of paragraphs) {
    for (const sentence of paragraph.replace(/\s+/g, ' ').split(SENTENCE_END)) {
      if (sentence) units.push({ file, page, text: sentence.trim(), kind: /\.pdf$/i.test(file) ? 'pdf' : 'text' });
    }
  }
  units.forEach((unit, i) => Object.assign(unit, { chunk: units, at: i }));
  return units;
}

function readUnits(sources) {
  const units = [];
  let file = '';
  let lines = [];
  const close = (page) => {
    if (file && lines.length > 0) units.push(...chunkUnits(lines, file, page));
    lines = [];
  };
  for (const raw of String(sources || '').split(/\r?\n/)) {
    const line = raw.trim();
    const header = line.match(HEADER);
    const mark = line.match(PAGE_MARK);
    const row = line.match(ROW);
    if (header || line.startsWith('### ')) {
      close();
      file = header ? header[1] : '';
    } else if (OMITTED.test(line)) close();
    else if (mark) close(Number(mark[1]) + 1);
    else if (row && file) {
      close();
      const cells = row[2].split('; ').map((pair) => pair.match(/^(.+?): (.*)$/)).filter(Boolean)
        .map(([, column, value]) => ({ column, value }));
      units.push({ file, sheet: row[1], text: line, cells, kind: 'sheet' });
    } else if (!SHEET_FILE.test(file)) lines.push(line);
  }
  close();
  return units.map((unit, position) => ({ ...unit, position, words: words(unit.text), values: values(unit.text) }));
}

function identifiesRow(unit, units, mentioned) {
  const siblings = units.filter((u) => u.kind === 'sheet' && u.file === unit.file && u.sheet === unit.sheet);
  return unit.cells.some(({ column, value }) => {
    const own = [...words(value)];
    if (own.length === 0 || !own.every((w) => mentioned.has(w))) return false;
    return siblings.length < 2 || siblings.some((s) => !s.cells.some((c) => c.column === column && c.value === value));
  });
}

function quotedParts(answer) {
  const found = String(answer).match(QUOTE_RE);
  if (!found) return [];
  return found[1].split(/\.\.\.|…|\[[^\]]*\]/).map(plain).filter((part) => part.split(' ').length >= 3);
}

function claimsOf(body) {
  return body.replace(/^\s*(?:[-*•]|\d{1,2}[.)])\s+/gm, '').split(/\n+/)
    .flatMap((line) => claimsOnly(line).split(CLAIM_END))
    .map((claim) => claim.trim())
    .filter(Boolean);
}

function show(unit) {
  const out = { v: 1, file: unit.file, kind: unit.kind };
  if (unit.page) out.page = unit.page;
  if (unit.sheet) out.sheet = unit.sheet;
  let before = '';
  let after = '';
  if (unit.kind !== 'sheet') {
    const room = MAX_LENGTH - unit.text.length;
    const previous = unit.chunk[unit.at - 1]?.text || '';
    const next = unit.chunk[unit.at + 1]?.text || '';
    before = previous && previous.length + 1 <= room / 2 ? `${previous} ` : '';
    after = next && next.length + 1 <= room - before.length ? ` ${next}` : '';
  }
  return { ...out, before, match: unit.text, after };
}

function findSources({ answer, question = '', sources = '', notice = '' }) {
  const [reply, ...notices] = String(answer || '').split(/\n\nAviso: /);
  if (BAD_NOTICE.test([notice, ...notices].join(' ')) || CALCULATION.test(question)) return [];
  const body = reply.replace(QUOTE_RE, '').trim();
  const stated = claimsOnly(body);
  if (!stated || unverifiedFigures(stated, sources, question).length > 0) return [];

  const units = readUnits(sources);
  const quoted = checkQuote(reply, sources, question).ok ? quotedParts(reply) : [];
  const inQuote = (unit) => {
    const text = plain(unit.text);
    return text.split(' ').length >= 3 && quoted.some((part) => part.includes(text) || text.includes(part));
  };
  const askedValues = knownValues(question);
  const askedWords = words(question);
  const askedNames = new Set(plain(question).split(' '));
  const mentioned = words(`${question} ${stated}`);
  const frequency = new Map();
  for (const unit of units) for (const word of unit.words) frequency.set(word, (frequency.get(word) || 0) + 1);
  const score = (unit) => [...mentioned].filter((w) => unit.words.has(w))
    .reduce((total, w) => total + Math.log((units.length + 1) / (frequency.get(w) + 1)), 0);
  const overlap = (unit) => [...mentioned].filter((w) => unit.words.has(w)).length;

  const chosen = [];
  for (const claim of claimsOf(body)) {
    const figures = [...values(claim)].filter((v) => !askedValues.has(v));
    const names = properNames(claim).filter((n) => !askedNames.has(plain(n)));
    const fresh = [...words(claim)].filter((w) => !askedWords.has(w));
    const loose = YES_NO.test(claim) && figures.length === 0 && names.length === 0 && fresh.length < 3;
    if (!loose && figures.length === 0 && names.length === 0 && fresh.length < 3) continue;

    const supports = (unit) => {
      if (figures.length > 0) {
        return figures.every((v) => unit.values.has(v)) && overlap(unit) >= 2
          && (unit.kind !== 'sheet' || identifiesRow(unit, units, mentioned));
      }
      if (unit.kind === 'sheet' && !identifiesRow(unit, units, mentioned)) return false;
      if (inQuote(unit)) return overlap(unit) >= 2;
      if (loose || fresh.length < 3) return false;
      return fresh.filter((w) => unit.words.has(w)).length >= Math.ceil(fresh.length * 0.8) && negated(claim) === negated(unit.text);
    };

    let candidates = units.filter(supports);
    if (candidates.some(inQuote)) candidates = candidates.filter(inQuote);
    const ranked = candidates.map((unit) => ({ unit, score: score(unit) })).sort((a, b) => b.score - a.score);
    if (ranked.length === 0) continue;
    const [first] = ranked;
    const rival = ranked.find((r) => plain(r.unit.text) !== plain(first.unit.text));
    if (rival && (first.score <= rival.score || first.score < rival.score * MARGIN)) return [];
    if (first.unit.text.length > MAX_LENGTH || chosen.some((c) => plain(c.unit.text) === plain(first.unit.text))) continue;
    chosen.push({ unit: first.unit, via: inQuote(first.unit) ? 'quote' : 'code' });
    if (chosen.length === MAX_SOURCES) break;
  }
  return chosen.map(({ unit, via }) => ({ ...show(unit), via }));
}

module.exports = { findSources, readUnits };
