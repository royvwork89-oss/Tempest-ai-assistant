'use strict';

const fs = require('fs');
const path = require('path');
const { DATA_DIR, OUTPUTS_DIR } = require('../config/appPaths');

const REGISTRY = path.join(DATA_DIR, 'file-owners.json');
const LINK_RE = /\/(?:outputs|documents)\/[^\s"'<>\]?#\\]+/g;

function load() {
  let text;
  try {
    text = fs.readFileSync(REGISTRY, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { version: 1, migrated: false, owners: {} };
    throw err;
  }
  const data = JSON.parse(text);
  if (!data?.owners || typeof data.owners !== 'object' || Array.isArray(data.owners)) {
    throw new Error('file-owners.json no tiene la estructura esperada');
  }
  return { version: 1, migrated: Boolean(data.migrated), owners: data.owners };
}

function save(registry) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const temp = `${REGISTRY}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(registry), 'utf8');
  fs.renameSync(temp, REGISTRY);
}

function keyForFile(file) {
  try {
    const rootDir = fs.realpathSync.native(OUTPUTS_DIR);
    const real = fs.realpathSync.native(file);
    const relative = path.relative(rootDir, real);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
    if (!fs.statSync(real).isFile()) return null;
    return relative.split(path.sep).join('/').toLowerCase();
  } catch {
    return null;
  }
}

// Recibe la ruta ya decodificada: /outputs/…, /documents/x o /documents/download/x.
function resolveServed(urlPath) {
  const value = String(urlPath || '').split('?')[0];
  const documents = /^\/documents\/(?:download\/)?([^/\\]+)$/i.exec(value);
  if (documents) return keyForFile(path.join(OUTPUTS_DIR, 'documents', documents[1]));
  const outputs = /^\/outputs\/(.+)$/i.exec(value);
  if (!outputs) return null;
  return keyForFile(path.join(OUTPUTS_DIR, outputs[1]));
}

function claim(file, userId) {
  const key = keyForFile(file);
  if (!key || !userId) return false;
  try {
    const registry = load();
    registry.owners[key] = String(userId);
    save(registry);
    return true;
  } catch (err) {
    console.warn('[fileOwner] No se pudo anotar el dueño:', err.message);
    return false;
  }
}

function claimUrl(urlPath, userId) {
  const outputs = /^\/outputs\/(.+)$/.exec(String(urlPath || ''));
  return outputs ? claim(path.join(OUTPUTS_DIR, outputs[1]), userId) : false;
}

function dubbingOwner(key) {
  const match = /^dubbing\/([0-9a-f]{32})\//.exec(key);
  if (!match) return null;
  return require('./dubbing/job.store').load(match[1])?.userId || null;
}

function ownerOf(key) {
  const dubbing = dubbingOwner(key);
  if (dubbing) return dubbing;
  try {
    return load().owners[key] || null;
  } catch (err) {
    console.warn('[fileOwner] Registro ilegible:', err.message);
    return null;
  }
}

function canRead(user, urlPath) {
  if (!user) return false;
  const key = resolveServed(urlPath);
  if (!key) return false;
  if (user.role === 'admin') return true;
  return ownerOf(key) === user.id;
}

function listDirs(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
}

function chatFiles(userDir) {
  const projects = path.join(userDir, 'projects');
  return listDirs(projects).flatMap((project) => {
    const chats = path.join(projects, project, 'chats');
    if (!fs.existsSync(chats)) return [];
    return fs.readdirSync(chats).filter((f) => f.endsWith('.json')).map((f) => path.join(chats, f));
  });
}

function keyForLink(link) {
  let value = link;
  while (value) {
    let decoded;
    try { decoded = decodeURIComponent(value); } catch { decoded = value; }
    const key = resolveServed(decoded);
    if (key) return key;
    if (!/[).,;:`*_]$/.test(value)) return null;
    value = value.slice(0, -1);
  }
  return null;
}

// Solo una vez: los archivos anteriores al registro se asignan si un único usuario los enlaza.
function ensureReady() {
  const registry = load();
  if (registry.migrated) return;
  const users = path.join(DATA_DIR, 'users');
  const seen = new Map();

  for (const userId of listDirs(users)) {
    for (const file of chatFiles(path.join(users, userId))) {
      let history;
      try {
        history = JSON.parse(fs.readFileSync(file, 'utf8')).chatHistory || [];
      } catch {
        continue;
      }
      for (const message of history) {
        for (const link of String(message?.content || '').match(LINK_RE) || []) {
          const key = keyForLink(link);
          if (!key) continue;
          if (!seen.has(key)) seen.set(key, new Set());
          seen.get(key).add(userId);
        }
      }
    }
  }

  for (const [key, owners] of seen) {
    if (!registry.owners[key] && owners.size === 1) registry.owners[key] = [...owners][0];
  }
  registry.migrated = true;
  save(registry);
}

module.exports = { resolveServed, claim, claimUrl, ownerOf, canRead, ensureReady };
