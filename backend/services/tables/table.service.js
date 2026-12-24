'use strict';

const path = require('path');
const { Worker } = require('worker_threads');
const engine = require('./table.engine');
const store = require('./table.store');
const { parseQuestion, tokenize, stem, MONTHS } = require('./question.parser');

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
  return new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2, useGrouping: 'always' }).format(value);
}

function formatCell(value) {
  if (value === null || value === undefined) return '—';
  return typeof value === 'number' ? formatNumber(value) : String(value);
}

function buildNotices(table, plan, result) {
  const notices = [`Filas usadas: ${result.rowsUsed} de ${result.rowsTotal}.`];
  if (table.excludedTotals) notices.push(`Se excluyeron ${table.excludedTotals} filas de total o subtotal del archivo.`);
  if (table.missingFormulas) notices.push(`${table.missingFormulas} fórmulas no tienen valor guardado y cuentan como vacías.`);
  const involved = new Set([plan.groupBy, ...plan.filters.map((f) => f.column), ...plan.metrics.map((m) => m.column), plan.sort?.column]);
  for (const column of table.columns.filter((c) => involved.has(c.name))) {
    if (column.invalid) notices.push(`${column.invalid} celdas de «${column.name}» no se pudieron leer y no se contaron.`);
    if (column.ambiguousDecimal) notices.push(`En «${column.name}» se tomó «${column.ambiguousDecimal}» como separador decimal; revísalo.`);
    if (column.ambiguousDate) notices.push(`En «${column.name}» las fechas se leyeron como día/mes/año.`);
  }
  if (result.totalResultRows > result.rows.length && !plan.limit) {
    notices.push(`Se muestran ${result.rows.length} de ${result.totalResultRows} filas del resultado.`);
  }
  return notices;
}

function describePlan(plan) {
  const parts = plan.metrics.length
    ? plan.metrics.map((m) => (m.op === 'count' ? 'conteo de filas' : `${engine.LABELS[m.op].toLowerCase()} de ${m.column}`))
    : ['lista de filas'];
  if (plan.groupBy) parts.push(`por ${plan.dateBucket ? { day: 'día', month: 'mes', year: 'año' }[plan.dateBucket] : plan.groupBy}`);
  const signs = { gt: '>', lt: '<', gte: '≥', lte: '≤' };
  for (const f of plan.filters) {
    if (f.op === 'month') parts.push(`en ${f.value.map((m) => MONTHS[m - 1]).join(' y ')}`);
    else if (f.op === 'year') parts.push(`del año ${f.value.join(' y ')}`);
    else if (f.op === 'between') parts.push(`con ${f.column} entre ${formatNumber(f.value[0])} y ${formatNumber(f.value[1])}`);
    else if (f.op === 'in') parts.push(`con ${f.column} = ${f.value.join(' o ')}`);
    else parts.push(`con ${f.column} ${signs[f.op]} ${formatNumber(f.value)}`);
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
  const stems = ` ${tokenize(message).map(stem).join(' ')} `;
  const named = tables.filter((t) => stems.includes(` ${tokenize(t.sheet).map(stem).join(' ')} `));
  return named.length === 1 ? named[0] : null;
}

function withoutSheetName(message, sheet) {
  const sheetStems = tokenize(sheet).map(stem);
  const words = tokenize(message);
  for (let i = 0; i + sheetStems.length <= words.length; i++) {
    if (sheetStems.every((s, j) => stem(words[i + j]) === s)) {
      words.splice(i, sheetStems.length);
      break;
    }
  }
  return words.join(' ');
}

function withoutFileName(message, fileName, tables) {
  const { name, ext } = path.parse(fileName);
  const escape = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const isColumn = tables.some((t) => t.columns.some((c) => stem(engine.fold(c.name)) === stem(engine.fold(name))));
  const full = message.replace(new RegExp(escape(name + ext), 'gi'), ' ');
  return isColumn ? full : full.replace(new RegExp(escape(name), 'gi'), ' ');
}

function readErrorTurn(message, errors) {
  const asksCalculation = /\b(suma|total|promedio|cuant|maxim|minim|top)/.test(engine.fold(message));
  return errors.length && asksCalculation ? { kind: 'ask', reason: 'read', text: errors.join('\n') } : null;
}

function answerTurn({ message, dir, documents, attachedIds = [] }) {
  const candidates = documents
    .filter((d) => d.status === 'active' && TABLE_EXTENSIONS.has(path.extname(d.name).toLowerCase()))
    .map((d) => ({ doc: d, tables: store.load(dir, d.id) }))
    .filter((c) => c.tables?.length);
  if (!candidates.length) return null;

  const folded = engine.fold(message);
  const named = candidates.filter((c) => folded.includes(engine.fold(path.parse(c.doc.name).name)));
  const attached = candidates.filter((c) => attachedIds.includes(c.doc.id));
  const last = candidates.filter((c) => c.doc.id === store.getLastUsed(dir));
  const pool = [named, attached, last, candidates].find((list) => list.length);
  if (pool.length > 1) return null;

  const { doc, tables } = pool[0];
  const nameless = named.length ? withoutFileName(message, doc.name, tables) : message;

  let table = pickSheet(tables, nameless);
  const probe = table || tables[0];
  let parsed = parseQuestion(table && tables.length > 1 ? withoutSheetName(nameless, table.sheet) : nameless, probe);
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
      understood: describePlan(parsed.plan),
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
