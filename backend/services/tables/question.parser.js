'use strict';

const { fold } = require('./table.engine');

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const FILLER = new Set(`el la los las lo un una unos unas de del al en con me mi mis su sus que cual cuales es son fue fueron ser dame dime
muestra muestrame mostrar calcula calcular calculame saca sacame haz hazme pon ver lista listame listar quiero necesito puedes podrias
favor porfa este esta estos estas ese esa eso esto archivo excel csv tabla hoja documento adjunto datos dato columna fila filas
registro registros valor valores todo todos toda todas hay tiene tienen tengo ya ahora nos`.split(/\s+/));

const OPERATION_WORD_RE = /^(media|promedio|mayor|mayores|menor|menores|maximo|maxima|minimo|minima|total|totales|suma|cuenta|cantidad|mas|menos|top|mensual|anual|diario)$/;
const TABLE_WORDS = new Set(['excel', 'csv', 'tabla', 'hoja', 'archivo', 'filas', 'registros']);
const WRITING_RE = /\b(escrib\w*|redact\w*|traduc\w*|explic\w*|resum[ei]\w*|correo|carta|email)\b/;
const INTENT_RE = /\b(suma(s|r|me|toria)?|total(es|iza|izar)?|acumulado|promedio|media|maxim[oa]s?|minim[oa]s?|mayor(es)?|menor(es)?|mas|menos|cuant[oa]s?|cuenta(me)?|contar|conteo|cantidad|numero de|distint[oa]s|diferentes|unic[oa]s|top|primer[oa]s?|ultim[oa]s?|agrup(a|ar|ame|ado|ada|ados|adas)|desglos(e|a|ado|ada)|orden(a|ar|ame|ado|ada|ados|adas)|entre|superior(es)?|inferior(es)?|por (mes|ano|dia|fecha)|mensual(es)?|anual(es)?|diari[oa]s?)\b|[<>]/;

const stem = (word) => (word.length > 3 ? word.replace(/(es|s)$/, '') : word).replace(/e$/, '');

function hasCalcIntent(message) {
  const text = fold(message);
  return !WRITING_RE.test(text) && INTENT_RE.test(text);
}

function parseNumberToken(raw) {
  const negative = raw.startsWith('-');
  const text = negative ? raw.slice(1) : raw;
  let value = null;
  if (/^\d+$/.test(text)) value = Number(text);
  else if (/^0[.,]\d+$/.test(text)) value = Number(text.replace(',', '.'));
  else if (/^[1-9]\d{0,2}[.,]\d{3}$/.test(text)) value = null;
  else if (/^\d+[.,]\d+$/.test(text)) value = Number(text.replace(',', '.'));
  else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) value = Number(text.replace(/\./g, '').replace(',', '.'));
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) value = Number(text.replace(/,/g, ''));
  return value === null ? null : negative ? -value : value;
}

