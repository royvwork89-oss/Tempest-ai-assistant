import { BASE_URL } from '../config.js';
import { fetchWithAuth } from './login.js';

const PERIODS = [['Hoy', 1], ['7 días', 7], ['30 días', 30]];
const COLUMNS = ['Consultas', 'Errores', 'Entrada', 'Salida', 'Tiempo'];
const NOTES = [
  'Tokens aproximados. No incluye títulos, documentos generados, transcripción ni doblaje.',
  'Este tablero muestra la actividad de cada persona.'
];

function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function dayString(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function periodRange(days, now = new Date()) {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
  return { from: dayString(from), to: dayString(now) };
}

const number = (value) => (Number.isFinite(value) ? value : 0);
const grouped = (value) => String(Math.round(number(value))).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');

export function duration(ms) {
  const total = Math.round(number(ms) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours) return `${hours} h ${minutes} min`;
  if (minutes) return `${minutes} min ${total % 60} s`;
  return `${total} s`;
}

function addInto(total, row) {
  for (const key of ['questions', 'errors', 'noModel', 'tokensIn', 'tokensOut', 'noTokens', 'ms', 'noTime']) {
    total[key] = (total[key] || 0) + number(row[key]);
  }
  return total;
}

export function groupUsage(rows) {
  const users = new Map();
  const total = addInto({}, {});
  for (const row of rows) {
    addInto(total, row);
    const key = JSON.stringify([row.userId, row.removed === true]);
    if (!users.has(key)) users.set(key, { userId: String(row.userId), removed: row.removed === true, total: {}, rows: [] });
    const user = users.get(key);
    addInto(user.total, row);
    user.rows.push(row);
  }
  for (const user of users.values()) {
    user.rows.sort((a, b) => String(b.day).localeCompare(String(a.day)) || String(a.label).localeCompare(String(b.label)));
  }
  return { total, users: [...users.values()].sort((a, b) => b.total.questions - a.total.questions) };
}

const values = (row) => [
  grouped(row.questions), grouped(row.errors), grouped(row.tokensIn), grouped(row.tokensOut), duration(row.ms)
];

function gaps(total) {
  return [
    total.noModel ? `${grouped(total.noModel)} sin modelo` : '',
    total.noTokens ? `${grouped(total.noTokens)} sin dato de tokens` : '',
    total.noTime ? `${grouped(total.noTime)} sin dato de tiempo` : ''
  ].filter(Boolean).join(' · ');
}

function userBlock(user) {
  const block = h('details', 'usage-user');
  const summary = h('summary');
  const name = user.removed ? `${user.userId} (usuario eliminado)` : user.userId;
  summary.append(h('span', 'usage-name', name), h('span', 'usage-figures',
    `${grouped(user.total.questions)} consultas · ≈${grouped(user.total.tokensIn)} entrada · ≈${grouped(user.total.tokensOut)} salida · ${duration(user.total.ms)}`));
  const table = h('table', 'usage-table');
  const head = h('tr');
  for (const title of ['Día', 'Función', ...COLUMNS]) head.appendChild(h('th', '', title));
  table.appendChild(head);
  for (const row of user.rows) {
    const line = h('tr');
    for (const value of [String(row.day), String(row.label), ...values(row)]) line.appendChild(h('td', '', value));
    table.appendChild(line);
  }
  block.append(summary, table);
  return block;
}

function renderResult(target, rows) {
  const { total, users } = groupUsage(rows);
  if (!users.length) {
    target.replaceChildren(h('p', 'settings-hint', 'Sin actividad en esas fechas.'));
    return;
  }
  const totals = h('div', 'usage-totals');
  values(total).forEach((value, index) => {
    const box = h('div', 'usage-total');
    box.append(h('strong', '', value), h('span', '', COLUMNS[index]));
    totals.appendChild(box);
  });
  target.replaceChildren(totals, h('p', 'settings-hint', gaps(total)), ...users.map(userBlock));
}

function build(root) {
  const section = h('div', 'settings-section');
  const periods = h('div', 'usage-controls');
  const range = h('div', 'usage-controls');
  const from = h('input', 'settings-input');
  const to = h('input', 'settings-input');
  from.type = 'date';
  to.type = 'date';
  const result = h('div');
  let request = 0;

  async function load(period) {
    const current = ++request;
    from.value = period.from;
    to.value = period.to;
    result.replaceChildren(h('p', 'settings-hint', 'Cargando…'));
    const fail = (text) => {
      if (current === request) result.replaceChildren(h('p', 'settings-hint', text));
    };
    try {
      const res = await fetchWithAuth(`${BASE_URL}/usage/summary?from=${encodeURIComponent(period.from)}&to=${encodeURIComponent(period.to)}`);
      if (res.status === 404) return fail('Actualiza el servidor para ver el uso.');
      const data = await res.json();
      if (!data.ok || !Array.isArray(data.rows)) return fail(data.error || 'No se pudo leer el uso.');
      if (current === request) renderResult(result, data.rows);
    } catch (error) {
      console.error('[usagePanel] no se pudo leer el uso:', error);
      fail('No se pudo leer el uso.');
    }
  }

  const buttons = PERIODS.map(([label, days]) => {
    const button = h('button', 'btn-secondary usage-period', label);
    button.type = 'button';
    button.addEventListener('click', () => load(periodRange(days)));
    periods.appendChild(button);
    return button;
  });
  const see = h('button', 'btn-secondary usage-period', 'Ver');
  see.type = 'button';
  see.addEventListener('click', () => load({ from: from.value, to: to.value }));
  range.append(h('span', 'settings-label', 'Del'), from, h('span', 'settings-label', 'al'), to, see);

  section.append(h('div', 'settings-section-title', 'Uso'), periods, range,
    ...NOTES.map((note) => h('p', 'settings-hint', note)), result);
  root.replaceChildren(section);
  return () => buttons[1].click();
}

export function initUsagePanel({ isAdmin }) {
  const nav = document.getElementById('settingsNavUsage');
  const root = document.getElementById('usagePanelRoot');
  if (!isAdmin || !nav || !root) return;
  nav.classList.remove('hidden');
  const refresh = build(root);
  nav.addEventListener('click', refresh);
  document.getElementById('settingsBtn')?.addEventListener('click', () => {
    if (!root.closest('.settings-panel').classList.contains('hidden')) refresh();
  });
}
