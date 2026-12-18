import { BASE_URL } from '../config.js';
import { fetchWithAuth } from './login.js';

const TYPE_LABELS = { chat: 'Chat', vision: 'Visión', mmproj: 'mmproj', image: 'Imagen', 'video-model': 'Modelo de video', 'video-encoder': 'Codificador de video', 'video-vae': 'VAE de video' };

const BLOCKS = [
  { title: 'Modelos GGUF (chat y visión)', types: ['chat', 'vision'], empty: 'No hay modelos GGUF en la lista.' },
  { title: 'mmproj (pareja de los modelos de visión)', types: ['mmproj'], empty: 'No hay archivos mmproj en la lista.' },
  { title: 'Modelos de imagen (.safetensors)', types: ['image'], empty: 'No hay modelos de imagen en la lista.' },
  { title: 'Piezas de video (.safetensors)', types: ['video-model', 'video-encoder', 'video-vae'], empty: 'No hay archivos de video en la lista.' }
];

let _isAdmin = false;
let _notice = null;

export async function fetchLibrary() {
  const res = await fetchWithAuth(`${BASE_URL}/model-library`);
  const data = await res.json().catch(() => ({}));
  return res.ok && data.ok ? data.models : [];
}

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

async function _browse(input) {
  const chosen = await window.electronAPI.selectModelFile(input.value || undefined);
  if (chosen) input.value = chosen;
}

async function _run(action) {
  try {
    await action();
  } catch (err) {
    _notice = { text: err.message, error: true };
  }
  await renderModelLibrary();
}

function _pathForm({ submitText, withName, onSubmit }) {
  const form = _el('div', 'mp-voice mp-library-form hidden');
  const pathInput = _el('input', 'settings-input mp-voice-input mp-library-path');
  pathInput.placeholder = 'C:\\ruta\\modelo.gguf, mmproj.gguf o modelo.safetensors';
  const nameInput = _el('input', 'settings-input mp-voice-input mp-library-name');
  nameInput.placeholder = 'Nombre visible (opcional)';
  nameInput.maxLength = 60;
  const row = _el('div', 'mp-editor-actions');
  if (window.electronAPI?.selectModelFile) row.append(_button('Examinar…', () => _browse(pathInput)));
  row.append(_button('Cancelar', () => form.classList.add('hidden')));
  row.append(_button(submitText, () => _run(() => onSubmit(pathInput.value.trim().replace(/^"|"$/g, ''), nameInput.value.trim())), true));
  form.append(_el('div', 'settings-hint', 'Archivo .gguf, mmproj (.gguf) o .safetensors; la app reconoce el tipo (no se copia ni se renombra)'), pathInput);
  if (withName) form.append(nameInput);
  form.append(row);

  const open = async () => {
    form.classList.remove('hidden');
    if (window.electronAPI?.selectModelFile) await _browse(pathInput);
  };
  return { form, open };
}

function _row(model) {
  const row = _el('div', 'mp-row');
  const main = _el('div', 'mp-row-main');
  const size = model.sizeBytes ? ` · ${(model.sizeBytes / 1024 ** 3).toFixed(1)} GB` : '';
  const origin = model.source === 'added' ? 'agregado por ti' : 'carpeta de Tempest';
  const info = _el('div');
  info.append(
    _el('div', 'mp-row-name', model.name),
    model.exists
      ? _el('div', 'settings-hint', `${TYPE_LABELS[model.type] || 'Chat'} · ${origin}${size}`)
      : _el('div', 'mp-library-missing', 'No encontrado')
  );
  info.title = model.path;
  main.append(info);
  row.append(main);

  let relocate = null;
  if (_isAdmin && !model.exists) {
    relocate = _pathForm({
      submitText: 'Guardar ruta',
      withName: false,
      onSubmit: (filePath) => _send('PUT', `/model-library/${encodeURIComponent(model.id)}`, { path: filePath })
    });
    row.append(_button('Volver a buscar', relocate.open));
  }
  if (_isAdmin) row.append(_button('Quitar de la lista', () => _run(() => _send('DELETE', `/model-library/${encodeURIComponent(model.id)}`))));

  const wrapper = _el('div');
  wrapper.append(row);
  if (relocate) wrapper.append(relocate.form);
  return wrapper;
}

export async function renderModelLibrary(options = {}) {
  if (options.isAdmin !== undefined) _isAdmin = options.isAdmin;
  const root = document.getElementById('modelLibraryRoot');
  if (!root) return;
  if (!_isAdmin) {
    root.replaceChildren();
    return;
  }
  const models = await fetchLibrary();

  const add = _pathForm({
    submitText: 'Agregar',
    withName: true,
    onSubmit: async (filePath, name) => {
      const { model } = await _send('POST', '/model-library', { path: filePath, name });
      _notice = { text: `Modelo agregado: ${model.name}` };
    }
  });
  const blocks = BLOCKS.flatMap((block) => {
    const items = models.filter((m) => block.types.includes(m.type || 'chat'));
    const list = _el('div', 'mp-list');
    list.append(...items.map(_row));
    return [_el('div', 'settings-hint mp-library-block', block.title), items.length ? list : _el('p', 'settings-hint', block.empty)];
  });

  const children = [_el('div', 'settings-section-title', 'Mis modelos')];
  if (window.electronAPI?.isClient) {
    children.push(_el('p', 'settings-hint', 'Los modelos propios se agregan en el equipo servidor.'));
  } else {
    children.push(_button('+ Agregar modelo', add.open, true), add.form);
  }
  if (_notice) {
    children.push(_el('div', `mp-warning ${_notice.error ? 'mp-error' : 'mp-ok'}`, _notice.text));
    _notice = null;
  }
  children.push(...blocks);
  root.replaceChildren(...children);
}
