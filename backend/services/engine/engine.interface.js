'use strict';

/**
 * @typedef {Object} HardwareInfo
 * @property {boolean} gpu              - true si hay aceleración por GPU disponible
 * @property {string|null} backend      - 'cuda' | 'vulkan' | 'metal' | null (solo CPU)
 * @property {string[]} deviceNames
 * @property {number|null} vramTotal    - bytes
 * @property {number|null} vramFree     - bytes
 * @property {string} [error]           - presente si no se pudo inicializar el motor
 */

/**
 * @typedef {Object} LoadedModelInfo
 * @property {string} path
 * @property {number} sizeBytes
 * @property {number} gpuLayers
 */

/**
 * Contrato que cumple todo motor de inferencia (hoy node-llama-cpp,
 * después llama-server). La interfaz de usuario y las rutas nunca hablan con
 * un motor directo: pasan por el gestor del ciclo de vida.
 *
 * @typedef {Object} Engine
 * @property {string} id
 * @property {() => {id: string, version: string|null}} describe
 * @property {() => Promise<HardwareInfo>} detectHardware
 * @property {(path: string) => Promise<Object>} inspectModel     - metadatos del archivo sin cargar el modelo
 * @property {(opts: {modelPath: string, gpuLayers?: number, contextSize?: number}) => Promise<{gpuVramBytes: number, cpuRamBytes: number, totalLayers: number}>} estimate
 * @property {(path: string, opts?: {gpuLayers?: number}) => Promise<void>} load
 * @property {() => Promise<void>} unload
 * @property {() => {status: 'loading'|'ready'|'error', error: string|null, progress: number}} getStatus
 * @property {() => LoadedModelInfo|null} getLoadedModelInfo
 * @property {(messages: Array, opts?: Object) => Promise<string>} generate
 * @property {(messages: Array, opts?: Object) => AsyncGenerator<string>} stream
 *   - opts.onFinish({reason}): 'length' si cortó por maxTokens, 'stop' si terminó solo, 'aborted' si se detuvo
 * @property {(text: string) => number} countTokens
 */

const REQUIRED_METHODS = [
  'describe', 'detectHardware', 'inspectModel', 'estimate', 'load', 'unload', 'getStatus',
  'getLoadedModelInfo', 'generate', 'stream', 'countTokens'
];

function assertEngine(engine) {
  if (!engine || typeof engine.id !== 'string') {
    throw new Error('[engine] El motor no declara un id');
  }
  const missing = REQUIRED_METHODS.filter((name) => typeof engine[name] !== 'function');
  if (missing.length > 0) {
    throw new Error(`[engine] El motor "${engine.id}" no implementa: ${missing.join(', ')}`);
  }
  return engine;
}

module.exports = { REQUIRED_METHODS, assertEngine };
