'use strict';

const OPS = new Set(['sum', 'avg', 'min', 'max', 'count', 'countDistinct']);
const NUMERIC_OPS = new Set(['sum', 'avg', 'min', 'max']);
const BUCKETS = { day: 10, month: 7, year: 4 };
const LABELS = { sum: 'Suma', avg: 'Promedio', min: 'Mínimo', max: 'Máximo', count: 'Filas', countDistinct: 'Distintos' };
const MAX_RESULT_ROWS = 200;

const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

const fold = (v) => String(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

function planError(message) {
  const error = new Error(message);
  error.code = 'TABLE_PLAN';
  return error;
}

function columnIndex(table, name) {
  const index = table.columns.findIndex((c) => c.name === name);
  if (index === -1) throw planError(`No existe la columna «${name}»`);
  return index;
}

function sumExact(values) {
  let decimals = 0;
  for (const v of values) {
    const text = String(v);
    const dot = text.indexOf('.');
    if (dot !== -1 && !text.includes('e')) decimals = Math.max(decimals, Math.min(6, text.length - dot - 1));
  }
  const scale = 10 ** decimals;
  let total = 0;
  for (const v of values) total += Math.round(v * scale);
  return Number.isSafeInteger(total) ? total / scale : values.reduce((a, b) => a + b, 0);
}

function compute(op, values) {
  if (op === 'count') return values.length;
  const present = values.filter((v) => v !== null);
  if (op === 'countDistinct') return new Set(present.map(fold)).size;
  if (!present.length) return null;
  if (op === 'sum') return sumExact(present);
  if (op === 'avg') return sumExact(present) / present.length;
  return present.reduce((a, b) => (op === 'min' ? Math.min(a, b) : Math.max(a, b)));
}

function matches(filter, value, type) {
  if (value === null) return false;
  switch (filter.op) {
    case 'in': return filter.value.some((v) => fold(v) === fold(value));
    case 'gt': return value > filter.value;
    case 'gte': return value >= filter.value;
    case 'lt': return value < filter.value;
    case 'lte': return value <= filter.value;
    case 'between': return value >= filter.value[0] && value <= filter.value[1];
    case 'year': return type === 'date' && filter.value.includes(Number(value.slice(0, 4)));
    case 'month': return type === 'date' && filter.value.includes(Number(value.slice(5, 7)));
    default: throw planError(`Filtro no soportado: ${filter.op}`);
  }
}

function compareValues(a, b) {
  if (a === null) return b === null ? 0 : 1;
  if (b === null) return -1;
  return typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a), String(b));
}

function assertSafe(table, plan) {
  if (table.unsafe) throw planError(`No es seguro calcular: ${table.unsafe}`);
  const involved = [plan.groupBy, plan.sort?.column, ...(plan.filters || []).map((f) => f.column), ...(plan.metrics || []).map((m) => m.column)];
  for (const column of table.columns) {
    if (column.unsafe && involved.includes(column.name)) throw planError(`No es seguro calcular con «${column.name}»: ${column.unsafe}`);
  }
}

function run(table, plan) {
  assertSafe(table, plan);
  const filters = (plan.filters || []).map((f) => ({ ...f, index: columnIndex(table, f.column) }));
  const rows = table.rows.filter((row) => filters.every((f) => matches(f, row[f.index], table.columns[f.index].type)));
  const metrics = (plan.metrics || []).map((metric) => {
    if (!OPS.has(metric.op)) throw planError(`Operación no soportada: ${metric.op}`);
    if (metric.op === 'count') return { ...metric, index: -1, label: LABELS.count };
    const index = columnIndex(table, metric.column);
    const column = table.columns[index];
    if (NUMERIC_OPS.has(metric.op)) {
      if (column.type !== 'number') throw planError(`«${column.name}» no es una columna numérica`);
      if (column.mixedCurrency) throw planError(`«${column.name}» mezcla monedas (${column.mixedCurrency.join(', ')}); no se pueden sumar`);
    }
    return { ...metric, index, label: `${LABELS[metric.op]} de ${column.name}` };
  });
  const measure = (subset) => metrics.map((m) => compute(m.op, m.index === -1 ? subset : subset.map((r) => r[m.index])));
  const metricColumns = metrics.map((m) => ({ label: m.label, type: 'number' }));

  let columns;
  let result;
  if (plan.groupBy) {
    const index = columnIndex(table, plan.groupBy);
    const length = table.columns[index].type === 'date' ? BUCKETS[plan.dateBucket || 'day'] : 0;
    const groups = new Map();
    for (const row of rows) {
      const raw = row[index];
      const value = raw !== null && length ? raw.slice(0, length) : raw;
      const key = value === null ? '' : fold(value);
      if (!groups.has(key)) groups.set(key, { label: value ?? '(vacío)', rows: [] });
      groups.get(key).rows.push(row);
    }
    columns = [{ label: table.columns[index].name, type: table.columns[index].type }, ...metricColumns];
    result = [...groups.values()].map((g) => [g.label, ...measure(g.rows)]);
  } else if (metrics.length) {
    columns = metricColumns;
    result = [measure(rows)];
  } else {
    columns = table.columns.map((c) => ({ label: c.name, type: c.type }));
    result = rows.slice();
  }

  if (plan.sort) {
    const at = plan.sort.column !== undefined ? columns.findIndex((c) => c.label === plan.sort.column)
      : plan.sort.by === 'metric' ? columns.length - metricColumns.length : 0;
    if (at < 0) throw planError('No se puede ordenar por esa columna');
    const sign = plan.sort.dir === 'desc' ? -1 : 1;
    result.sort((a, b) => (a[at] === null || b[at] === null ? compareValues(a[at], b[at]) : sign * compareValues(a[at], b[at])));
  } else if (plan.groupBy) {
    result.sort((a, b) => compareValues(a[0], b[0]));
  }

  const percent = new Set(table.columns.filter((c) => c.percent && !c.name.includes('%')).map((c) => c.name));
  const sources = plan.groupBy || metrics.length
    ? [...(plan.groupBy ? [null] : []), ...metrics.map((m) => (NUMERIC_OPS.has(m.op) ? m.column : null))]
    : table.columns.map((c) => c.name);
  columns = columns.map((c, i) => (percent.has(sources[i]) ? { ...c, label: `${c.label} (%)` } : c));

  const totalResultRows = result.length;
  const limit = Math.min(plan.limit || MAX_RESULT_ROWS, MAX_RESULT_ROWS);
  const sortedAt = plan.limit && plan.sort ? columns.length - 1 : -1;
  const tiesCut = sortedAt >= 0 && result.length > limit && result[limit - 1][sortedAt] === result[limit][sortedAt];
  return { tiesCut, columns, rows: result.slice(0, limit), totalResultRows, rowsUsed: rows.length, rowsTotal: table.rows.length };
}

module.exports = { run, fold, LABELS, MAX_RESULT_ROWS };
