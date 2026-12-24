'use strict';

const { fold } = require('./table.engine');

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const FILLER = new Set(`a al algo ahora archivo cada calcula calcular calculame columna como con cual cuales dame de del dime documento el ella en entre
es esa ese eso esta estas este esto estos excel csv fila filas fue fueron ha han hay hoja la las le lo los me mi muestra muestrame mostrar
necesito nos o para pero podrias por puedes que quiero registro registros saca sacame segun ser si solo son su sus tabla te tengo tiene tienen
todo todos toda todas tu un una unas uno unos valor valores ver y ya favor porfa hazme haz pon lista listame listar adjunto datos dato`.split(/\s+/));

const stem = (word) => (word.length > 3 ? word.replace(/(es|s)$/, '') : word).replace(/e$/, '');

function tokenize(message) {
  return fold(message)
    .replace(/(\d)[.,](?=\d{3}\b)/g, '$1')
    .replace(/(\d),(?=\d)/g, '$1.')
    .split(/[^a-z0-9ñ.]+/)
    .map((w) => w.replace(/^\.+|\.+$/g, ''))
    .filter(Boolean);
}

const phraseTokens = (value) => tokenize(String(value)).map(stem);

function findPhrase(stems, used, phrase) {
  const found = [];
  if (!phrase.length) return found;
  for (let i = 0; i + phrase.length <= stems.length; i++) {
    if (phrase.every((p, j) => stems[i + j] === p && !used[i + j])) found.push({ at: i, length: phrase.length });
  }
  return found;
}

