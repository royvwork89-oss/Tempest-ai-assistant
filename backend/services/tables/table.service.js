'use strict';

const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const engine = require('./table.engine');
const store = require('./table.store');
const { parseQuestion, hasCalcIntent, lex, MONTHS } = require('./question.parser');

const TABLE_EXTENSIONS = new Set(['.xlsx', '.csv']);
const READ_TIMEOUT_MS = 20000;
const MAX_TEXT_ROWS = 50;
const TYPE_NAMES = { number: 'número', date: 'fecha', text: 'texto' };

const isTableFile = (file) => TABLE_EXTENSIONS.has(path.extname(file?.originalname || '').toLowerCase());

function readFile(file, { timeoutMs = READ_TIMEOUT_MS } = {}) {
  const ext = path.extname(file.originalname).toLowerCase();
  return new Promise((resolve) => {
    const worker = new Worker(path.join(__dirname, 'reader.worker.js'), {
      workerData: { filePath: file.path, ext },
      resourceLimits: { maxOldGenerationSizeMb: 768 },
    });
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker.terminate();
      resolve(result);
    };
    const timer = setTimeout(() => finish({ error: 'El archivo tardó demasiado en leerse', code: 'TABLE_LIMIT' }), timeoutMs);
    worker.once('message', finish);
    worker.once('error', (err) => finish({ error: err.message, code: err.code || null }));
    worker.once('exit', () => finish({ error: 'La lectura del archivo se interrumpió', code: null }));
  });
}

function formatNumber(value) {
  const digits = value !== 0 && Math.abs(value) < 1 ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: 2 };
  return new Intl.NumberFormat('es-ES', { ...digits, useGrouping: 'always' }).format(value);
}

const formatExact = (value) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: 10, useGrouping: 'always' }).format(value);

function formatCell(value) {
  if (value === null || value === undefined) return '—';
  return typeof value === 'number' ? formatNumber(value) : String(value);
}

function buildNotices(table, plan, result) {
  const notices = [`Filas usadas: ${result.rowsUsed} de ${result.rowsTotal}.`];
  if (table.excludedTotals) {
    const labels = (table.excludedLabels || []).slice(0, 5).map((l) => `«${l}»`).join(', ');
    notices.push(`Se excluyeron ${table.excludedTotals} filas de total o subtotal del archivo: ${labels}.`);
  }
  if (table.countedLabels?.length) {
    const labels = [...new Set(table.countedLabels)].slice(0, 5).map((l) => `«${l}»`).join(', ');
    notices.push(`${table.countedLabels.length} filas con ${labels} se contaron como datos, no como totales.`);
  }
  if (table.missingFormulas) notices.push(`${table.missingFormulas} fórmulas no tienen valor guardado y cuentan como vacías.`);
  const involved = new Set([plan.groupBy, ...plan.filters.map((f) => f.column), ...plan.metrics.map((m) => m.column), plan.sort?.column]);
  if (table.errorCells) notices.push(`${table.errorCells} celdas con error en la hoja cuentan como vacías.`);
  if (result.tiesCut) notices.push('Hay empates en el último puesto: se muestran solo algunos.');
  for (const name of new Set([plan.groupBy, ...plan.filters.map((f) => f.column)])) {
    const index = table.columns.findIndex((c) => c.name === name && c.type === 'text');
    const blank = index < 0 ? 0 : table.rows.filter((row) => row[index] === null).length;
    if (blank) notices.push(`${blank} filas sin valor en «${name}».`);
  }
  for (const column of table.columns.filter((c) => involved.has(c.name))) {
    if (column.percent && plan.metrics.some((m) => m.column === column.name && (m.op === 'sum' || m.op === 'avg'))) {
      notices.push(`Cálculo simple de los porcentajes de «${column.name}», sin ponderar.`);
    }
    if (column.invalid) {
      const grouped = column.name === plan.groupBy && !plan.filters.some((f) => f.column === column.name) && !plan.metrics.some((m) => m.column === column.name);
      notices.push(`${column.invalid} celdas de «${column.name}» no se pudieron leer y ${grouped ? 'se agrupan en «(vacío)»' : 'no se contaron'}.`);
    }
    if (column.ambiguousDate) notices.push(`En «${column.name}» las fechas se leyeron como día/mes/año.`);
  }
  if (result.totalResultRows > result.rows.length && !plan.limit) {
    notices.push(`Se muestran ${result.rows.length} de ${result.totalResultRows} filas del resultado.`);
  }
  return notices;
}

function describePlan(plan, table) {
  const unit = (name) => (table.columns.find((c) => c.name === name)?.percent ? ' %' : '');
  const parts = plan.metrics.length
    ? plan.metrics.map((m) => (m.op === 'count' ? 'conteo de filas' : `${engine.LABELS[m.op].toLowerCase()} de ${m.column}`))
    : ['lista de filas'];
  if (plan.groupBy) parts.push(`por ${plan.dateBucket ? { day: 'día', month: 'mes', year: 'año' }[plan.dateBucket] : plan.groupBy}`);
  const signs = { gt: '>', lt: '<', gte: '≥', lte: '≤' };
  for (const f of plan.filters) {
    if (f.op === 'month') parts.push(`en ${f.value.map((m) => MONTHS[m - 1]).join(' y ')}`);
    else if (f.op === 'year') parts.push(`del año ${f.value.join(' y ')}`);
    else if (f.op === 'between') parts.push(`con ${f.column} entre ${formatExact(f.value[0])} y ${formatExact(f.value[1])}${unit(f.column)}`);
    else if (f.op === 'in') parts.push(`con ${f.column} = ${f.value.join(' o ')}`);
    else parts.push(`con ${f.column} ${signs[f.op]} ${formatExact(f.value)}${unit(f.column)}`);
  }
  if (plan.limit) parts.push(`(primeros ${plan.limit})`);
  return parts.join(' ');
}

