'use strict';

const { MAX_ROWS, HEADER_SCAN_ROWS, TableLimitError } = require('./table.reader');

const TYPE_THRESHOLD = 0.9;
const TOTAL_ROW_RE = /^(sub)?total(es)?(\s+general)?\s*:?$|^(sub)?total(es)?\s+(general\b|de\b|:)/i;
const CURRENCY_RE = /(US\$|S\/\.?|MX\$|R\$|[$€£¥]|\b(?:USD|EUR|PEN|MXN|COP|ARS|CLP|GBP)\b)/i;
const NUMBER_RE = /^[+-]?\d{1,3}([.,' ]\d{3})*([.,]\d+)?$|^[+-]?\d*([.,]\d+)?$/;
const DATE_RE = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/;

const isEmpty = (v) => v === null || v === undefined || v === '';
const isMerge = (v) => typeof v === 'object' && v !== null && v.merged !== undefined;

function findHeaderRow(rows) {
  const limit = Math.min(rows.length, HEADER_SCAN_ROWS);
  const width = Math.max(0, ...rows.slice(0, limit * 2).map((r) => r.filter((v) => !isEmpty(v)).length));
  for (let i = 0; i < limit; i++) {
    const filled = rows[i].filter((v) => !isEmpty(v) && !isMerge(v));
    if (filled.length < Math.max(1, Math.ceil(width * 0.6))) continue;
    const labels = filled.filter((v) => typeof v === 'string' && !/^[+-]?[\d.,\s]+$/.test(v));
    if (labels.length >= Math.ceil(filled.length * 0.7)) return i;
  }
  return 0;
}

function uniqueNames(header) {
  const used = new Set();
  return header.map((value, i) => {
    const base = isEmpty(value) || typeof value === 'object' ? `Columna ${i + 1}` : String(value).replace(/\s+/g, ' ').trim();
    let name = base;
    let n = 2;
    while (used.has(name.toLowerCase())) name = `${base} (${n++})`;
    used.add(name.toLowerCase());
    return name;
  });
}

function splitNumberText(raw) {
  let text = String(raw).replace(/\u00a0|\u202f/g, ' ').replace(/\u2212/g, '-').trim();
  const currency = text.match(CURRENCY_RE)?.[1].toUpperCase().replace('S/.', 'S/') || null;
  text = text.replace(CURRENCY_RE, '').trim();
  const negative = /^\(.*\)$/.test(text);
  if (negative) text = text.slice(1, -1).trim();
  if (negative && /^[+-]/.test(text)) return null;
  const percent = text.endsWith('%');
  text = text.replace(/%$/, '').replace(/^([+-])\s+/, '$1').trim();
  if (!text || !NUMBER_RE.test(text) || /^[+-]?0\d/.test(text)) return null;
  return { text, currency, negative, percent };
}

function detectDecimalMark(parts) {
  let commaDecimal = 0;
  let dotDecimal = 0;
  let ambiguous = 0;
  for (const { text } of parts) {
    const commas = (text.match(/,/g) || []).length;
    const dots = (text.match(/\./g) || []).length;
    if (commas && dots) {
      if (text.lastIndexOf(',') > text.lastIndexOf('.')) commaDecimal++; else dotDecimal++;
    } else if (commas > 1) dotDecimal++;
    else if (dots > 1) commaDecimal++;
    else if (commas || dots) {
      if (/^[+-]?[1-9]\d{0,2}[.,]\d{3}$/.test(text)) ambiguous++;
      else if (commas) commaDecimal++;
      else dotDecimal++;
    }
  }
  if (commaDecimal && dotDecimal) return { mark: ',', unsafe: 'mezcla formatos de número' };
  if (commaDecimal) return { mark: ',' };
  if (dotDecimal) return { mark: '.' };
  return ambiguous ? { mark: ',', unsafe: 'no se sabe si el punto o la coma son decimales' } : { mark: '.' };
}

const STRICT_NUMBER = {
  ',': /^[+-]?((\d{1,3}(\.\d{3})+|\d{1,3}( \d{3})+|\d{1,3}('\d{3})+|\d+)(,\d+)?|,\d+)$/,
  '.': /^[+-]?((\d{1,3}(,\d{3})+|\d{1,3}( \d{3})+|\d{1,3}('\d{3})+|\d+)(\.\d+)?|\.\d+)$/,
};

function toNumber({ text, negative }, mark) {
  if (!STRICT_NUMBER[mark].test(text)) return null;
  const thousands = mark === ',' ? /[.' ]/g : /[,' ]/g;
  const value = Number(text.replace(thousands, '').replace(mark, '.'));
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}

function validDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

function detectDateOrder(matches) {
  let dayFirst = false;
  let monthFirst = false;
  for (const m of matches) {
    if (m[1].length === 4) continue;
    if (Number(m[1]) > 12) dayFirst = true;
    if (Number(m[2]) > 12) monthFirst = true;
  }
  const hasShort = matches.some((m) => m[1].length !== 4);
  return { monthFirst: monthFirst && !dayFirst, ambiguous: hasShort && dayFirst === monthFirst };
}

function toDate(match, monthFirst) {
  const [, a, b, c] = match;
  if (a.length === 4) return validDate(Number(a), Number(b), Number(c));
  if (c.length !== 4 && c.length !== 2) return null;
  const year = c.length === 2 ? 2000 + Number(c) : Number(c);
  return validDate(year, Number(monthFirst ? a : b), Number(monthFirst ? b : a));
}

function typeColumn(name, values) {
  const filled = values.filter((v) => !isEmpty(v));
  const column = { name, type: 'text' };
  const asText = () => ({
    column,
    values: values.map((v) => (isEmpty(v) ? null : String(v?.date ?? v?.number ?? v).trim())),
  });
  if (!filled.length) return asText();

  const formatted = (v) => typeof v === 'object' && v !== null && v.number !== undefined;
  const parts = values.map((v) => (typeof v === 'string' ? splitNumberText(v) : null));
  const parsedParts = parts.filter(Boolean);
  const numeric = filled.filter((v) => typeof v === 'number' || formatted(v)).length + parsedParts.length;
  if (numeric / filled.length >= TYPE_THRESHOLD) {
    const { mark, unsafe } = detectDecimalMark(parsedParts);
    const units = filled.filter(formatted).map((v) => v.unit);
    const currencies = new Set([...parsedParts.map((p) => p.currency), ...units.filter((u) => u !== '%')].filter(Boolean));
    const textPercents = parsedParts.filter((p) => p.percent).length;
    const cellPercents = units.filter((u) => u === '%').length;
    const converted = values.map((v, i) => {
      if (typeof v === 'number') return v;
      if (formatted(v)) return v.unit === '%' ? Number((v.number * 100).toPrecision(15)) : v.number;
      return parts[i] ? toNumber(parts[i], mark) : null;
    });
    column.type = 'number';
    column.invalid = filled.length - numeric;
    if (currencies.size > 1) column.mixedCurrency = [...currencies];
    else if (currencies.size === 1) column.currency = [...currencies][0];
    if (textPercents || cellPercents) column.percent = true;
    const rejected = values.some((v, i) => parts[i] && converted[i] === null);
    if (unsafe) column.unsafe = unsafe;
    else if (rejected) column.unsafe = 'tiene números escritos de forma irregular';
    else if (column.percent && textPercents + cellPercents !== numeric) column.unsafe = 'mezcla porcentajes y números';
    return { column, values: converted };
  }

  const matches = values.map((v) => (typeof v === 'string' ? v.match(DATE_RE) : null));
  const dates = filled.filter((v) => typeof v === 'object' && v.date).length + matches.filter(Boolean).length;
  if (dates / filled.length >= TYPE_THRESHOLD) {
    const { monthFirst, ambiguous } = detectDateOrder(matches.filter(Boolean));
    const parsed = values.map((v, i) => {
      if (v && typeof v === 'object') return v.date || null;
      return matches[i] ? toDate(matches[i], monthFirst) : null;
    });
    column.type = 'date';
    column.invalid = filled.length - parsed.filter(Boolean).length;
    if (ambiguous) column.ambiguousDate = true;
    return { column, values: parsed };
  }

  return asText();
}

const textCells = (row) => row
  .filter((v) => typeof v === 'string' && v.trim())
  .map((v) => v.trim())
  .filter((v) => !splitNumberText(v) && !DATE_RE.test(v));

const hasDate = (row) => row.some((v) => v?.date !== undefined || (typeof v === 'string' && DATE_RE.test(v.trim())));

function totalRow(row) {
  const texts = textCells(row);
  if (!texts.length) return null;
  const subtotal = texts.find((t) => /^sub\s?total/i.test(t));
  if (subtotal) return { label: subtotal, sure: true };
  const exact = texts.find((t) => TOTAL_ROW_RE.test(t));
  if (exact) return { label: exact, sure: texts.length === 1, verifiable: false };
  const alone = texts.length === 1 && !hasDate(row);
  if (/^(gran total|total(es)?|suma)\b/i.test(texts[0])) return { label: texts[0], sure: false, verifiable: alone };
  const trailing = texts.find((t) => /\btotal(es)?\s*:?$/i.test(t));
  return trailing && alone ? { label: trailing, sure: false, verifiable: true } : null;
}

function runningSums(columns) {
  const totals = columns.map(() => 0);
  let count = 0;
  return {
    add(row) {
      count += 1;
      columns.forEach((column, c) => { if (column.type === 'number') totals[c] += row[c] ?? 0; });
    },
    compare(row, least) {
      const result = { all: false, some: false };
      if (count < least) return result;
      let checked = 0;
      let matched = 0;
      columns.forEach((column, c) => {
        if (column.type !== 'number' || row[c] === null) return;
        checked += 1;
        if (Math.abs(totals[c] - row[c]) >= 0.005) return;
        matched += 1;
        if (row[c] !== 0) result.some = true;
      });
      result.all = checked > 0 && matched === checked;
      return result;
    },
  };
}

function addsUp(columns, rows, at, from) {
  if (at - from < 2) return false;
  let checked = 0;
  for (let c = 0; c < columns.length; c++) {
    if (columns[c].type !== 'number' || rows[at][c] === null) continue;
    const sum = rows.slice(from, at).reduce((total, row) => total + (row[c] ?? 0), 0);
    if (Math.abs(sum - rows[at][c]) >= 0.005) return false;
    checked += 1;
  }
  return checked > 0;
}

function unlabeledTotal(body, columns, rows) {
  const last = body.length - 1;
  if (last < 2 || textCells(body[last]).length || hasDate(body[last])) return false;
  if (!body[last].some((v, c) => !isEmpty(v) && columns[c]?.type === 'number')) return false;
  const usuallyFilled = columns.some((column, c) => column.type !== 'number' && isEmpty(body[last][c])
    && body.slice(0, last).filter((row) => !isEmpty(row[c])).length >= last * TYPE_THRESHOLD);
  return usuallyFilled || addsUp(columns, rows, last, 0);
}

function buildTable(sheet) {
  if (!sheet.rows.length) return null;
  const headerIndex = findHeaderRow(sheet.rows);
  const header = sheet.rows[headerIndex];
  let body = sheet.rows.slice(headerIndex + 1);

  const excludedLabels = [];
  const boundaries = new Set();
  const kept = [];
  const plain = body.filter((row) => !totalRow(row));
  const usual = header.map((name, c) => !isEmpty(name)
    && plain.filter((row) => !isEmpty(row[c])).length >= plain.length * TYPE_THRESHOLD);
  const dataLike = (row, label) => String(row.find((v) => !isEmpty(v))).trim() !== label
    && !usual.some((filled, c) => filled && isEmpty(row[c]));
  for (const row of body) {
    const total = totalRow(row);
    if (total?.sure && !dataLike(row, total.label)) {
      excludedLabels.push(total.label);
      boundaries.add(kept.length);
    } else kept.push(row);
  }
  body = kept;
  const headerWidth = header.reduce((last, v, i) => (isEmpty(v) ? last : i + 1), 0);
  let unsafe = null;
  if (sheet.delimiter && body.some((row) => row.some((v, i) => i >= headerWidth && !isEmpty(v)))) {
    unsafe = 'hay filas con más columnas que el encabezado';
  } else if ([header, body[0] || []].some((row) => row.some((v) => isMerge(v) && !v.number))) {
    unsafe = 'el encabezado ocupa varias filas';
  }
  if (body.length > MAX_ROWS) throw new TableLimitError(`La hoja «${sheet.name}» tiene más de ${MAX_ROWS} filas`);
  if (!body.length) return null;

  const width = Math.max(header.length, ...body.map((r) => r.length));
  const names = uniqueNames(Array.from({ length: width }, (_, i) => header[i] ?? null));
  const typed = names.map((name, i) => {
    const values = body.map((r) => r[i] ?? null);
    const result = typeColumn(name, values.map((v) => (isMerge(v) ? v.merged : v)));
    if (values.some((v) => v?.number && isMerge(v))) result.column.unsafe = 'tiene cifras en celdas combinadas';
    return result;
  });
  const keep = typed
    .map((_, i) => i)
    .filter((i) => !isEmpty(header[i]) || typed[i].values.some((v) => v !== null));

  const columns = typed.map((t) => t.column);
  const values = body.map((_, r) => typed.map((t) => t.values[r]));
  const drop = new Set();
  const countedLabels = [];
  let block = runningSums(columns);
  const whole = runningSums(columns);
  body.forEach((row, r) => {
    if (boundaries.has(r)) block = runningSums(columns);
    const total = totalRow(row);
    if (total) {
      const least = drop.size || boundaries.size ? 1 : 2;
      const inBlock = block.compare(values[r], least);
      const inWhole = whole.compare(values[r], 2);
      if (dataLike(row, total.label)) {
        if (inBlock.some || inWhole.some) unsafe = unsafe || `no se sabe si la fila «${total.label}» es un total o un dato`;
        else countedLabels.push(total.label);
      } else if (total.verifiable && (inBlock.all || inWhole.all)) {
        drop.add(r);
        excludedLabels.push(total.label);
        block = runningSums(columns);
        return;
      } else {
        unsafe = unsafe || `la fila «${total.label}» puede ser un total`;
      }
    }
    block.add(values[r]);
    whole.add(values[r]);
  });
  if (!unsafe && unlabeledTotal(body, columns, values)) unsafe = 'la última fila parece un total sin rótulo';

  return {
    sheet: sheet.name,
    columns: keep.map((i) => columns[i]),
    rows: values.filter((_, r) => !drop.has(r)).map((row) => keep.map((i) => row[i])),
    excludedTotals: excludedLabels.length,
    excludedLabels,
    countedLabels,
    missingFormulas: sheet.missingFormulas || 0,
    errorCells: sheet.errorCells || 0,
    unsafe,
  };
}

module.exports = { buildTable, findHeaderRow, detectDecimalMark, splitNumberText };
