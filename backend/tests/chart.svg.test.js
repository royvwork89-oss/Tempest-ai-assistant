'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const load = (name) => {
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'modules', name));
  return import('data:text/javascript;base64,' + source.toString('base64'));
};

class Node {
  constructor(tag) {
    this.tag = tag;
    this.attributes = {};
    this.children = [];
    this.style = {};
    this.listeners = {};
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  appendChild(child) { this.children.push(child); return child; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  addEventListener(name, handler) { this.listeners[name] = handler; }
  all(tag) { return this.children.flatMap((c) => [...(c.tag === tag ? [c] : []), ...c.all(tag)]); }
}

const analysis = (rows, type = 'text', plan = { groupBy: 'Ciudad' }) => ({
  plan,
  columns: [{ label: 'Ciudad', type }, { label: 'Suma de Monto', type: 'number' }],
  rows,
});

test('solo hay gráfica para resultados agrupados con dos o más puntos', async () => {
  const { chartData } = await load('chartSvg.js');
  assert.equal(chartData(analysis([['Lima', 5]])), null);
  assert.equal(chartData(analysis([['Lima', 5], ['Ica', 3]], 'text', {})), null);
  assert.equal(chartData(analysis([['Lima', null], ['Ica', 3]])), null);
  assert.equal(chartData(analysis(Array.from({ length: 41 }, (_, i) => [`c${i}`, i]))), null);
  assert.equal(chartData(analysis([['Lima', 5], ['Ica', 3]])).type, 'bar');
  assert.equal(chartData(analysis([['2026-01', 5], ['2026-02', 3]], 'date')).type, 'line');
  assert.equal(chartData(analysis([['2026-02', 5], ['2026-01', 3]], 'date', { groupBy: 'Fecha', sort: { by: 'metric' } })).type, 'bar');
});

test('los botones cambian la gráfica y no salen medidas inválidas', async (t) => {
  const { renderChart } = await load('chartSvg.js');
  global.document = { createElement: (tag) => new Node(tag), createElementNS: (_, tag) => new Node(tag) };
  t.after(() => delete global.document);
  for (const rows of [[['a', -5], ['b', 10]], [['a', 0], ['b', 0]], [['a', -1], ['b', -2]]]) {
    const root = renderChart(analysis(rows), String);
    const [bars, lines, hide] = root.all('button');
    for (const button of [bars, lines, hide, bars]) {
      button.listeners.click();
      for (const tag of ['rect', 'line', 'circle', 'polyline', 'text']) {
        for (const node of root.all(tag)) assert.doesNotMatch(JSON.stringify(node.attributes), /NaN|Infinity|"width":"-/);
      }
    }
    assert.equal(root.all('rect').length, 2);
    lines.listeners.click();
    assert.equal(root.all('circle').length, 2);
    hide.listeners.click();
    assert.equal(root.all('svg').length, 0);
  }
});

const months = (rows, plan = { groupBy: 'Fecha' }) => analysis(rows, 'date', plan);

async function chart(t, data) {
  const { renderChart } = await load('chartSvg.js');
  global.document = { createElement: (tag) => new Node(tag), createElementNS: (_, tag) => new Node(tag) };
  t.after(() => delete global.document);
  return renderChart(data, String);
}

const notes = (root) => root.all('div').map((n) => n.textContent).filter(Boolean);
const button = (root, label) => root.all('button').find((b) => b.textContent === label);

test('la línea temporal deja fuera las filas sin fecha y las nombra', async (t) => {
  const root = await chart(t, months([['(vacío)', 9000], ['2026-01', 5], ['2026-02', 3]]));
  assert.equal(root.all('circle').length, 2);
  assert.doesNotMatch(JSON.stringify(root.all('text').map((n) => n.textContent)), /9000|vacío/);
  assert.deepEqual(notes(root), ['Sin fecha válida: 9000 (no aparece en la línea).']);
  button(root, 'Barras').listeners.click();
  assert.equal(root.all('rect').length, 3);
  assert.deepEqual(notes(root), []);
});

test('sin serie temporal válida no se ofrecen líneas', async (t) => {
  for (const data of [months([['(vacío)', 1], ['2026-01', 5]]), months([['2026-02', 5], ['2026-01', 3]], { groupBy: 'Fecha', sort: { by: 'metric' } })]) {
    const root = await chart(t, data);
    assert.equal(button(root, 'Líneas'), undefined);
    assert.equal(root.all('rect').length, 2);
  }
});

test('la línea se corta en los meses sin valor y respeta la distancia', async (t) => {
  const root = await chart(t, months([['2025-11', 1], ['2025-12', 2], ['2026-02', null], ['2026-03', 3], ['2026-04', 4]]));
  assert.equal(root.all('polyline').length, 2);
  assert.deepEqual(root.all('circle').map((c) => Number(c.attributes.cx)), [90, 176, 434, 520]);
  assert.deepEqual(notes(root), ['Los periodos sin valor en este resultado quedan sin línea.']);
});

test('meses sueltos abren en barras y los días se unen', async (t) => {
  const { chartData } = await load('chartSvg.js');
  assert.equal(chartData(months([['2026-01', 5], ['2026-04', 3], ['2026-07', 2]])).type, 'bar');
  const root = await chart(t, months([['2026-01-01', 1], ['2026-01-02', 2], ['2026-01-11', 3]]));
  assert.equal(root.all('polyline').length, 1);
  assert.deepEqual(root.all('circle').map((c) => Number(c.attributes.cx)), [90, 133, 520]);
  assert.deepEqual(notes(root), ['Los días sin valor se unen con línea recta.']);
});