function lex(message) {
  const tokens = [];
  const pattern = /(\d+(?:[/-]\d+)+)|((?:(?<=^|[\s(=<>])-)?\d+(?:[.,]\d+)*)(\s*%)?|(>=|<=|>|<|=)|([a-z0-9ñ_]+)|([$€£¥%+*&#@|\\^~-](?=\S)|[$€£¥%+*&#@|\\^~])/g;
  let end = 0;
  for (const match of fold(message).matchAll(pattern)) {
    const [raw, range, number, percent, operator, word] = match;
    const comma = fold(message).slice(end, match.index).includes(',');
    const count = tokens.length;
    end = match.index + raw.length;
    if (range) tokens.push({ raw, stem: raw, kind: 'bad' });
    else if (number !== undefined) {
      const value = parseNumberToken(number);
      const attached = /[a-zñ_]/.test(fold(message)[match.index + raw.length] || '');
      tokens.push({ raw: number, stem: number, kind: value === null || attached ? 'bad' : 'num', value, percent: !!percent });
    } else if (operator) tokens.push({ raw: operator, stem: operator, kind: 'op' });
    else if (word) tokens.push({ raw: word, stem: stem(word), kind: 'word' });
    else if (raw !== '-') tokens.push({ raw, stem: raw, kind: 'bad' });
    if (comma && tokens.length > count) tokens[count].comma = true;
  }
  return tokens;
}

const phraseOf = (value) => lex(String(value)).map((t) => t.stem);

function parseQuestion(message, table, options = {}) {
  const tokens = lex(message);
  const used = tokens.map(() => false);
  const refuse = (...unknown) => ({ status: 'unclear', unknown });
  const raw = (i) => tokens[i]?.raw;
  const free = (i) => i >= 0 && i < tokens.length && !used[i];
  const take = (at, length = 1) => { for (let i = at; i < at + length; i++) used[i] = true; };
  const is = (i, regex) => free(i) && regex.test(tokens[i].raw);
  const findAll = (phrase) => {
    const found = [];
    for (let i = 0; phrase.length && i + phrase.length <= tokens.length; i++) {
      if (phrase.every((p, j) => !used[i + j] && tokens[i + j].stem === p)) found.push({ at: i, length: phrase.length });
    }
    return found;
  };

  const columns = table.columns.map((column, index) => ({
    column, index, phrase: phraseOf(column.name), base: phraseOf(column.name.replace(/ \(\d+\)$/, '')),
  }));

  const textValues = [];
  for (const { column, index } of columns) {
    if (column.type !== 'text') continue;
    const distinct = new Map();
    for (const row of table.rows) {
      if (row[index] !== null && !distinct.has(fold(row[index]))) distinct.set(fold(row[index]), row[index]);
      if (distinct.size > 2000) break;
    }
    for (const value of distinct.values()) textValues.push({ column: column.name, value, phrase: phraseOf(value) });
  }

  for (const name of options.names || []) {
    const phrase = phraseOf(name);
    const key = phrase.join(' ');
    const collides = columns.some((c) => c.phrase.join(' ') === key) || textValues.some((v) => v.phrase.join(' ') === key)
      || phrase.some((p) => MONTHS.map(stem).includes(p) || /^(19|20)\d\d$/.test(p));
    for (const { at, length } of findAll(phrase)) {
      if (is(at + length, /^(csv|xlsx)$/)) take(at, length + 1);
      else if (raw(at - 1) === 'hoja' || !collides) take(at, length);
    }
  }

  const mentions = [];
  const mention = (entry, at, length) => {
    take(at, length);
    mentions.push({ column: entry.column, at, end: at + length, role: null });
  };
  for (const entry of [...columns].sort((a, b) => b.phrase.length - a.phrase.length)) {
    const twins = columns.filter((c) => c.base.join(' ') === entry.base.join(' '));
    for (const { at, length } of findAll(entry.base)) {
      if (twins.length > 1) return { status: 'ambiguous', options: twins.map((c) => c.column.name) };
      mention(entry, at, length);
    }
    for (const { at, length } of findAll(entry.phrase)) mention(entry, at, length);
  }
  const opWord = /^(suma|total|maximo|minimo|promedio|media|cuenta)/;
  for (let i = 0; i < tokens.length; i++) {
    if (!free(i) || tokens[i].kind !== 'word' || FILLER.has(tokens[i].raw) || tokens[i].stem.length < 3 || opWord.test(tokens[i].raw)) continue;
    const candidates = columns.filter((c) => c.phrase.length > 1 && c.phrase.includes(tokens[i].stem));
    if (candidates.length > 1) return { status: 'ambiguous', options: candidates.map((c) => c.column.name) };
    if (candidates.length === 1) mention(candidates[0], i, 1);
  }

  const mentionBefore = (position) => {
    let i = position - 1;
    while (i >= 0 && !used[i] && /^(de|del|con|que|es|=)$/.test(tokens[i].raw)) i -= 1;
    return mentions.find((m) => m.end === i + 1) || null;
  };

  let limit = null;
  let direction = null;
  let wantsGroup = false;
  for (let i = 0; i < tokens.length; i++) {
    const numberAt = (j) => free(j) && tokens[j].kind === 'num' && Number.isInteger(tokens[j].value) && tokens[j].value > 0;
    if (is(i, /^top$/) && numberAt(i + 1)) { limit = tokens[i + 1].value; take(i, 2); }
    else if (is(i, /^primer[oa]s?$/) && numberAt(i + 1)) { limit = tokens[i + 1].value; wantsGroup = true; take(i, 2); }
    else if (is(i, /^l[oa]s$/) && numberAt(i + 1) && /^(mayor|mas|menor|menos|mejor|peor)/.test(raw(i + 2) || '')) { limit = tokens[i + 1].value; take(i, 2); }
  }

  const comparisons = [];
  const comparators = [
    [['mayor', 'o', 'igual', 'a'], 'gte'], [['mayor', 'o', 'igual', 'que'], 'gte'], [['menor', 'o', 'igual', 'a'], 'lte'], [['menor', 'o', 'igual', 'que'], 'lte'],
    [['mayor', 'a'], 'gt'], [['mayor', 'que'], 'gt'], [['mayor', 'de'], 'gt'], [['mas', 'de'], 'gt'], [['superior', 'a'], 'gt'], [['por', 'encima', 'de'], 'gt'],
    [['menor', 'a'], 'lt'], [['menor', 'que'], 'lt'], [['menor', 'de'], 'lt'], [['menos', 'de'], 'lt'], [['inferior', 'a'], 'lt'], [['por', 'debajo', 'de'], 'lt'],
    [['>='], 'gte'], [['<='], 'lte'], [['>'], 'gt'], [['<'], 'lt'],
  ];
  const dateColumns = table.columns.filter((c) => c.type === 'date');
  const isYear = (i) => free(i) && /^(19|20)\d\d$/.test(tokens[i].raw);
  for (let i = 0; i < tokens.length; i++) {
    let found = null;
    if (is(i, /^entre$/) && tokens[i + 1]?.kind === 'num' && raw(i + 2) === 'y' && tokens[i + 3]?.kind === 'num' && free(i + 1) && free(i + 3)) {
      const adjacent = mentionBefore(i);
      const explicit = adjacent?.column.type === 'number' && raw(adjacent.at - 1) === 'con';
      if (dateColumns.length && isYear(i + 1) && isYear(i + 3) && !explicit) return refuse('entre dos años');
      if (tokens[i + 1].value > tokens[i + 3].value) return refuse('un rango invertido');
      found = { op: 'between', value: [tokens[i + 1].value, tokens[i + 3].value], length: 4, numbers: [i + 1, i + 3] };
    } else {
      for (const [words, op] of comparators) {
        const at = i + words.length;
        if (words.every((w, j) => free(i + j) && tokens[i + j].raw === w) && free(at) && tokens[at].kind === 'num') {
          found = { op, value: tokens[at].value, length: words.length + 1, numbers: [at] };
          break;
        }
      }
    }
    if (!found) continue;
    if (mentions.some((m) => m.at === i + found.length)) return refuse('una comparación con cantidad de cosas');
    comparisons.push({ ...found, at: i, end: i + found.length, adjacent: mentionBefore(i), percent: found.numbers.some((n) => tokens[n].percent) });
    take(i, found.length);
    i += found.length - 1;
  }
  for (let i = 1; i < comparisons.length; i++) {
    for (let j = comparisons[i - 1].end; j < comparisons[i].at; j++) if (is(j, /^y$/)) take(j);
  }

  const filters = [];
  const valueSpans = [];
  const phrases = new Map();
  for (const value of textValues) {
    const key = value.phrase.join(' ');
    if (!key) continue;
    if (!phrases.has(key)) phrases.set(key, { phrase: value.phrase, hits: [] });
    phrases.get(key).hits.push(value);
  }
  const addFilter = (chosen, at, length) => {
    take(at, length);
    const { column } = chosen[0];
    const values = chosen.map((h) => h.value);
    const existing = filters.find((f) => f.column === column);
    if (existing) existing.value.push(...values);
    else filters.push({ column, op: 'in', value: values });
    valueSpans.push({ at, end: at + length, column });
  };
  const operationLike = ({ phrase }) => phrase.every((p) => tokens.some((t) => t.stem === p && OPERATION_WORD_RE.test(t.raw)));
  const firstAt = ({ phrase }) => tokens.findIndex((t) => t.stem === phrase[0]);
  const ordered = [...phrases.values()].sort((a, b) => operationLike(a) - operationLike(b)
    || (operationLike(a) ? firstAt(a) - firstAt(b) : b.phrase.length - a.phrase.length));
  for (const entry of ordered) {
    const { phrase, hits } = entry;
    if (operationLike(entry)) {
      for (const { at, length } of findAll(phrase)) {
        const end = at + length;
        if (raw(at - 1) === 'de' && /^(mayor|menor) a (mayor|menor)$/.test(`${raw(at)} ${raw(at + 1)} ${raw(at + 2)}`)) continue;
        if (raw(at - 2) === 'a' && /^(mayor|menor)$/.test(raw(at - 3) || '')) continue;
        const before = /^(=|es)$/.test(raw(at - 1) || '') ? at - 1 : at;
        const owner = mentions.find((m) => m.end === before && hits.some((h) => h.column === m.column.name));
        let next = end;
        while (/^(de|del|el|la)$/.test(raw(next) || '')) next += 1;
        const measured = mentions.some((m) => m.at === next && m.column.type === 'number');
        const link = /^(y|o)$/.test(raw(at - 1) || '') ? at - 1 : tokens[at].comma ? at : null;
        const joined = link === null ? null
          : valueSpans.find((v) => v.end === link && hits.some((h) => h.column === v.column));
        const averaged = raw(at) === 'media' && mentions.some((m) => m.end === at && m.column.type === 'number');
        const doubtful = ((owner || (joined && link === at)) && measured)
          || (!owner && !joined && !measured && (/^(en|con|de|=)$/.test(raw(at - 1) || '') || averaged || /^(mensual|anual|diario)$/.test(raw(at))));
        if (doubtful) {
          if (!mentions.length && !tokens.some((t) => TABLE_WORDS.has(t.raw))) return { status: 'noIntent' };
          return { status: 'ambiguous', options: hits.map((h) => `${h.column} = ${h.value}`).concat('la operación') };
        }
        const column = owner?.column.name || joined?.column;
        if (!column) continue;
        if (owner) owner.role = 'filter';
        addFilter(hits.filter((h) => h.column === column), at, length);
      }
      continue;
    }
    const needsColumn = phrase.join('').length < 2 || (phrase.length === 1 && (FILLER.has(phrase[0]) || /^(a|o|y|e|no|si|por|sin)$/.test(phrase[0])));
    for (const { at, length } of findAll(phrase)) {
      const adjacent = mentionBefore(at);
      const near = hits.filter((h) => h.column === adjacent?.column.name);
      if (needsColumn && !near.length) continue;
      const chosen = near.length ? near : hits;
      if (new Set(chosen.map((h) => h.column)).size > 1) return { status: 'ambiguous', options: chosen.map((h) => `${h.column} = ${h.value}`) };
      if (near.length) adjacent.role = 'filter';
      addFilter(chosen, at, length);
    }
  }
  valueSpans.sort((a, b) => a.at - b.at);
  for (let i = 1; i < valueSpans.length; i++) {
    const [previous, next] = [valueSpans[i - 1], valueSpans[i]];
    let j = previous.end;
    while (free(j) && /^(en|de|del)$/.test(tokens[j].raw)) j += 1;
    if (j >= next.at || !free(j)) continue;
    if (tokens[j].raw === 'y' || (tokens[j].raw === 'o' && previous.column === next.column)) take(j);
  }

  const months = [];
  const years = [];
  if (dateColumns.length) {
    const monthAt = (i) => (free(i) ? MONTHS.indexOf(tokens[i].raw === 'setiembre' ? 'septiembre' : tokens[i].raw) + 1 : 0);
    const yearAt = (i) => (isYear(i) && !tokens[i].percent ? Number(tokens[i].raw) : 0);
    for (let i = 0; i < tokens.length; i++) {
      for (const [at, list] of [[monthAt, months], [yearAt, years]]) {
        const first = at(i);
        if (!first) continue;
        const joiner = raw(i + 1);
        const second = at(i + 2);
        const opener = raw(i - 1);
        const isRange = second && free(i + 1) && ((/^(a|hasta)$/.test(joiner) && /^(de|desde)$/.test(opener)) || (joiner === 'y' && opener === 'entre'));
        if (isRange) {
          if (second < first) return refuse('un rango invertido');
          for (let v = first; v <= second; v++) list.push(v);
          take(i - 1, 4);
          i += 2;
          break;
        }
        list.push(first);
        take(i);
        if (second && (joiner === 'y' || joiner === 'o') && free(i + 1)) take(i + 1);
        break;
      }
    }
    if (months.length > 1 && years.length > 0 && years.length + months.length > 2) return refuse('varios meses con años');
  }

  let dateBucket = null;
  for (let i = 0; i < tokens.length; i++) {
    if (is(i, /^(por|cada|segun)$/)) {
      const at = raw(i + 1) === 'cada' && free(i + 1) ? i + 2 : i + 1;
      if (is(at, /^(mes|meses|ano|anos|dia|dias|fecha)$/)) {
        dateBucket = /^mes/.test(raw(at)) ? 'month' : /^ano/.test(raw(at)) ? 'year' : 'day';
        take(i, at - i + 1);
        continue;
      }
      const target = mentions.find((m) => m.at === at && !m.role);
      if (target) {
        const sorting = target.column.type === 'number' && tokens.some((t) => /^orden/.test(t.raw));
        if (!sorting && !(limit && target.column.type === 'number')) target.role = 'group';
        else target.role = 'measure';
        take(i, at - i);
        if (is(i - 1, /^(agrupado|agrupada|agrupados|agrupadas|agrupa|agrupar|agrupame|desglosado|desglosada|desglose)$/)) take(i - 1);
      }
    } else if (is(i, /^(mensual|mensuales|anual|anuales|diario|diarios|diaria|diarias)$/)) {
      dateBucket = /^mens/.test(raw(i)) ? 'month' : /^anu/.test(raw(i)) ? 'year' : 'day';
      take(i);
    }
  }

  let sortDirection = null;
  for (let i = 0; i < tokens.length; i++) {
    if (!is(i, /^(ordena|ordenar|ordename|ordenado|ordenada|ordenados|ordenadas)$/)) continue;
    take(i);
    sortDirection = 'asc';
    for (let j = i + 1; j < tokens.length; j++) {
      if (is(j, /^descendente$/)) { sortDirection = 'desc'; take(j); }
      else if (is(j, /^ascendente$/)) take(j);
      else if (is(j, /^de$/) && raw(j + 2) === 'a' && /^(mayor|menor)$/.test(raw(j + 1)) && /^(mayor|menor)$/.test(raw(j + 3))) {
        sortDirection = raw(j + 1) === 'mayor' ? 'desc' : 'asc';
        take(j, 4);
      }
    }
  }

  const ops = new Set();
  const consume = (regex, op) => {
    let hit = false;
    for (let i = 0; i < tokens.length; i++) {
      if (is(i, regex)) { take(i); ops.add(op); hit = true; }
    }
    return hit;
  };
  if (limit) {
    const ranks = (i) => i + 1 >= tokens.length || /^(por|alto|alta|altos|altas|bajo|baja|bajos|bajas)$/.test(raw(i + 1)) || mentions.some((m) => m.at === i + 1);
    for (let i = 0; i < tokens.length; i++) {
      if (!ranks(i)) continue;
      if (is(i, /^(menor|menores|menos|peor|peores)$/)) { direction = 'asc'; take(i); }
      else if (is(i, /^(mayor|mayores|mejor|mejores|mas)$/)) { direction = direction || 'desc'; take(i); if (is(i + 1, /^(alto|alta|altos|altas|bajo|baja|bajos|bajas)$/)) { if (/^baj/.test(raw(i + 1))) direction = 'asc'; take(i + 1); } }
    }
    direction = direction || 'desc';
  }
  if (consume(/^(distint[oa]s|diferentes|unic[oa]s)$/, 'countDistinct')) {
    for (let i = 0; i < tokens.length; i++) if (is(i, /^(cuantos|cuantas|numero|cantidad)$/)) take(i);
  }
  consume(/^(promedio|media)$/, 'avg');
  consume(/^(suma|sumar|sumame|sumatoria|total|totales|totaliza|totalizar|acumulado)$/, 'sum');
  const counting = consume(/^(cuantos|cuantas|cuenta|contar|cuentame|conteo|cantidad|numero)$/, 'count');
  consume(/^cuanto$/, 'sum');
  if (!limit) {
    for (let i = 0; i < tokens.length; i++) {
      const highest = is(i, /^(maximo|maxima|maximos|maximas|mayor)$/) || (is(i, /^mas$/) && is(i + 1, /^(alto|alta)$/));
      const lowest = is(i, /^(minimo|minima|minimos|minimas|menor)$/) || (is(i, /^mas$/) && is(i + 1, /^(bajo|baja)$/));
      if (!highest && !lowest) continue;
      ops.add(highest ? 'max' : 'min');
      take(i, raw(i) === 'mas' ? 2 : 1);
    }
  }

  const hasIntent = !!(ops.size || limit || sortDirection || comparisons.length || dateBucket || mentions.some((m) => m.role === 'group'));
  const recognized = mentions.length > 0 || tokens.some((t) => TABLE_WORDS.has(t.raw));
  if (!hasIntent || !recognized) return { status: 'noIntent' };
  if (counting && !tokens.some((t) => /^(filas?|registros?)$/.test(t.raw)) && !mentions.some((m) => !m.role)) return refuse('qué contar');

  const unknown = tokens.filter((t, i) => !used[i] && !(t.kind === 'word' && FILLER.has(t.raw))).map((t) => t.raw);
  if (unknown.length) return refuse(...unknown);
  if (ops.size > 1) return refuse('dos operaciones a la vez');
  const op = [...ops][0] || null;

  const groups = mentions.filter((m) => m.role === 'group');
  const groupNames = new Set(groups.map((m) => m.column.name));
  if (groupNames.size > 1 || (groupNames.size && dateBucket)) return refuse('agrupar por dos columnas');
  let groupBy = [...groupNames][0] || null;
  if (groups.length && groups[0].column.type === 'number' && !/^(ano|anos|mes|meses)$/.test(fold(groupBy))) return refuse(`agrupar por «${groupBy}»`);

  if (dateBucket || months.length || years.length) {
    const named = [...new Set(mentions.filter((m) => m.column.type === 'date').map((m) => m.column))];
    const dateColumn = named.length === 1 ? named[0] : dateColumns.length === 1 ? dateColumns[0] : null;
    if (!dateColumn) return dateColumns.length ? { status: 'ambiguous', options: dateColumns.map((c) => c.name) } : refuse('fecha');
    for (const m of mentions) if (m.column === dateColumn && !m.role) m.role = 'date';
    if (years.length) filters.push({ column: dateColumn.name, op: 'year', value: years });
    if (months.length) filters.push({ column: dateColumn.name, op: 'month', value: months });
    if (dateBucket) {
      if (op === 'avg') return refuse('promedio por periodo');
      groupBy = dateColumn.name;
    }
  }

  for (const comparison of comparisons) {
    let target = comparison.adjacent;
    if (!target) {
      const candidates = mentions.filter((m) => m.column.type === 'number' && m.role !== 'group');
      if (new Set(candidates.map((m) => m.column.name)).size !== 1) return { status: 'ambiguous', options: table.columns.filter((c) => c.type === 'number').map((c) => c.name) };
      [target] = candidates;
    } else {
      const others = mentions.filter((m) => m !== target && m.column.type === 'number' && !m.role);
      const sharesMeasure = others.length === 0;
      target.role = sharesMeasure && op !== 'count' ? 'measure' : 'filter';
    }
    if (target.column.type !== 'number') return refuse(`comparar «${target.column.name}»`);
    if (comparison.percent && !target.column.percent) return refuse('%');
    const bounds = [].concat(comparison.value);
    if (target.column.percent && !comparison.percent && bounds.some((v) => v !== 0 && Math.abs(v) < 1)) {
      return refuse('un decimal sin % en una columna de porcentajes (¿0,05 % o 5 %?)');
    }
    filters.push({ column: target.column.name, op: comparison.op, value: comparison.value });
  }

  const pending = () => mentions.filter((m) => !m.role);
  const numeric = () => [...new Set(mentions.filter((m) => m.column.type === 'number' && (!m.role || m.role === 'measure')).map((m) => m.column.name))];
  const askNumeric = () => ({ status: 'ambiguous', options: table.columns.filter((c) => c.type === 'number').map((c) => c.name) });

  if (limit && !groupBy) {
    const label = pending().find((m) => m.column.type === 'text');
    if (label) { label.role = 'group'; groupBy = label.column.name; }
  }
  if (wantsGroup && !groupBy) return refuse('«primeros» sin «por columna»');

  const metrics = [];
  let sort = null;
  if (op === 'count') {
    metrics.push({ op: 'count' });
  } else if (op === 'countDistinct') {
    const targets = [...new Set(pending().map((m) => m.column.name))];
    if (targets.length !== 1) return { status: 'ambiguous', options: table.columns.map((c) => c.name) };
    metrics.push({ op, column: targets[0] });
    for (const m of pending()) m.role = 'measure';
  } else if (op || groupBy) {
    const measured = numeric();
    if (measured.length !== 1) return askNumeric();
    metrics.push({ op: op || 'sum', column: measured[0] });
    for (const m of pending()) if (m.column.name === measured[0]) m.role = 'measure';
  }

  if (limit) {
    if (!metrics.length) {
      const measured = numeric();
      if (measured.length !== 1) return askNumeric();
      sort = { column: measured[0], dir: direction };
      for (const m of pending()) if (m.column.name === measured[0]) m.role = 'measure';
    } else {
      if (!groupBy) return refuse('un «top» sin columna por la que agrupar');
      sort = { by: 'metric', dir: direction };
    }
  } else if (sortDirection) {
    const measured = numeric();
    if (metrics.length) sort = { by: 'metric', dir: sortDirection };
    else if (measured.length === 1) sort = { column: measured[0], dir: sortDirection };
    else return askNumeric();
    for (const m of pending()) if (m.column.name === sort.column) m.role = 'measure';
  }

  if (!metrics.length) {
    const filtered = new Set(filters.map((f) => f.column));
    for (const m of pending()) if (filtered.has(m.column.name)) m.role = 'filter';
  }
  const loose = pending();
  if (loose.length) return refuse(...loose.map((m) => m.column.name));

  const plan = { filters, groupBy, dateBucket, metrics };
  if (limit) plan.limit = limit;
  if (sort) plan.sort = sort;
  return { status: 'ok', plan };
}

module.exports = { parseQuestion, hasCalcIntent, lex, stem, MONTHS };
