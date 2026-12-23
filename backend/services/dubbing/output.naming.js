const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { sanitizeBaseName } = require('../transcription/output.naming');

const MAX_ATTEMPTS = 1000;

function buildFileName(originalName, extension, attempt = 1) {
  const counter = attempt > 1 ? ` (${attempt})` : '';
  return `${sanitizeBaseName(originalName)}${counter}.${extension}`;
}

function suggestFileName(directory, originalName, extension) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const fileName = buildFileName(originalName, extension, attempt);
    if (!fs.existsSync(path.join(directory, fileName))) return fileName;
  }
  return buildFileName(originalName, extension, MAX_ATTEMPTS + 1);
}

async function reserveOutputPath(directory, originalName, extension) {
  await fsp.mkdir(directory, { recursive: true });

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const filePath = path.join(directory, buildFileName(originalName, extension, attempt));

    try {
      await fsp.writeFile(filePath, '', { flag: 'wx' });
      return filePath;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }

  throw new Error('No hay un nombre libre para el doblaje');
}

function languageDirectory(baseDirectory, languageCode) {
  return path.join(baseDirectory, languageCode);
}

module.exports = { buildFileName, suggestFileName, reserveOutputPath, languageDirectory };
