import { renderChart } from './chartSvg.js';

const number = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2, useGrouping: 'always' });

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const format = (value) => (value === null || value === undefined ? '—' : typeof value === 'number' ? number.format(value) : String(value));

export function renderAnalysis(analysis) {
  if (!analysis || analysis.version !== 1 || !Array.isArray(analysis.columns) || !Array.isArray(analysis.rows)) return null;
  if (!analysis.columns.every(Boolean) || !analysis.rows.every(Array.isArray)) return null;

  const root = element('div', 'analysis');
  const sheet = analysis.source?.sheet && analysis.source.sheet !== 'CSV' ? ` · ${analysis.source.sheet}` : '';
  root.appendChild(element('div', 'analysis-title', `Calculado por Tempest · ${analysis.source?.name || ''}${sheet}: ${analysis.understood || ''}`));

  if (analysis.rows.length) {
    const scroller = element('div', 'analysis-scroll');
    const table = element('table', 'analysis-table');
    const head = table.createTHead().insertRow();
    for (const column of analysis.columns) head.appendChild(element('th', column.type === 'number' ? 'is-number' : '', column.label));
    const body = table.createTBody();
    for (const row of analysis.rows) {
      const tr = body.insertRow();
      row.forEach((value, i) => tr.appendChild(element('td', analysis.columns[i]?.type === 'number' ? 'is-number' : '', format(value))));
    }
    scroller.appendChild(table);
    root.appendChild(scroller);
    const chart = renderChart(analysis, format);
    if (chart) root.appendChild(chart);
  } else {
    root.appendChild(element('div', 'analysis-empty', 'Ninguna fila cumple esas condiciones.'));
  }

  for (const notice of Array.isArray(analysis.notices) ? analysis.notices : []) root.appendChild(element('div', 'analysis-notice', notice));
  return root;
}

export function showAnalysis(container, analysis) {
  const node = renderAnalysis(analysis);
  const content = node && container?.querySelector('.message-content');
  if (content) content.replaceChildren(node);
}
