const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-lib-'));
process.env.APP_DATA_DIR = path.join(root, 'app');
process.env.MODELS_DIR = path.join(root, 'modelos');
fs.mkdirSync(process.env.MODELS_DIR, { recursive: true });
const library = require('../services/localai/model.library');

function safetensors(file, header) {
  const json = Buffer.from(JSON.stringify(header), 'utf8');
  const length = Buffer.alloc(8);
  length.writeBigUInt64LE(BigInt(json.length));
  fs.writeFileSync(file, Buffer.concat([length, json, Buffer.alloc(16)]));
  return file;
}

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('agregar un .safetensors válido lo guarda como tipo imagen y sin extensión en el nombre', async () => {
  const file = safetensors(path.join(root, 'otro-modelo.safetensors'), { 'a.weight': { dtype: 'F16', shape: [2, 2], data_offsets: [0, 8] }, __metadata__: {} });
  const entry = await library.addModel({ path: file });
  assert.strictEqual(entry.type, 'image');
  assert.strictEqual(entry.name, 'otro-modelo');
  assert.strictEqual(library.listModels().find((m) => m.id === entry.id).type, 'image');
});

test('un .safetensors con cabecera inválida se rechaza', async () => {
  const bad = path.join(root, 'roto.safetensors');
  fs.writeFileSync(bad, 'esto no es un safetensors');
  await assert.rejects(() => library.addModel({ path: bad }), /safetensors válido/);
  const empty = safetensors(path.join(root, 'vacio.safetensors'), { __metadata__: {} });
  await assert.rejects(() => library.addModel({ path: empty }), /safetensors válido/);
});

test('un archivo que no existe o con otra extensión se rechaza', async () => {
  await assert.rejects(() => library.addModel({ path: path.join(root, 'no-esta.safetensors') }), /no existe/);
  const txt = path.join(root, 'modelo.bin');
  fs.writeFileSync(txt, 'x');
  await assert.rejects(() => library.addModel({ path: txt }), /\.gguf/);
});

test('el mismo archivo no se agrega dos veces', async () => {
  const file = safetensors(path.join(root, 'doble.safetensors'), { 'a': { dtype: 'F16', shape: [1], data_offsets: [0, 2] } });
  await library.addModel({ path: file });
  await assert.rejects(() => library.addModel({ path: file }), /ya está en la lista/);
});
