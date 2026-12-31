'use strict';

const { execFile } = require('child_process');

// Lo que node-llama-cpp exige dejar libre más lo que ocupa abrir CUDA.
const MARGIN_BYTES = 1024 ** 3;
const MIN_WINDOW = 2048;
const UNKNOWN_WINDOW = 4096;
const LARGEST_SUGGESTION = 16384;
const _estimates = new Map();
const _lastFits = new Map();

async function _needed(engine, modelPath, gpuLayers, contextSize) {
  const key = [modelPath, gpuLayers, contextSize].join('|');
  if (!_estimates.has(key)) {
    _estimates.set(key, (await engine.estimate({ modelPath, gpuLayers, contextSize })).gpuVramBytes);
  }
  return _estimates.get(key);
}

// En Windows, CUDA no descuenta lo que ocupan otros programas mientras Tempest no
// tenga un modelo cargado; nvidia-smi sí. null si no está o hay varias tarjetas.
function _systemFreeBytes() {
  return new Promise((resolve) => {
    execFile('nvidia-smi', ['--query-gpu=memory.free', '--format=csv,noheader,nounits'], { timeout: 2000, windowsHide: true }, (err, stdout) => {
      const values = err ? [] : String(stdout).trim().split(/\r?\n/);
      const free = values.length === 1 ? parseInt(values[0], 10) : NaN;
      resolve(Number.isFinite(free) ? free * 1024 ** 2 : null);
    });
  });
}

// VRAM que quedaría disponible: la libre más la del modelo cargado, que se
// reutiliza o se libera al cambiar.
async function _room(engine, systemFree) {
  const [{ vramFree }, system] = await Promise.all([engine.detectHardware(), systemFree()]);
  if (typeof vramFree !== 'number') return null;
  return Math.min(vramFree, system ?? vramFree) + (engine.getLoadedModelInfo()?.sizeBytes || 0);
}

// Mayor ventana entre la pedida y `floor` que cabe ahora mismo; sin datos de
// memoria, `normal`. Va antes de armar el texto: si la ventana baja después, el
// documento ya no cabría en ella. Con otra respuesta en curso (`busy`) la memoria
// que usa cuenta como ocupada y se va a soltar: vale la última medida en reposo.
async function fitWindow({ engine, modelPath, gpuLayers, wanted, normal, floor = normal, busy = false, systemFree = _systemFreeBytes }) {
  if (!(wanted > normal)) return wanted;
  const key = [modelPath, gpuLayers, wanted].join('|');
  if (busy) return _lastFits.get(key) || wanted;
  try {
    const room = await _room(engine, systemFree);
    if (room === null) return normal;
    let size = wanted;
    while (size > floor && await _needed(engine, modelPath, gpuLayers, size) + MARGIN_BYTES > room) size = Math.floor(size / 2);
    _lastFits.set(key, Math.max(size, floor));
    return _lastFits.get(key);
  } catch (err) {
    console.warn(`[WINDOW] no se pudo calcular la memoria (${err.message}); se usa la ventana normal`);
  }
  return normal;
}

// Sugerencia para el editor de perfiles, con la VRAM total del equipo.
async function suggestWindow({ engine, modelPath, gpuLayers, trainContext }) {
  const unknown = Math.min(trainContext || UNKNOWN_WINDOW, UNKNOWN_WINDOW);
  if (!trainContext) return unknown;
  try {
    const { vramTotal } = await engine.detectHardware();
    if (typeof vramTotal !== 'number') return unknown;
    for (let size = Math.min(trainContext, LARGEST_SUGGESTION); size > MIN_WINDOW; size = Math.floor(size / 2)) {
      if (await _needed(engine, modelPath, gpuLayers, size) <= vramTotal * 0.8) return size;
    }
    return Math.min(trainContext, MIN_WINDOW);
  } catch {
    return unknown;
  }
}

module.exports = { fitWindow, suggestWindow };
