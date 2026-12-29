'use strict';

const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const inside = (where, what) => !!what && ` ${where} `.includes(` ${what} `);
const NUMERIC = /^[\s\d.,:%$/-]*\d[\s\d.,:%$/-]*$/;
const ROW_LINE = /^\[Hoja [^\]:]+\] /;
const CSV_SHEET = /^\[Hoja: [^\]]+\]$/;

function splitCsv(line) {
  const cells = [''];
  let open = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"' && open && line[i + 1] === '"') cells[cells.length - 1] += line[++i];
    else if (char === '"') open = !open;
    else if (char === ',' && !open) cells.push('');
    else cells[cells.length - 1] += char;
  }
  return cells;
}

function readRows(text) {
  const rows = [];
  let header = null;
  let sheet = '';
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (ROW_LINE.test(line)) {
      const table = line.match(ROW_LINE)[0];
      const cells = line.slice(table.length).split('; ')
        .map((pair) => pair.match(/^(.+?): (.*)$/))
        .filter(Boolean)
        .map(([, column, value]) => ({ column, value }));
      rows.push({ table, line, cells });
      header = null;
      sheet = '';
    } else if (CSV_SHEET.test(line)) {
      sheet = `${line}${rows.length}`;
      header = null;
    } else if (!sheet) {
      continue;
    } else if (!line || line.startsWith('---')) {
      sheet = '';
    } else if (!header) {
      header = splitCsv(line);
    } else {
      const cells = splitCsv(line).map((value, i) => ({ column: header[i], value })).filter((c) => c.column && c.value);
      rows.push({ table: sheet, line, cells });
    }
  }
  return rows;
}

function conflict(row, rows, asked) {
  const own = row.cells.map((c) => plain(c.value));
  for (const { column, value } of row.cells) {
    if (NUMERIC.test(value) || inside(asked, plain(value))) continue;
    const other = rows
      .filter((r) => r.table === row.table)
      .map((r) => r.cells.find((c) => c.column === column)?.value)
      .find((v) => v && /\p{L}{3}/u.test(v) && inside(asked, plain(v)) && !own.some((cell) => inside(cell, plain(v))));
    if (other) return { has: value.trim(), asked: other.trim() };
  }
  return null;
}

function rowMismatch({ answer, question, sources, catalog = '', quote = '' }) {
  const asked = plain(question);
  if (!asked) return null;
  const rows = readRows(catalog || sources);
  if (rows.length === 0) return null;
  const sentLines = String(sources || '').split(/\r?\n/).map((l) => l.trim());
  const sent = new Set(sentLines);
  const seen = rows.filter((r) => sent.has(r.line));
  const copied = plain(quote);
  let support = copied ? seen.filter((r) => inside(copied, plain(r.line)) || inside(plain(r.line), copied)) : [];
  if (support.length === 0) {
    if (copied) return null;
    const said = plain(answer);
    const matching = (numeric) => seen.filter((r) => r.cells.some((c) => NUMERIC.test(c.value) === numeric
      && !inside(asked, plain(c.value)) && inside(said, plain(c.value))));
    support = matching(true);
    if (support.length === 0) support = matching(false);
  }
  if (support.length === 0) return null;
  const found = support.map((row) => conflict(row, rows, asked));
  if (found.some((f) => !f)) return null;
  const tableLines = new Set(rows.map((r) => r.line));
  const elsewhere = sentLines.some((l) => !tableLines.has(l) && !l.startsWith('(') && inside(plain(l), plain(found[0].asked))
    && (plain(answer).match(/\d+/g) || []).some((n) => !inside(asked, n) && inside(plain(l), n)));
  return elsewhere ? null : found[0];
}

module.exports = { rowMismatch, readRows };
