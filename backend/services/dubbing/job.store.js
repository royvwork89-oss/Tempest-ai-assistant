'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR, OUTPUTS_DIR } = require('../../config/appPaths');

const ID_RE = /^[0-9a-f]{32}$/;
const root = () => path.join(DATA_DIR, 'dubbing');
const outputRoot = () => path.join(OUTPUTS_DIR, 'dubbing');

function newId() {
  return crypto.randomBytes(16).toString('hex');
}

function isValidId(id) {
  return ID_RE.test(String(id || ''));
}

function workDir(id) {
  if (!isValidId(id)) throw new Error('Identificador de doblaje no válido');
  return path.join(root(), id);
}

function outputDir(id) {
  if (!isValidId(id)) throw new Error('Identificador de doblaje no válido');
  return path.join(outputRoot(), id);
}

function save(job) {
  const dir = workDir(job.id);
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, 'job.json');
  const temp = `${target}.tmp`;
  job.updatedAt = Date.now();
  fs.writeFileSync(temp, JSON.stringify(job), 'utf8');
  fs.renameSync(temp, target);
}

function load(id) {
  try {
    return JSON.parse(fs.readFileSync(path.join(workDir(id), 'job.json'), 'utf8'));
  } catch {
    return null;
  }
}

function list() {
  if (!fs.existsSync(root())) return [];
  return fs.readdirSync(root()).filter(isValidId).map(load).filter(Boolean).sort((a, b) => b.createdAt - a.createdAt);
}

function remove(id) {
  fs.rmSync(workDir(id), { recursive: true, force: true });
  fs.rmSync(outputDir(id), { recursive: true, force: true });
}

module.exports = { newId, isValidId, workDir, outputDir, save, load, list, remove };
