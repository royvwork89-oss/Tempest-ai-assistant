const MAX_SOURCES = 3;
const MAX_FRAGMENT = 600;
const MAX_NAME = 200;

const isText = (value, max) => typeof value === 'string' && value.length <= max;
const isPosition = (value) => Number.isInteger(value) && value > 0;

function isSource(source) {
  return !!source && source.v === 1
    && isText(source.file, MAX_NAME) && source.file.length > 0
    && isText(source.before, MAX_FRAGMENT) && isText(source.after, MAX_FRAGMENT)
    && isText(source.match, MAX_FRAGMENT) && source.match.length > 0
    && source.before.length + source.match.length + source.after.length <= MAX_FRAGMENT;
}

function place(source) {
  if (isText(source.sheet, MAX_NAME)) return isPosition(source.row) ? `hoja ${source.sheet}, fila ${source.row}` : `hoja ${source.sheet}`;
  return isPosition(source.page) ? `página ${source.page}` : '';
}

function renderSource(source) {
  const details = document.createElement('details');
  details.className = 'source-details';

  const summary = document.createElement('summary');
  summary.textContent = ['Frase en la que parece basarse', source.file, place(source)].filter(Boolean).join(' · ');

  const warning = document.createElement('p');
  warning.className = 'source-warning';
  warning.textContent = 'Compruébalo: puede no ser de donde salió el dato.';

  const fragment = document.createElement('p');
  fragment.className = 'source-fragment';
  const mark = document.createElement('mark');
  mark.textContent = source.match;
  fragment.append(source.before, mark, source.after);

  details.append(summary, warning, fragment);
  return details;
}

export function showSources(container, sources) {
  if (!Array.isArray(sources)) return;
  const actions = container?.querySelector('.message-actions');
  if (!actions) return;
  sources.filter(isSource).slice(0, MAX_SOURCES).forEach((source) => actions.before(renderSource(source)));
}
