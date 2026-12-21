import { BASE_URL } from '../config.js';
import { fetchWithAuth } from './login.js';

let _isAdmin = false;
let _notice = null;

async function _send(method, url, body) {
  const res = await fetchWithAuth(`${BASE_URL}${url}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

function _el(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function _button(text, onClick, primary = false) {
  const button = _el('button', `btn-secondary${primary ? ' mp-primary' : ''}`, text);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

async function _save(path) {
  try {
    const folder = await _send('PUT', '/models/folder', { path });
    _notice = folder.pendingPath
      ? { text: 'Guardado. El cambio se aplica al reiniciar Tempest.' }
      : { text: 'Esa es la carpeta en uso.' };
  } catch (err) {
    _notice = { text: err.message, error: true };
  }
  await renderModelsFolder();
}

function _previewBox(preview) {
  const box = _el('div', 'mp-folder-preview');
  const names = (items) => items.map((m) => `${m.label}${m.required ? ' (obligatorio)' : ''}`).join(', ');
  box.append(
    _el('div', 'mp-warning mp-ok', preview.found.length
      ? `Ya descargados en esa carpeta (${preview.found.length}): ${names(preview.found)}`
      : 'No hay ningún modelo recomendado en esa carpeta.'),
    _el('p', 'settings-hint', preview.missing.length ? `Faltan: ${names(preview.missing)}` : 'No falta ningún recomendado.'),
    _el('p', 'settings-hint', `Archivos .gguf o .safetensors sueltos: ${preview.looseFiles}. Con una carpeta propia Tempest no descarga nada solo. Los modelos de Ollama habrá que registrarlos otra vez, y eso ocupa más disco.`)
  );
  const actions = _el('div', 'mp-editor-actions');
  actions.append(_button('Cancelar', () => box.remove()), _button('Usar esta carpeta', () => _save(preview.path), true));
  box.append(actions);
  return box;
}

export async function renderModelsFolder(options = {}) {
  if (options.isAdmin !== undefined) _isAdmin = options.isAdmin;
  const root = document.getElementById('modelsFolderRoot');
  if (!root) return;
  if (!_isAdmin) {
    root.replaceChildren();
    return;
  }
  const title = _el('div', 'settings-section-title', 'Carpeta de modelos');
  if (window.electronAPI?.isClient) {
    root.replaceChildren(title, _el('p', 'settings-hint', 'La carpeta de modelos se cambia en el equipo servidor.'));
    return;
  }

  let folder;
  try {
    folder = await _send('GET', '/models/folder');
  } catch (err) {
    root.replaceChildren(title, _el('p', 'settings-hint', err.message));
    return;
  }

  const origin = { user: 'elegida por ti', env: 'variable MODELS_DIR', default: 'carpeta de fábrica' }[folder.origin];
  const children = [title, _el('div', 'mp-row-name mp-folder-path', folder.path), _el('p', 'settings-hint', `Aquí se descargan y se buscan los modelos (${origin}).`), _el('p', 'settings-hint', 'El modelo de voz (Whisper) se guarda siempre en la carpeta de fábrica y no cambia al elegir otra.')];
  if (!folder.available) {
    children.push(_el('div', 'mp-warning mp-error', 'Esa carpeta no está disponible (¿disco desconectado?). No se descarga nada: conéctalo y reinicia, o elige otra.'));
  }
  if (folder.pendingPath) {
    const pending = _el('div', 'mp-warning', `Al reiniciar se usará: ${folder.pendingPath}`);
    children.push(pending, window.electronAPI?.relaunchApp
      ? _button('Reiniciar ahora', () => window.electronAPI.relaunchApp(), true)
      : _el('p', 'settings-hint', 'Cierra y abre Tempest para aplicarlo.'));
  }
  if (_notice) {
    children.push(_el('div', `mp-warning ${_notice.error ? 'mp-error' : 'mp-ok'}`, _notice.text));
    _notice = null;
  }

  const input = _el('input', 'settings-input mp-voice-input mp-folder-input');
  input.placeholder = 'C:\\ruta\\de\\la\\carpeta';
  const slot = _el('div');
  const review = async (value) => {
    slot.replaceChildren();
    try {
      slot.append(_previewBox(await _send('POST', '/models/folder/preview', { path: value })));
    } catch (err) {
      slot.append(_el('div', 'mp-warning mp-error', err.message));
    }
  };
  const actions = _el('div', 'mp-editor-actions');
  if (window.electronAPI?.selectModelsFolder) {
    actions.append(_button('Cambiar…', async () => {
      const chosen = await window.electronAPI.selectModelsFolder(folder.path);
      if (!chosen) return;
      input.value = chosen;
      await review(chosen);
    }));
  }
  actions.append(_button('Revisar carpeta', () => review(input.value)));
  if (folder.origin === 'user' || (folder.pendingPath && folder.pendingPath !== folder.defaultPath)) {
    actions.append(_button('Restablecer la de fábrica', () => _save(null)));
  }
  children.push(input, actions, slot);
  root.replaceChildren(...children);
}
