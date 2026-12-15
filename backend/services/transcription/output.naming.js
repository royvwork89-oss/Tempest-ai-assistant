const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { TRANSCRIPT_SUFFIX } = require('../../config/transcription.config');

const INVALID_CHARS_RE = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;
const RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const MAX_BASE_LENGTH = 120;
const MAX_ATTEMPTS = 1000;
const FALLBACK_BASE = 'audio';

function sanitizeBaseName(originalName) {
  const clean = String(originalName || '').normalize('NFC').replace(INVALID_CHARS_RE, '');
  const stem = path.parse(clean).name.trim();
  const base = Array.from(stem).slice(0, MAX_BASE_LENGTH).join('').replace(/[. ]+$/, '');

  if (!base) return FALLBACK_BASE;
  return RESERVED_RE.test(base) ? `_${base}` : base;
}

function buildFileName(originalName, extension, attempt = 1) {
  const counter = attempt > 1 ? `-${attempt}` : '';
  return `${sanitizeBaseName(originalName)}${TRANSCRIPT_SUFFIX}${counter}.${extension}`;
}

function suggestFileName(directory, originalName, extension) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const fileName = buildFileName(originalName, extension, attempt);
    if (!fs.existsSync(path.join(directory, fileName))) return fileName;
  }
  return buildFileName(originalName, extension);
}

async function reserveOutputPath(directory, originalName, extension) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const filePath = path.join(directory, buildFileName(originalName, extension, attempt));

    try {
      await fsp.writeFile(filePath, '', { flag: 'wx' });
      return filePath;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }

  throw new Error('No hay un nombre libre para la transcripción');
}

module.exports = {
  sanitizeBaseName,
  buildFileName,
  suggestFileName,
  reserveOutputPath
};
