'use strict';

const DEFAULT_ENGINE_ID = 'node-llama-cpp';

const CHAT_ENGINES = {
  'node-llama-cpp': { label: 'llama.cpp', load: () => require('./nodeLlamaCpp.engine') },
  localai: { label: 'LocalAI', load: () => require('./localai.engine') },
  ollama: { label: 'Ollama', load: () => require('./ollama.engine') }
};

function hasEngine(id) {
  return Object.prototype.hasOwnProperty.call(CHAT_ENGINES, id);
}

function getEngine(id = DEFAULT_ENGINE_ID) {
  if (!hasEngine(id)) throw new Error(`[engine] Motor de chat desconocido: "${id}"`);
  return CHAT_ENGINES[id].load();
}

// Un id sin adaptador de chat cae en el motor por defecto.
function resolveChatEngineId(id) {
  return hasEngine(id) ? id : DEFAULT_ENGINE_ID;
}

function engineLabel(id) {
  return CHAT_ENGINES[resolveChatEngineId(id)].label;
}

async function listEngines() {
  const base = getEngine('node-llama-cpp');
  const localai = getEngine('localai');
  const ollama = getEngine('ollama');
  const install = await localai.inspectInstall();
  const ollamaInstall = await ollama.inspectInstall();
  const python = await require('./python.runtime').getInfo();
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
    },
    {
      id: 'ollama',
      label: CHAT_ENGINES.ollama.label,
      installed: ollamaInstall.installed,
      usable: ollamaInstall.usable,
      serving: ollamaInstall.serving,
      version: ollamaInstall.version,
      note: ollamaInstall.note,
      url: ollamaInstall.url,
      exePath: ollamaInstall.exePath
    },
    {
      id: 'python',
      label: 'Python',
      functions: ['vision'],
      installed: python.installed,
      usable: python.ready,
      version: python.python ? python.python.version : null,
      note: python.ready ? 'Instalado' : (python.installed ? 'Falta descargar el modelo' : 'No instalado'),
      model: python.model,
      cuda: python.cuda,
      versions: python.versions,
      exePath: python.root
    }
  ];
}

module.exports = { DEFAULT_ENGINE_ID, hasEngine, getEngine, resolveChatEngineId, engineLabel, listEngines };
