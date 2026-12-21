const MODES = {
  imageGen: { label: 'Crear imagen', placeholder: 'Describe la imagen que quieres crear...', typing: 'Creando la imagen...' },
  videoGen: { label: 'Crear video', placeholder: 'Describe el video que quieres crear...', typing: 'Preparando el video...' }
};

const DEFAULT_PLACEHOLDER = 'Escribe tu mensaje...';

let _current = null;
let _bar = null;
let _input = null;

function _render() {
  if (!_bar) return;
  _bar.textContent = '';
  if (!_current) {
    _bar.classList.add('hidden');
    if (_input) _input.placeholder = DEFAULT_PLACEHOLDER;
    return;
  }
  const mode = MODES[_current];
  const chip = document.createElement('span');
  chip.className = 'create-mode-chip';
  const name = document.createElement('span');
  name.textContent = mode.label;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'create-mode-close';
  close.title = 'Salir de este modo';
  close.textContent = '✕';
  close.addEventListener('click', clearCreateMode);
  chip.append(name, close);
  _bar.append(chip);
  _bar.classList.remove('hidden');
  if (_input) {
    _input.placeholder = mode.placeholder;
    _input.focus();
  }
}

export function setCreateMode(key) {
  _current = MODES[key] ? key : null;
  _render();
}

export function clearCreateMode() {
  _current = null;
  _render();
}

export function getCreateMode() {
  return _current ? { key: _current, ...MODES[_current] } : null;
}

export function initCreateMode({ bar, input, imageBtn, videoBtn, toolMenuPanel }) {
  _bar = bar;
  _input = input;
  const open = (key) => () => {
    toolMenuPanel.classList.add('hidden');
    setCreateMode(key);
  };
  imageBtn.addEventListener('click', open('imageGen'));
  videoBtn.addEventListener('click', open('videoGen'));
}
