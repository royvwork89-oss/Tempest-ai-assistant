'use strict';

const DEFAULT_ENGINE_ID = 'node-llama-cpp';

const CHAT_ENGINES = {
  'node-llama-cpp': { label: 'llama.cpp (incluido)', load: () => require('./nodeLlamaCpp.engine') },
  localai: { label: 'LocalAI', load: () => require('./localai.engine') }
};

function hasEngine(id) {
  return Object.prototype.hasOwnProperty.call(CHAT_ENGINES, id);
}

function getEngine(id = DEFAULT_ENGINE_ID) {
  if (!hasEngine(id)) throw new Error(`[engine] Motor de chat desconocido: "${id}"`);
  return CHAT_ENGINES[id].load();
}

// Un motor que no ejecuta chat (por ejemplo ollama, que es solo de Visión) cae en el motor por defecto.
function resolveChatEngineId(id) {
  return hasEngine(id) ? id : DEFAULT_ENGINE_ID;
}

async function listEngines() {
  const base = getEngine('node-llama-cpp');
  const localai = getEngine('localai');
  const install = await localai.inspectInstall();
  const statusText = { missing: 'No instalado', unverified: 'Sin verificar', mismatch: 'El sha256 no coincide', verified: 'Instalado y verificado' };
  return [
    {
      id: 'node-llama-cpp',
      label: CHAT_ENGINES['node-llama-cpp'].label,
      installed: true,
      usable: true,
      version: base.describe().version,
      note: 'Incluido en la app'
    },
    {
      id: 'localai',
      label: CHAT_ENGINES.localai.label,
      installed: install.installed,
      usable: install.status === 'verified',
      verification: install.status,
      version: install.version,
      note: statusText[install.status] || install.note,
      detail: install.note,
      checksumFile: install.checksumFile,
      port: install.port,
      exePath: install.exePath
    }
  ];
}

module.exports = { DEFAULT_ENGINE_ID, hasEngine, getEngine, resolveChatEngineId, listEngines };
