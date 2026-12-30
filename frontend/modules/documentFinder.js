import { findDocuments } from '../api.js';
import { getChatState } from '../chatState.js';
import { getUser } from './login.js';
import { clearCreateMode } from './createMode.js';

const STORE_KEY = 'tempest.documentFocus';
const FIRST_PAGE = 10;
const MAX_RESULTS = 20;
const DEFAULT_PLACEHOLDER = 'Escribe tu mensaje...';
const SEARCH_PLACEHOLDER = 'Expediente, nombre, fecha o de qué trata...';

let _bar = null;
let _panel = null;
let _input = null;
let _button = null;
let _searching = null;
let _request = 0;
let _missing = null;
let _memory = {};

function load() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY)) || _memory;
  } catch {
    return _memory;
  }
}

function save(all) {
  _memory = all;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(all)); } catch { /* queda en memoria */ }
}

function where(state = getChatState()) {
  const projectId = state.projectId || 'general';
  const chatId = state.chatId || 'default';
  return { projectId, chatId, key: JSON.stringify([getUser()?.username || '', projectId, chatId]) };
}

export function getDocumentFocus() {
  const { projectId, key } = where();
  if (projectId === 'general') return null;
  return load()[key] || null;
}

export function focusConfig() {
  const focus = getDocumentFocus();
  return focus ? { focusFile: focus.relPath, focusItem: focus.itemId, focusToken: focus.token } : {};
}

// El primer mensaje desde la portada del proyecto crea el chat: la elección se va con él.
export function carryDocumentFocus(focus) {
  if (!focus) return;
  const all = load();
  const { projectId, key } = where();
  if (all[key]?.token === focus.token) return;
  delete all[JSON.stringify([getUser()?.username || '', projectId, 'default'])];
  all[key] = focus;
  save(all);
  render();
}

export function markDocumentMissing() {
  _missing = getDocumentFocus()?.token || null;
  render();
}

function clearFocus() {
  const all = load();
  delete all[where().key];
  save(all);
  _missing = null;
  render();
  _input?.focus();
}

export function isSearchingDocument() {
  return !!_searching && _searching === where().key;
}

export function startDocumentSearch() {
  if (where().projectId === 'general') return;
  clearCreateMode();
  _searching = where().key;
  _panel.textContent = '';
  _panel.classList.add('hidden');
  render();
  _input.focus();
}

export function stopDocumentSearch() {
  _searching = null;
  _request++;
  if (_panel) {
    _panel.textContent = '';
    _panel.classList.add('hidden');
  }
  render();
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function action(label, onClick, className = 'finder-action') {
  const button = element('button', className, label);
  button.type = 'button';
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick(button);
  });
  return button;
}

function chip(text, title, onClose, extraClass = '') {
  const box = element('span', `create-mode-chip ${extraClass}`.trim());
  const name = element('span', 'finder-chip-name', text);
  name.title = title;
  const close = action('✕', onClose, 'create-mode-close');
  close.title = 'Salir';
  box.append(name, close);
  return box;
}

function render() {
  if (!_bar) return;
  const { projectId } = where();
  _button.classList.toggle('hidden', projectId === 'general');
  const focus = getDocumentFocus();
  _bar.textContent = '';
  if (focus) {
    const missing = _missing === focus.token;
    _bar.append(chip(`Solo: ${focus.name}${missing ? ' (ya no está)' : ''}`, focus.relPath, clearFocus, missing ? 'finder-chip-missing' : ''));
  }
  if (isSearchingDocument()) _bar.append(chip('Buscar documento', 'Lo que escribas va al buscador, no al modelo', stopDocumentSearch));
  _bar.classList.toggle('hidden', !_bar.childElementCount);
  if (isSearchingDocument()) _input.placeholder = SEARCH_PLACEHOLDER;
  else if (_input.placeholder === SEARCH_PLACEHOLDER) _input.placeholder = DEFAULT_PLACEHOLDER;
}

