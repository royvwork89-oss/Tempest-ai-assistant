const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_POINTS = 40;
const WIDTH = 560;
const LABELS = { bar: 'Barras', line: 'Líneas', none: 'Ocultar gráfica' };

export function chartData(analysis) {
  const columns = analysis?.columns;
  const rows = analysis?.rows;
  if (!analysis?.plan?.groupBy || !Array.isArray(columns) || !Array.isArray(rows)) return null;
  const value = columns.findIndex((column, i) => i > 0 && column?.type === 'number');
  if (value < 0 || rows.length < 2 || rows.length > MAX_POINTS) return null;
  const points = rows
    .filter((row) => typeof row[value] === 'number' && Number.isFinite(row[value]))
    .map((row) => ({ label: String(row[0] ?? '(vacío)'), value: row[value] }));
  if (points.length < 2) return null;
  const temporal = columns[0].type === 'date' && !analysis.plan.sort;
  return { type: temporal ? 'line' : 'bar', title: `${columns[value].label} por ${columns[0].label}`, points };
}

function svgElement(tag, attributes, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

const shorten = (text, length) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);

function scale(points, from, to) {
  const min = Math.min(0, ...points.map((p) => p.value));
  const max = Math.max(0, ...points.map((p) => p.value));
  const span = max - min || 1;
  return (value) => from + ((value - min) / span) * (to - from);
}

function titled(node, text) {
  node.appendChild(svgElement('title', {}, text));
  return node;
}

function canvas(height, title) {
  const svg = svgElement('svg', { viewBox: `0 0 ${WIDTH} ${height}`, width: '100%', role: 'img', 'aria-label': title, fill: 'currentColor', 'font-size': 12 });
  svg.style.maxWidth = `${WIDTH}px`;
  svg.style.display = 'block';
  return svg;
}

function barChart({ points, title }, format) {
  const row = 24;
  const svg = canvas(points.length * row + 4, title);
  const x = scale(points, 170, 450);
  points.forEach((point, i) => {
    const y = i * row + 4;
    const text = `${point.label}: ${format(point.value)}`;
    svg.appendChild(titled(svgElement('text', { x: 162, y: y + 13, 'text-anchor': 'end' }, shorten(point.label, 22)), text));
    svg.appendChild(titled(svgElement('rect', {
      x: Math.min(x(0), x(point.value)), y, width: Math.abs(x(point.value) - x(0)), height: 18, rx: 2, opacity: 0.6,
    }), text));
    svg.appendChild(svgElement('text', { x: WIDTH - 4, y: y + 13, 'text-anchor': 'end' }, format(point.value)));
  });
  svg.appendChild(svgElement('line', { x1: x(0), x2: x(0), y1: 0, y2: points.length * row + 4, stroke: 'currentColor', opacity: 0.5 }));
  return svg;
}

function lineChart({ points, title }, format) {
  const svg = canvas(220, title);
  const y = scale(points, 180, 16);
  const x = (i) => 90 + (i * 440) / (points.length - 1);
  const ticks = [...new Set([Math.min(0, ...points.map((p) => p.value)), Math.max(0, ...points.map((p) => p.value))])];
  for (const tick of ticks) {
    svg.appendChild(svgElement('line', { x1: 90, x2: 530, y1: y(tick), y2: y(tick), stroke: 'currentColor', opacity: 0.25 }));
    svg.appendChild(svgElement('text', { x: 82, y: y(tick) + 4, 'text-anchor': 'end' }, format(tick)));
  }
  svg.appendChild(svgElement('polyline', {
    points: points.map((p, i) => `${x(i)},${y(p.value)}`).join(' '), fill: 'none', stroke: 'currentColor', 'stroke-width': 2,
  }));
  const step = Math.ceil(points.length / 6);
  points.forEach((point, i) => {
    svg.appendChild(titled(svgElement('circle', { cx: x(i), cy: y(point.value), r: 3.5 }), `${point.label}: ${format(point.value)}`));
    if (i % step === 0) svg.appendChild(svgElement('text', { x: x(i), y: 204, 'text-anchor': 'middle' }, shorten(point.label, 10)));
  });
  return svg;
}

export function renderChart(analysis, format) {
  const data = chartData(analysis);
  if (!data) return null;
  const root = document.createElement('div');
  root.className = 'analysis-chart';
  const bar = document.createElement('div');
  const holder = document.createElement('div');
  const buttons = new Map();
  const show = (type) => {
    holder.replaceChildren(...(type === 'none' ? [] : [(type === 'line' ? lineChart : barChart)(data, format)]));
    for (const [name, button] of buttons) {
      button.setAttribute('aria-pressed', String(name === type));
      button.style.fontWeight = name === type ? '700' : '400';
    }
  };
  for (const [type, label] of Object.entries(LABELS)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.style.cssText = 'background:transparent;color:inherit;border:1px solid currentColor;border-radius:4px;padding:2px 8px;margin:0 6px 6px 0;cursor:pointer;font-size:0.8em';
    button.addEventListener('click', () => show(type));
    buttons.set(type, button);
    bar.appendChild(button);
  }
  root.append(bar, holder);
  show(data.type);
  return root;
}
