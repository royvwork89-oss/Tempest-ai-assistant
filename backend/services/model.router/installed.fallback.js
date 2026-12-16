'use strict';

const fs = require('fs');
const { resolve } = require('./capability.matrix');

const CHAT_ORDER = ['general-fast', 'general-standard', 'explain-deep', 'doc-read', 'fallback'];
const CODE_ORDER = ['coder-fast', 'coder-heavy', 'coder-patch', ...CHAT_ORDER];

function _fileExists(modelId) {
  return fs.existsSync(require('../localai.service').resolveModelPath(modelId));
}

function _installed(modelId, isInstalled) {
  try {
    return !!isInstalled(modelId);
  } catch {
    return false;
  }
}

// Si el modelo elegido en automático no está descargado, usa otro de la misma
// tabla que sí lo esté. Sin ninguno, devuelve el original para que el aviso de
// descarga siga saliendo.
function pickInstalled(decision, hardware, isInstalled = _fileExists) {
  if (decision.fn || decision.alias === 'visual' || _installed(decision.modelId, isInstalled)) return decision;

  const order = String(decision.alias).startsWith('coder') ? CODE_ORDER : CHAT_ORDER;
  for (const alias of order) {
    const candidate = resolve(alias, hardware);
    if (_installed(candidate.modelId, isInstalled)) {
      return { ...candidate, alias: decision.alias, replaced: decision.modelId };
    }
  }
  return decision;
}

function resolveInstalled(alias, hardware, isInstalled) {
  return pickInstalled(resolve(alias, hardware), hardware, isInstalled);
}

module.exports = { pickInstalled, resolveInstalled };
