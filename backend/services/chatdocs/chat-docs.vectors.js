'use strict';

// Índice de vectores de un documento del chat: <chat-docs>/<chatId>/<docId>.vec.json.
// Se borra con la carpeta del chat. Si el texto, el modelo o el troceo cambian,
// se descarta y se vuelve a indexar.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./chat-docs.store');
const retriever = require('./chat-docs.retriever');

const FORMAT_VERSION = 1;

function getVectorPath(dirInfo, docId) {
  const dir = store.getChatDocsDir(dirInfo);
  if (!dir || !store.isValidDocId(docId)) return null;
  const filePath = path.join(dir, `${docId}.vec.json`);
  return path.dirname(filePath) === dir ? filePath : null;
}

function describe({ text, chunks, modelPath }) {
  return {
    version: FORMAT_VERSION,
    textHash: crypto.createHash('sha256').update(text, 'utf8').digest('hex'),
    model: `${path.basename(modelPath)}:${fs.statSync(modelPath).size}`,
    chunkChars: retriever.TARGET_CHUNK_CHARS,
    chunks: chunks.length
  };
}

function load(dirInfo, docId, meta) {
  const filePath = getVectorPath(dirInfo, docId);
  if (!filePath) return null;
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (Object.keys(meta).some((key) => data[key] !== meta[key])) return null;
    return Array.isArray(data.vectors) && data.vectors.length === meta.chunks ? data.vectors : null;
  } catch {
    return null;
  }
}

function save(dirInfo, docId, meta, vectors) {
  const filePath = getVectorPath(dirInfo, docId);
  if (!filePath || !fs.existsSync(path.dirname(filePath))) return false;
  const rounded = vectors.map((v) => Array.from(v, (x) => Math.round(x * 1e6) / 1e6));
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...meta, vectors: rounded }), 'utf8');
  fs.renameSync(tmp, filePath);
  return true;
}

module.exports = { getVectorPath, describe, load, save };