function parseQuestion(message, table) {
  const words = tokenize(message);
  const stems = words.map(stem);
  const used = words.map(() => false);
  const take = (at, length = 1) => { for (let i = at; i < at + length; i++) used[i] = true; };
  const text = ` ${words.join(' ')} `;

  const takeRegex = (regex) => {
    const match = text.match(regex);
    if (!match) return null;
    const start = text.slice(0, match.index).split(' ').filter(Boolean).length;
    const length = match[0].split(' ').filter(Boolean).length;
    if (used.slice(start, start + length).some(Boolean)) return null;
    take(start, length);
    return match;
  };

  let limit = null;
  let direction = null;
  const top = takeRegex(/ (?:top|primer[oa]s?) (\d+) /) || takeRegex(/ (?:l[oa]s) (\d+) (?=.*(?:mayor|mas|menor|menos|top))/);
  if (top) limit = Number(top[1]);

  let dateBucket = null;
  const bucket = takeRegex(/ (?:por|cada|segun) (mes|meses|ano|anos|dia|dias|fecha) /) || takeRegex(/ (mensual|anual|diario)(?:es|s)? /);
  if (bucket) dateBucket = /^mes|^mensual/.test(bucket[1]) ? 'month' : /^ano|^anual/.test(bucket[1]) ? 'year' : 'day';

  const comparisons = [];
  for (const [regex, op] of [
    [/ entre (-?\d+(?:\.\d+)?) y (-?\d+(?:\.\d+)?) /, 'between'],
    [/ (?:mayor(?:es)? (?:a|que|de)|mas de|superior(?:es)? a|por encima de) (-?\d+(?:\.\d+)?) /, 'gt'],
    [/ (?:menor(?:es)? (?:a|que|de)|menos de|inferior(?:es)? a|por debajo de) (-?\d+(?:\.\d+)?) /, 'lt'],
  ]) {
    const match = takeRegex(regex);
    if (!match) continue;
    const value = op === 'between' ? [Number(match[1]), Number(match[2])].sort((a, b) => a - b) : Number(match[1]);
    comparisons.push({ op, value });
  }

  const columnHits = new Map();
  const ambiguousColumns = [];
  const columnTokens = table.columns.map((c) => phraseTokens(c.name));
  table.columns.forEach((column, index) => {
    for (const hit of findPhrase(stems, used, columnTokens[index])) {
      take(hit.at, hit.length);
      columnHits.set(column.name, hit.at);
    }
  });
  for (let i = 0; i < stems.length; i++) {
    if (used[i] || FILLER.has(words[i]) || stems[i].length < 3) continue;
    const candidates = table.columns.filter((c, index) => !columnHits.has(c.name) && columnTokens[index].includes(stems[i]));
    if (candidates.length === 1) { take(i); columnHits.set(candidates[0].name, i); }
    else if (candidates.length > 1) { take(i); ambiguousColumns.push(candidates.map((c) => c.name)); }
  }

  const valueHits = new Map();
  table.columns.forEach((column, index) => {
    if (column.type !== 'text') return;
    const distinct = new Map();
    for (const row of table.rows) {
      if (row[index] !== null && !distinct.has(fold(row[index]))) distinct.set(fold(row[index]), row[index]);
      if (distinct.size > 2000) return;
    }
    for (const value of distinct.values()) {
      const phrase = phraseTokens(value);
      if (phrase.join('').length < 2 || (phrase.length === 1 && FILLER.has(phrase[0]))) continue;
      for (const hit of findPhrase(stems, used, phrase)) {
        const key = `${hit.at}:${hit.length}`;
        if (!valueHits.has(key)) valueHits.set(key, []);
        valueHits.get(key).push({ column: column.name, value, at: hit.at, length: hit.length });
      }
    }
  });

  const filters = [];
  const ambiguousValues = [];
  for (const hits of [...valueHits.values()].sort((a, b) => b[0].length - a[0].length)) {
    const { at, length } = hits[0];
    if (used.slice(at, at + length).some(Boolean)) continue;
    take(at, length);
    const named = hits.filter((h) => columnHits.has(h.column));
    const chosen = named.length === 1 ? named[0] : hits.length === 1 ? hits[0] : null;
    if (!chosen) { ambiguousValues.push(hits.map((h) => `${h.column} = ${h.value}`)); continue; }
    const existing = filters.find((f) => f.column === chosen.column);
    if (existing) existing.value.push(chosen.value);
    else filters.push({ column: chosen.column, op: 'in', value: [chosen.value] });
  }

  const dateColumns = table.columns.filter((c) => c.type === 'date');
  const namedDates = dateColumns.filter((c) => columnHits.has(c.name));
  const dateColumn = namedDates.length === 1 ? namedDates[0] : dateColumns.length === 1 ? dateColumns[0] : null;
  const years = [];
  const months = [];
  words.forEach((word, i) => {
    if (used[i] || !dateColumns.length) return;
    const month = MONTHS.indexOf(word === 'setiembre' ? 'septiembre' : word);
    if (month !== -1) { months.push(month + 1); take(i); }
    else if (/^(19|20)\d\d$/.test(word)) { years.push(Number(word)); take(i); }
  });

  let op = null;
  if (takeRegex(/ (?:distint[oa]s|diferentes|unic[oa]s) /)) {
    op = 'countDistinct';
    takeRegex(/ (?:cuant[oa]s|numero de|cantidad de) /);
  }
  if (!op && takeRegex(/ (?:promedio|media) /)) op = 'avg';
  if (!op && takeRegex(/ (?:suma|sumar|sumame|sumatoria|total|totales|totaliza|acumulado) /)) op = 'sum';
  if (!op && takeRegex(/ (?:cuenta|contar|cuentame|conteo|cantidad de|numero de|cuant[oa]s) /)) op = 'count';
  if (!op && takeRegex(/ (?:cuanto) /)) op = 'sum';
  if (limit) {
    if (takeRegex(/ (?:menor(?:es)?|menos|mas baj[oa]s?|peor(?:es)?) /)) direction = 'asc';
    else { takeRegex(/ (?:mayor(?:es)?|mas alt[oa]s?|mejor(?:es)?|mas) /); direction = 'desc'; }
  }
  if (!op && !limit && takeRegex(/ (?:maxim[oa]s?|mayor|mas alt[oa]) /)) op = 'max';
  if (!op && !limit && takeRegex(/ (?:minim[oa]s?|menor|mas baj[oa]) /)) op = 'min';
  const grouping = !!takeRegex(/ (?:agrupa(?:do|r|me)?|agrupad[oa]s|desglosad[oa]|desglose) /);
  let sortDirection = null;
  if (takeRegex(/ (?:ordena(?:do|r|me)?|ordenad[oa]s) /)) {
    sortDirection = takeRegex(/ (?:descendente|de mayor a menor) /) ? 'desc' : 'asc';
    takeRegex(/ (?:ascendente|de menor a mayor) /);
  }

  const hasIntent = !!(op || limit || grouping || sortDirection || comparisons.length || filters.length || dateBucket);
  const recognized = columnHits.size > 0 || filters.length > 0 || ambiguousColumns.length > 0 || ambiguousValues.length > 0;
  const mentionsTable = words.some((w) => ['excel', 'csv', 'tabla', 'hoja'].includes(w));
  if (!hasIntent || !(recognized || (mentionsTable && op))) return { status: 'noIntent' };

  const unknown = words.filter((w, i) => !used[i] && !FILLER.has(w) && w.length > 1);
  if (unknown.length) return { status: 'unclear', unknown };
  if (ambiguousColumns.length) return { status: 'ambiguous', options: ambiguousColumns[0] };
  if (ambiguousValues.length) return { status: 'ambiguous', options: ambiguousValues[0] };

  if (years.length || months.length) {
    if (!dateColumn) return { status: 'ambiguous', options: dateColumns.map((c) => c.name) };
    if (years.length) filters.push({ column: dateColumn.name, op: 'year', value: years });
    if (months.length) filters.push({ column: dateColumn.name, op: 'month', value: months });
  }

  let groupBy = null;
  if (dateBucket) {
    if (!dateColumn) return dateColumns.length ? { status: 'ambiguous', options: dateColumns.map((c) => c.name) } : { status: 'unclear', unknown: ['fecha'] };
    groupBy = dateColumn.name;
  }

  const groupCandidates = [];
  for (const [name, at] of columnHits) {
    if (limit && table.columns.find((c) => c.name === name).type === 'number') continue;
    const previous = words.slice(Math.max(0, at - 2), at);
    if (previous.includes('por') || previous.includes('cada') || previous.includes('segun')) groupCandidates.push(name);
  }
  if (groupCandidates.length > 1 || (groupCandidates.length && groupBy)) return { status: 'unclear', unknown: ['agrupar por dos columnas'] };
  if (groupCandidates.length) groupBy = groupCandidates[0];

  const numeric = table.columns.filter((c) => c.type === 'number');
  const filterColumns = new Set(filters.map((f) => f.column));
  let measured = numeric.filter((c) => columnHits.has(c.name) && c.name !== groupBy);
  if (!measured.length && numeric.length === 1) measured = numeric;

  if (limit && !groupBy) {
    const textColumn = table.columns.find((c) => c.type === 'text' && columnHits.has(c.name) && !filterColumns.has(c.name));
    if (textColumn) groupBy = textColumn.name;
  }

  if (comparisons.length) {
    if (measured.length !== 1) return { status: 'ambiguous', options: numeric.map((c) => c.name) };
    for (const c of comparisons) filters.push({ column: measured[0].name, op: c.op, value: c.value });
  }

  const metrics = [];
  if (op === 'count') metrics.push({ op: 'count' });
  else if (op === 'countDistinct') {
    const target = [...columnHits.keys()].filter((n) => n !== groupBy && !filterColumns.has(n));
    if (target.length !== 1) return { status: 'ambiguous', options: table.columns.map((c) => c.name) };
    metrics.push({ op, column: target[0] });
  } else if (op || groupBy) {
    if (measured.length !== 1) return { status: 'ambiguous', options: numeric.map((c) => c.name) };
    metrics.push({ op: op || 'sum', column: measured[0].name });
  }

  const plan = { filters, groupBy, dateBucket, metrics };
  if (limit) {
    plan.limit = limit;
    plan.sort = metrics.length ? { by: 'metric', dir: direction } : null;
    if (!metrics.length) {
      if (measured.length !== 1) return { status: 'ambiguous', options: numeric.map((c) => c.name) };
      plan.sort = { column: measured[0].name, dir: direction };
    }
  } else if (sortDirection) {
    const by = metrics.length ? { by: 'metric' } : measured.length === 1 ? { column: measured[0].name } : null;
    if (!by) return { status: 'ambiguous', options: table.columns.map((c) => c.name) };
    plan.sort = { ...by, dir: sortDirection };
  }
  return { status: 'ok', plan };
}

module.exports = { parseQuestion, tokenize, stem, MONTHS };
