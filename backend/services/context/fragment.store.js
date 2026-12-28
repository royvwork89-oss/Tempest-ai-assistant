'use strict';

// Vectores de los fragmentos de un proyecto: un binario Float32 y, al lado, la lista
// de huellas en el mismo orden. La clave es la huella del texto, no su posición.

const fs = require('fs');
const path = require('path');

let _open = null;

const files = (projectDataPath) => ({
  bin: path.join(projectDataPath, 'context', 'linkedFolder.fragments.bin'),
  meta: path.join(projectDataPath, 'context', 'linkedFolder.fragments.meta.json'),
});

function read(projectDataPath) {
  if (_open?.projectDataPath === projectDataPath) return _open;
  const { bin, meta } = files(projectDataPath);
  const store = { projectDataPath, model: null, dim: 0, vectors: new Map() };
  try {
    const { model, dim, keys } = JSON.parse(fs.readFileSync(meta, 'utf8'));
    const raw = fs.readFileSync(bin);
    if (dim > 0 && raw.length >= keys.length * dim * 4) {
      const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + keys.length * dim * 4));
      keys.forEach((key, i) => store.vectors.set(key, all.subarray(i * dim, (i + 1) * dim)));
      store.model = model;
      store.dim = dim;
    }
  } catch {}
  _open = store;
  return store;
}

function writeMeta(store) {
  const { meta } = files(store.projectDataPath);
  fs.writeFileSync(`${meta}.tmp`, JSON.stringify({ model: store.model, dim: store.dim, keys: [...store.vectors.keys()] }));
  fs.renameSync(`${meta}.tmp`, meta);
}

function rewrite(store) {
  const { bin } = files(store.projectDataPath);
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  const all = new Float32Array(store.vectors.size * store.dim);
  [...store.vectors.values()].forEach((v, i) => all.set(v, i * store.dim));
  fs.writeFileSync(`${bin}.tmp`, Buffer.from(all.buffer));
  fs.renameSync(`${bin}.tmp`, bin);
  writeMeta(store);
}

/** Vectores guardados con ese modelo; con otro modelo no sirve ninguno. */
function load(projectDataPath, model) {
  const store = read(projectDataPath);
  return store.model === model ? store.vectors : new Map();
}

function add(projectDataPath, model, entries) {
  if (entries.length === 0) return;
  const store = read(projectDataPath);
  if (store.model !== model) {
    store.model = model;
    store.dim = entries[0][1].length;
    store.vectors = new Map();
  }
  const fresh = entries.filter(([key]) => !store.vectors.has(key));
  if (fresh.length === 0) return;
  const { bin } = files(projectDataPath);
  if (store.vectors.size === 0 || !fs.existsSync(bin)) {
    for (const [key, vector] of fresh) store.vectors.set(key, vector);
    rewrite(store);
    return;
  }
  const block = new Float32Array(fresh.length * store.dim);
  fresh.forEach(([, vector], i) => block.set(vector, i * store.dim));
  fs.truncateSync(bin, store.vectors.size * store.dim * 4);
  fs.appendFileSync(bin, Buffer.from(block.buffer));
  for (const [key, vector] of fresh) store.vectors.set(key, vector);
  writeMeta(store);
}

/** Borra lo que ya no está en el proyecto. Solo con la lista completa de huellas. */
function prune(projectDataPath, keep) {
  const store = read(projectDataPath);
  const gone = [...store.vectors.keys()].filter((key) => !keep.has(key));
  if (gone.length === 0) return;
  for (const key of gone) store.vectors.delete(key);
  rewrite(store);
}

function reset() {
  _open = null;
}

module.exports = { load, add, prune, reset };
