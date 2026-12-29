'use strict';

const fs = require('fs/promises');

const PARAGRAPH_GAP = 1.5;
const MAX_UPWARD_RATIO = 0.25;

let pdfjsLib = null;
async function getPdfjs() {
  if (!pdfjsLib) pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjsLib;
}

function pageText(items) {
  let text = '';
  let last = null;
  let lines = 0;
  let upward = 0;
  for (const item of items) {
    if (typeof item.str !== 'string') continue;
    const [x, y] = [item.transform[4], item.transform[5]];
    const height = item.height || last?.height || 10;
    if (last && item.str.trim()) {
      const down = last.y - y;
      if (Math.abs(down) > height * 0.5) {
        lines++;
        if (down < 0) upward++;
        if (!text.endsWith('\n')) text += '\n';
        if (down > height * PARAGRAPH_GAP * 1.2 && !text.endsWith('\n\n')) text += '\n';
      } else if (x - last.end > height * 0.2 && !/\s$/.test(text) && !/^\s/.test(item.str)) {
        text += ' ';
      }
    }
    text += item.str;
    if (item.str.trim()) last = { y, height, end: x + item.width };
    if (item.hasEOL && !text.endsWith('\n')) text += '\n';
  }
  return { text: text.trimEnd(), lines, upward };
}

async function readPdfText(filePath) {
  let task = null;
  try {
    const { getDocument } = await getPdfjs();
    task = getDocument({ data: new Uint8Array(await fs.readFile(filePath)), useSystemFonts: true, verbosity: 0 });
    const doc = await task.promise;
    let out = '';
    let letters = 0;
    let lines = 0;
    let upward = 0;
    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number);
      const read = pageText((await page.getTextContent()).items);
      letters += read.text.trim().length;
      lines += read.lines;
      upward += read.upward;
      out += `${read.text}\n----------------Page (${number - 1}) Break----------------\n`;
    }
    const chaotic = upward > Math.max(3 * doc.numPages, lines * MAX_UPWARD_RATIO);
    return letters > 0 && !chaotic ? out : '';
  } catch (err) {
    console.warn(`[pdf.text] pdfjs falló: ${err.message}`);
    return '';
  } finally {
    await task?.destroy().catch(() => {});
  }
}

module.exports = { readPdfText };
