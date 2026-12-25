// Registro central de modelos disponibles por hardware.
// Mapea alias lógicos → modelo real de LocalAI.
//
// REGLA: nunca usar nombres de modelos directamente fuera de este archivo.
// Si cambia un modelo, solo se toca aquí.
//
// Alias lógicos disponibles:
//   general-fast       → conversación rápida, respuestas cortas
//   general-standard   → conversación de calidad, razonamiento general
//   explain-deep       → explicaciones detalladas, análisis
//   doc-read           → leer documentos adjuntos al chat (v3.1.0); modelo propio para esta tarea
//   coder-fast         → código simple, funciones, snippets
//   coder-heavy        → código complejo, arquitectura, múltiples archivos
//   coder-patch        → diff/patch quirúrgico, DeepSeek especializado
//   visual             → análisis de imagen, modelo multimodal (LLaVA)
//   fallback           → modelo de emergencia si todo falla

'use strict';

const MATRIX = {
  desktop: {
    'general-fast':     { modelId: 'hermes-q4',              provider: 'localai' },
    'general-standard': { modelId: 'qwen2.5-7b-q5',          provider: 'localai' },
    'explain-deep':     { modelId: 'llama-3.1-8b-q5',        provider: 'localai' },
    'doc-read':         { modelId: 'llama-3.1-8b-q5',        provider: 'localai' }, //   igual que explain-deep: sin cambio de comportamiento, escritorio sin probar
    'large-context':    { modelId: 'qwen2.5-14b-q3',         provider: 'localai' }, //   large-context      → análisis documental con ventana grande (32K)
    'coder-fast':       { modelId: 'hermes-q4',              provider: 'localai' },
    'coder-patch':      { modelId: 'deepseek-coder-6.7b-q6', provider: 'localai' },
    'coder-heavy':      { modelId: 'hermes-q5',              provider: 'localai' },
    'visual':           { modelId: 'qwen2.5-vl-7b-q4',       provider: 'localai' },
    'doc-search':       { modelId: 'bge-m3',                 provider: 'embedding' },
    'image-gen':        { modelId: 'z-image-turbo-q8',       provider: 'python' },
    'video-gen':        { modelId: 'wan22-ti2v-5b-q8',       provider: 'python' },
    'video-sound':      { modelId: 'mmaudio-large-44k-v2',   provider: 'python' },
    'dubbing-voice':    { modelId: 'chatterbox-mtl-v3',      provider: 'python' },
    'fallback':         { modelId: 'hermes-q5',              provider: 'localai' },
  },
  laptop: {
    'general-fast':     { modelId: 'qwen2.5-3b-q4',          provider: 'localai' }, //   rápido
    'general-standard': { modelId: 'qwen2.5-3b-q5',          provider: 'localai' }, //   moderado
    'explain-deep':     { modelId: 'llama-3.2-3b-q8',        provider: 'localai' }, //   inteligente — antes duplicaba qwen2.5-3b-q5, ver DECISIONS.md
    'doc-read':         { modelId: 'qwen2.5-3b-q5',          provider: 'localai' }, //   en las pruebas de v3.1.0 leyó el documento mejor que llama-3.2-3b-q8
    'coder-fast':       { modelId: 'qwen2.5-coder-3b-q8',    provider: 'localai' },
    'coder-heavy':      { modelId: 'qwen2.5-coder-3b-q8',    provider: 'localai' },
    'coder-patch':      { modelId: 'qwen2.5-coder-3b-q8',    provider: 'localai' },
    'visual':           { modelId: 'llava-1.6',              provider: 'localai' },
    'doc-search':       { modelId: 'bge-m3',                 provider: 'embedding' },
    'image-gen':        { modelId: 'sd15-fp16',              provider: 'python' },
    'video-gen':        { modelId: 'wan21-t2v-1.3b',         provider: 'python' },
    'dubbing-voice':    { modelId: 'chatterbox-mtl-v3',      provider: 'python' },
    'fallback':         { modelId: 'qwen2.5-3b-q4',          provider: 'localai' },
    'large-context':    { modelId: 'qwen2.5-3b-q5',          provider: 'localai' },
  },
};

/**
 * Resuelve un alias lógico al modelo real según el hardware.
 * Si el alias no existe en la matrix, usa el fallback del hardware.
 *
 * @param {string} alias        - Alias lógico (ej. 'coder-heavy')
 * @param {string} hardware     - Perfil de hardware ('desktop' | 'laptop')
 * @param {string[]} exclude    - ModelIds a excluir (usados por fallback manager)
 * @returns {{ modelId: string, provider: string, alias: string }}
 */
let _poolProvider = null;

// Permite que el perfil activo (profile.service.js) entregue su propia tabla.
// Devuelve null para usar la tabla de la clase de hardware.
function setPoolProvider(fn) {
  _poolProvider = typeof fn === 'function' ? fn : null;
}

function _poolFor(hardware) {
  const custom = _poolProvider ? _poolProvider(hardware) : null;
  return custom || MATRIX[hardware] || MATRIX.desktop;
}

function resolve(alias, hardware = 'desktop', exclude = []) {
  const pool = _poolFor(hardware);

  // Intentar con el alias solicitado
  const target = pool[alias];
  if (target && !exclude.includes(target.modelId)) {
    return { ...target, alias };
  }

  // Si el alias está excluido o no existe, usar fallback del hardware
  const fb = pool['fallback'];
  if (fb && !exclude.includes(fb.modelId)) {
    return { ...fb, alias: 'fallback' };
  }

  // Último recurso: primer modelo disponible que no esté excluido
  for (const [key, entry] of Object.entries(pool)) {
    if (!['python', 'embedding'].includes(entry.provider) && !exclude.includes(entry.modelId)) {
      return { ...entry, alias: key };
    }
  }

  // No hay ningún modelo disponible (situación crítica)
  throw new Error(`[capability.matrix] No hay modelos disponibles para hardware="${hardware}" con exclude=[${exclude.join(', ')}]`);
}

/**
 * Devuelve todos los modelIds disponibles para un hardware.
 * Útil para validar overrides manuales del frontend.
 *
 * @param {string} hardware
 * @returns {string[]}
 */
function getAvailableModelIds(hardware = 'desktop') {
  const pool = MATRIX[hardware] ?? MATRIX.desktop;
  return [...new Set(Object.values(pool).map(e => e.modelId))];
}

module.exports = { resolve, getAvailableModelIds, setPoolProvider, MATRIX };