function choose(result) {
  const all = load();
  all[where().key] = { itemId: result.itemId, relPath: result.relPath, name: result.name, token: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` };
  save(all);
  _missing = null;
  stopDocumentSearch();
  _input.focus();
}

function row(result) {
  const item = element('li', 'finder-item');
  const folder = result.relPath.split('/').slice(0, -1).join('/');
  item.append(element('div', 'finder-name', result.name));
  if (folder) item.append(element('div', 'finder-folder', folder));
  if (result.line) item.append(element('div', 'finder-line', result.line));
  item.append(element('div', 'finder-reason', result.reason));
  if (result.ocrPages) item.append(element('div', 'finder-warning', `Escaneado: solo se leyeron las primeras ${result.ocrPages} páginas.`));
  const head = element('pre', 'finder-head hidden', result.head || 'No hay texto leído de este archivo.');
  const actions = element('div', 'finder-actions');
  if (result.head) actions.append(action('Preguntar sobre este', () => choose(result), 'finder-action finder-primary'));
  actions.append(action('Ver inicio', (button) => {
    const hidden = head.classList.toggle('hidden');
    button.textContent = hidden ? 'Ver inicio' : 'Ocultar inicio';
  }));
  item.append(actions, head);
  return item;
}

function headline(data) {
  const read = data.files - data.unread;
  if (data.files === 0) return 'Este proyecto no tiene archivos que leer.';
  if (data.results.length === 0) return `No encontré ese dato en el texto leído de ${read} archivo(s)${data.unread ? ` (${data.unread} sin leer)` : ''}.`;
  const many = data.total > FIRST_PAGE;
  const narrow = many ? ` Añade otro dato (nombre, fecha o número) para acotar.` : '';
  const shown = data.total > data.results.length ? ` Muestro ${data.results.length}.` : '';
  if (data.kind === 'exact') return `${data.total === 1 ? 'Coincide 1 archivo' : `Coinciden ${data.total} archivos`}.${shown}${narrow}`;
  if (data.kind === 'similar') return `No hay coincidencia exacta. Esto se parece (${data.total}).${shown}${narrow}`;
  const how = data.kind === 'words' ? 'Coincidencias por palabras' : 'Ordenados por parecido con tu descripción';
  return `${how}. Puede que ninguno sea el que buscas.`;
}

function paint(data, query) {
  _panel.textContent = '';
  const top = element('div', 'finder-top');
  top.append(element('div', 'finder-query', `Búsqueda: ${query}`), action('Cerrar', stopDocumentSearch));
  _panel.append(top, element('p', 'finder-status', headline(data)));
  if (data.indexing) _panel.append(element('p', 'finder-warning', 'Resultado parcial: todavía estoy preparando la búsqueda por significado.'));
  else if (data.partial) _panel.append(element('p', 'finder-warning', 'Resultado parcial: la búsqueda por significado no está disponible para todos los archivos.'));

  const list = element('ul', 'finder-list');
  data.results.forEach((result, i) => {
    const item = row(result);
    if (i >= FIRST_PAGE) item.classList.add('hidden');
    list.append(item);
  });
  _panel.append(list);

  const footer = element('div', 'finder-actions');
  if (data.results.length > FIRST_PAGE) {
    footer.append(action('Ver más', (button) => {
      list.querySelectorAll('.finder-item.hidden').forEach((item) => item.classList.remove('hidden'));
      button.remove();
    }));
  }
  if (data.kind === 'exact' || (data.kind === 'none' && data.files > 0)) {
    footer.append(action('Ver parecidos', () => searchDocuments(query, { similar: true })));
  }
  _panel.append(footer);

  if (data.unread > 0 && data.unreadFiles?.length) {
    const details = element('details', 'finder-unread');
    details.append(element('summary', '', `${data.unread} archivo(s) sin leer`));
    details.append(element('div', 'finder-folder', data.unreadFiles.join(' · ')));
    _panel.append(details);
  }
  _panel.scrollTop = 0;
}

export async function searchDocuments(text, { similar = false } = {}) {
  const query = String(text || '').trim();
  if (!query || !isSearchingDocument()) return;
  const { projectId, key } = where();
  const request = ++_request;
  _panel.textContent = '';
  _panel.append(element('p', 'finder-status', 'Buscando...'));
  _panel.classList.remove('hidden');
  let data;
  try {
    data = await findDocuments(projectId, { query, limit: MAX_RESULTS, similar });
  } catch (error) {
    console.error('[buscador] no se pudo buscar:', error.message);
    data = { ok: false };
  }
  if (request !== _request || where().key !== key) return;
  if (!data.ok) {
    _panel.textContent = '';
    _panel.append(element('p', 'finder-warning', data.error || 'No pude buscar. Comprueba que el servidor esté activo.'), action('Cerrar', stopDocumentSearch));
    return;
  }
  paint(data, query);
}

export function initDocumentFinder({ bar, panel, input, button, toolMenuPanel, otherModeButtons }) {
  _bar = bar;
  _panel = panel;
  _input = input;
  _button = button;
  button.addEventListener('click', () => {
    toolMenuPanel.classList.add('hidden');
    startDocumentSearch();
  });
  otherModeButtons.forEach((other) => other.addEventListener('click', stopDocumentSearch));
  window.addEventListener('active-chat-changed', () => {
    if (_searching && _searching !== where().key) stopDocumentSearch();
    else render();
  });
  window.addEventListener('project-renamed', ({ detail }) => {
    const all = load();
    for (const key of Object.keys(all)) {
      const [user, projectId, chatId] = JSON.parse(key);
      if (projectId !== detail.oldId) continue;
      all[JSON.stringify([user, detail.newId, chatId])] = all[key];
      delete all[key];
    }
    save(all);
    render();
  });
  render();
}
