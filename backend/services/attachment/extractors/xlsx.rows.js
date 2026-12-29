'use strict';

const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

function sheetRows(XLSX, sheet, sheetName) {
  const options = { header: 1, blankrows: false, defval: '' };
  const [first, ...typed] = XLSX.utils.sheet_to_json(sheet, options);
  if (!first || typed.length === 0) return '';
  const header = first.map(clean);
  while (header.length > 0 && !header[header.length - 1]) header.pop();
  const texts = header.length > 1 && header.every((h, i) => h && typeof first[i] === 'string' && !/^[\d\s.,:%$/-]+$/.test(h));
  if (!texts || new Set(header.map((h) => h.toLowerCase())).size !== header.length) return '';
  const rows = XLSX.utils.sheet_to_json(sheet, { ...options, raw: false }).slice(1);
  return rows
    .map((row) => row
      .map((value, i) => (clean(value) ? `${header[i] ? `${header[i]}: ` : ''}${clean(value)}` : ''))
      .filter(Boolean)
      .join('; '))
    .filter(Boolean)
    .map((line) => `[Hoja ${sheetName}] ${line}`)
    .join('\n');
}

// Fila real de cada línea de sheetRows, en el mismo orden.
function sheetRowNumbers(XLSX, sheet) {
  return XLSX.utils.sheet_to_json(sheet, { header: 'A', blankrows: false, raw: false, defval: '' })
    .slice(1)
    .filter((row) => Object.values(row).some((value) => clean(value)))
    .map((row) => row.__rowNum__ + 1);
}

module.exports = { sheetRows, sheetRowNumbers };
