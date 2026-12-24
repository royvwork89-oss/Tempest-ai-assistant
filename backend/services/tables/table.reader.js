'use strict';

const fs = require('fs');

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = 50000;
const MAX_COLUMNS = 100;
const HEADER_SCAN_ROWS = 20;

class TableLimitError extends Error {
  constructor(message) {
    super(message);
    this.code = 'TABLE_LIMIT';
  }
}

function assertSize(rowCount, columnCount, sheet) {
  if (rowCount > MAX_ROWS + HEADER_SCAN_ROWS) {
    throw new TableLimitError(`La hoja «${sheet}» tiene más de ${MAX_ROWS} filas`);
  }
  if (columnCount > MAX_COLUMNS) {
    throw new TableLimitError(`La hoja «${sheet}» tiene más de ${MAX_COLUMNS} columnas`);
  }
}

function serialToIso(serial, date1904) {
  const days = serial + (date1904 ? 1462 : 0);
  return new Date(Date.UTC(1899, 11, 30) + Math.round(days * 86400000)).toISOString().slice(0, 10);
}

function formatUnit(format) {
  const clean = String(format || '').replace(/\[\$-[^\]]*\]/g, '');
  const currency = clean.match(/US\$|S\/|[$€£¥]/)?.[0];
  if (currency) return currency;
  return /%/.test(clean.replace(/\\.|"[^"]*"|_.|\*./g, '')) ? '%' : null;
}

const NUMERIC_CELL_RE = /^(?:US\$|S\/\.?|[$€£¥])?\s*[(+-]?\s*\d[\d.,' ]*\s*[%)]?\s*[$€£¥]?$/;

function markMerges(grid, merges, origin) {
  for (const { s, e } of merges) {
    const top = s.r - origin.r;
    const left = s.c - origin.c;
    const value = grid[top]?.[left];
    if (value === null || value === undefined || value === '') continue;
    const numeric = typeof value === 'number' || value.number !== undefined
      || (typeof value === 'string' && NUMERIC_CELL_RE.test(value.trim()));
    const bottom = Math.min(e.r - origin.r, grid.length - 1);
    const right = Math.min(e.c - origin.c, grid[top].length - 1);
    for (let r = top; r <= bottom; r++) {
      for (let c = left; c <= (numeric ? right : left); c++) {
        if (numeric) grid[r][c] = { merged: value, number: true };
        else if (r > top) grid[r][c] = { merged: value };
      }
    }
  }
}

function readWorkbook(filePath) {
  const XLSX = require('xlsx');
  const workbook = XLSX.readFile(filePath, { cellNF: true, cellDates: false, sheetRows: MAX_ROWS + HEADER_SCAN_ROWS + 1 });
  const date1904 = !!workbook.Workbook?.WBProps?.date1904;

  return workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    const rows = [];
    let missingFormulas = 0;
    let errorCells = 0;
    if (sheet['!ref']) {
      const range = XLSX.utils.decode_range(sheet['!ref']);
      assertSize(range.e.r - range.s.r + 1, range.e.c - range.s.c + 1, name);
      const grid = [];
      for (let r = range.s.r; r <= range.e.r; r++) {
        const row = [];
        for (let c = range.s.c; c <= range.e.c; c++) {
          const cell = sheet[XLSX.utils.encode_cell({ r, c })];
          if (!cell || cell.t === 'e' || cell.t === 'z' || cell.v === undefined) {
            if (cell?.f && cell.v === undefined) missingFormulas += 1;
            if (cell?.t === 'e') errorCells += 1;
            row.push(null);
          } else if (cell.t === 'n' && cell.z && XLSX.SSF.is_date(cell.z)) {
            row.push({ date: serialToIso(cell.v, date1904) });
          } else if (cell.t === 'n' && formatUnit(cell.z)) {
            row.push({ number: cell.v, unit: formatUnit(cell.z) });
          } else {
            row.push(cell.v);
          }
        }
        grid.push(row);
      }
      const filled = grid.map((row) => row.some((v) => v !== null && v !== ''));
      markMerges(grid, sheet['!merges'] || [], range.s);
      rows.push(...grid.filter((_, i) => filled[i]));
    }
    return { name, rows, missingFormulas, errorCells };
  });
}

function decodeText(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return new TextDecoder('utf-16le').decode(buffer);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

function countOutsideQuotes(line, delimiter) {
  let quoted = false;
  let count = 0;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && char === delimiter) count += 1;
  }
  return count;
}

function detectDelimiter(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 20);
  let best = { delimiter: ',', score: 0 };
  for (const delimiter of [';', '\t', '|', ',']) {
    const counts = lines.map((l) => countOutsideQuotes(l, delimiter)).filter((n) => n > 0);
    if (!counts.length) continue;
    const frequency = new Map();
    for (const n of counts) frequency.set(n, (frequency.get(n) || 0) + 1);
    const [perLine, hits] = [...frequency].sort((a, b) => b[1] - a[1])[0];
    const score = hits * 1000 + perLine;
    if (score > best.score) best = { delimiter, score };
  }
  return best.delimiter;
}

function parseDelimited(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  const endRow = () => {
    row.push(field);
    field = '';
    if (row.some((v) => v.trim() !== '')) {
      rows.push(row.map((v) => (v.trim() === '' ? null : v.trim())));
      assertSize(rows.length, row.length, 'CSV');
    }
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') { field += '"'; i += 1; }
      else quoted = false;
    } else if (char === '"' && field === '') quoted = true;
    else if (char === delimiter) { row.push(field); field = ''; }
    else if (char === '\n') endRow();
    else if (char !== '\r') field += char;
  }
  if (field !== '' || row.length) endRow();
  return rows;
}

function readCsv(filePath) {
  const text = decodeText(fs.readFileSync(filePath)).replace(/^﻿/, '');
  const delimiter = detectDelimiter(text);
  return [{ name: 'CSV', rows: parseDelimited(text, delimiter), missingFormulas: 0, delimiter }];
}

function readSheets(filePath, ext) {
  if (fs.statSync(filePath).size > MAX_FILE_BYTES) {
    throw new TableLimitError('El archivo pesa más de 10 MB');
  }
  if (ext === '.csv') return readCsv(filePath);
  if (ext === '.xlsx') return readWorkbook(filePath);
  throw new Error(`Formato de tabla no soportado: ${ext}`);
}

module.exports = { MAX_FILE_BYTES, MAX_ROWS, MAX_COLUMNS, HEADER_SCAN_ROWS, TableLimitError, readSheets, parseDelimited, detectDelimiter };
