'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '../../frontend/modules/webSearch.js'), 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/^/, 'const { fetchWithAuth, getUser, BASE_URL } = globalThis.__webSearch;\n');

const store = new Map();
let providers = ['searxng'];
let user = 'ana';
let button = null;

function makeElement() {
  const classes = new Set();
  return {
    classes,
    classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) },
    addEventListener(_, handler) { this.click = handler; },
    remove() {}
  };
}

globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key)
};
globalThis.document = {
  getElementById: () => null,
  querySelector: () => ({ insertBefore: (element) => { button = element; } }),
  createElement: makeElement
};
globalThis.__webSearch = {
  fetchWithAuth: async () => ({ json: async () => ({ enabledProviders: providers }) }),
  getUser: () => ({ username: user }),
  BASE_URL: ''
};

let loads = 0;
function load() {
  loads += 1;
  return import(`data:text/javascript;base64,${Buffer.from(`${source}\n//${loads}`).toString('base64')}`);
}

const painted = () => button.classes.has('web-search-btn--active');
const sent = (mod) => {
  const log = console.log;
  console.log = () => {};
  try {
    return mod.getWebSearchConfig();
  } finally {
    console.log = log;
  }
};

test('botón de búsqueda: recuerda el estado por usuario y coincide con lo que se envía', async () => {
  const first = await load();
  await first.initWebSearch();
  assert.strictEqual(painted(), false);
  button.click();
  await first.initWebSearch();
  assert.strictEqual(painted(), true);
  assert.deepStrictEqual(sent(first), { webSearch: true, searchProvider: 'searxng' });

  const reopened = await load();
  await reopened.initWebSearch();
  assert.strictEqual(painted(), true);

  user = 'beto';
  await reopened.initWebSearch();
  assert.strictEqual(painted(), false);
  assert.deepStrictEqual(sent(reopened), {});
  user = 'ana';
});

test('botón de búsqueda: otro proveedor o ninguno lo apagan', async () => {
  const mod = await load();
  providers = ['tavily'];
  await mod.initWebSearch();
  assert.strictEqual(painted(), false);
  assert.deepStrictEqual(sent(mod), {});

  button.click();
  providers = [];
  await mod.initWebSearch();
  assert.deepStrictEqual(sent(mod), {});
  providers = ['tavily'];
  await mod.initWebSearch();
  assert.strictEqual(painted(), false);
});
