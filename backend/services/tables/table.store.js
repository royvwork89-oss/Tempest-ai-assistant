'use strict';

const fs = require('fs');
const path = require('path');

const ID_RE = /^[a-z0-9-]+$/;
const LAST_FILE = 'tables.last';

function tablePath(dir, docId) {
  return dir && ID_RE.test(String(docId)) ? path.join(dir, `${docId}.table.json`) : null;
}

function atomicWrite(filePath, data) {
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, data, 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

function save(dir, docId, tables) {
  const filePath = tablePath(dir, docId);
  if (!filePath || !fs.existsSync(dir)) return false;
  atomicWrite(filePath, JSON.stringify({ version: 1, tables }));
  return true;
}

function load(dir, docId) {
  const filePath = tablePath(dir, docId);
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return parsed.version === 1 && Array.isArray(parsed.tables) ? parsed.tables : null;
  } catch (err) {
    console.warn(`[tables] No se pudo leer la tabla ${docId}: ${err.message}`);
    return null;
  }
}

function getLastUsed(dir) {
  try {
    const value = fs.readFileSync(path.join(dir, LAST_FILE), 'utf-8').trim();
    return ID_RE.test(value) ? value : null;
  } catch {
    return null;
  }
}

function setLastUsed(dir, docId) {
  if (!dir || !ID_RE.test(String(docId)) || !fs.existsSync(dir)) return;
  atomicWrite(path.join(dir, LAST_FILE), docId);
}

module.exports = { save, load, getLastUsed, setLastUsed };