function toText(analysis) {
  const header = analysis.columns.map((c) => c.label).join(' | ');
  const lines = analysis.rows.slice(0, MAX_TEXT_ROWS).map((row) => row.map(formatCell).join(' | '));
  if (analysis.rows.length > MAX_TEXT_ROWS) lines.push(`… ${analysis.rows.length - MAX_TEXT_ROWS} filas más`);
  return [
    `Calculado por Tempest sobre «${analysis.source.name}»${analysis.source.sheet === 'CSV' ? '' : `, hoja «${analysis.source.sheet}»`}: ${analysis.understood}.`,
    analysis.rows.length ? [header, ...lines].join('\n') : 'Ninguna fila cumple esas condiciones.',
    analysis.notices.join('\n'),
  ].join('\n\n');
}

function helpText(source, table, reason) {
  const columns = table.columns.map((c) => `- ${c.name} (${TYPE_NAMES[c.type]})`).join('\n');
  const number = table.columns.find((c) => c.type === 'number');
  const group = table.columns.find((c) => c.type === 'text');
  const example = number && group ? `\n\nPor ejemplo: «suma de ${number.name} por ${group.name}».` : '';
  return `${reason}\n\nColumnas de «${source.name}»:\n${columns}${example}`;
}

function pickSheet(tables, message) {
  if (tables.length === 1) return tables[0];
  const stems = ` ${lex(message).map((t) => t.stem).join(' ')} `;
  const named = tables.filter((t) => stems.includes(` ${lex(t.sheet).map((x) => x.stem).join(' ')} `));
  return named.length === 1 ? named[0] : null;
}

function readErrorTurn(message, errors) {
  return errors.length && hasCalcIntent(message) ? { kind: 'ask', reason: 'read', text: errors.join('\n') } : null;
}

let cached = null;

function loadTables(dir, docId) {
  const filePath = path.join(dir || '', `${docId}.table.json`);
  let stamp;
  try {
    const stat = fs.statSync(filePath);
    stamp = `${filePath}|${stat.mtimeMs}|${stat.size}`;
  } catch {
    return null;
  }
  if (cached?.stamp !== stamp) cached = { stamp, tables: store.load(dir, docId) };
  return cached.tables;
}

function answerTurn({ message, dir, documents, attachedIds = [] }) {
  if (!hasCalcIntent(message)) return null;
  const candidates = documents.filter((d) => d.status === 'active' && TABLE_EXTENSIONS.has(path.extname(d.name).toLowerCase()));
  if (!candidates.length) return null;

  const folded = engine.fold(message);
  const named = candidates.filter((d) => folded.includes(engine.fold(path.parse(d.name).name)));
  const attached = candidates.filter((d) => attachedIds.includes(d.id));
  const last = candidates.filter((d) => d.id === store.getLastUsed(dir));
  const pool = [named, attached, last, candidates].find((list) => list.length);
  if (pool.length > 1) return null;

  const [doc] = pool;
  const tables = loadTables(dir, doc.id);
  if (!tables?.length) {
    return store.isOutdated(dir, doc.id)
      ? { kind: 'ask', reason: 'outdated', text: `Para calcular sobre «${doc.name}» vuelve a adjuntarlo: se guardó con una versión anterior.` }
      : null;
  }

  const table = pickSheet(tables, message);
  const probe = table || tables[0];
  const names = [path.parse(doc.name).name, ...(table && tables.length > 1 ? [table.sheet] : [])];
  const parsed = parseQuestion(message, probe, { names });
  if (parsed.status === 'noIntent') return null;

  const source = { docId: doc.id, name: doc.name, sheet: probe.sheet };
  if (!table) {
    return { kind: 'ask', reason: 'sheet', text: `«${doc.name}» tiene varias hojas: ${tables.map((t) => t.sheet).join(', ')}. Repite la pregunta nombrando una.` };
  }
  store.setLastUsed(dir, doc.id);
  if (parsed.status === 'unclear') {
    return { kind: 'ask', reason: 'unclear', text: helpText(source, table, `No calculé nada: no entendí «${parsed.unknown.join(', ')}».`) };
  }
  if (parsed.status === 'ambiguous') {
    return { kind: 'ask', reason: 'ambiguous', text: helpText(source, table, `No calculé nada: no sé a cuál te refieres (${parsed.options.join(' / ') || 'no hay una columna adecuada'}).`) };
  }

  try {
    const result = engine.run(table, parsed.plan);
    const analysis = {
      version: 1,
      source,
      plan: parsed.plan,
      understood: describePlan(parsed.plan, table),
      columns: result.columns,
      rows: result.rows,
      chart: null,
      notices: buildNotices(table, parsed.plan, result),
      rowsUsed: result.rowsUsed,
      rowsTotal: result.rowsTotal,
      explanation: null,
    };
    return { kind: 'answer', text: toText(analysis), analysis };
  } catch (err) {
    if (err.code !== 'TABLE_PLAN') throw err;
    return { kind: 'ask', reason: 'plan', text: helpText(source, table, `No calculé nada: ${err.message}.`) };
  }
}

module.exports = { isTableFile, readFile, readErrorTurn, answerTurn, toText, formatCell, TABLE_EXTENSIONS };
