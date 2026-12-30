// Primer import a propósito — se auto-inicializa al cargarse (ver el
// archivo) y captura errores incluso de los módulos que se importan después.
import './modules/rendererLogger.js';

import { getChatHistory } from './api.js';
import { showAnalysis } from './modules/analysisView.js';

import { setActiveChat, getChatState } from './chatState.js';
import { addMessage, addDocumentCard, showErrorToast, addErrorMessage } from './ui.js';
import { showSources } from './modules/sourcesView.js';
import {
  HARDWARE_PROFILE,
  APP_MODE,
  MODEL_PROFILES,
  getLabel,
  renderLocalModels,
  refreshLocalActiveState,
  updateMenuTriggerLabel,
  setActiveProfileName,
  initHardwareProfile
} from './modules/models.js';
import { BASE_URL } from './config.js';

import {
  loadSidebar,
  loadChats,
  loadProjects,
  setPendingDelete,
  setPendingBulkDelete,
  getPendingDelete,
  getPendingBulkDelete,
  clearSelection,
  getSendingState,
  promptImportChat,
  promptImportProject
} from './modules/sidebar.js';

import { refreshAppliedPatches } from './modules/patchRenderer.js';
import { openProjectConfigModal } from './modules/projectConfig.js';
import { initModals } from './modules/modals.js';
import { initTranscription } from './modules/transcription.js';
import { initDubbing } from './modules/dubbing.js';
import { initAttachments, getAttachedFiles, clearAttachedFiles } from './modules/attachments.js';
import { initChat, ensureGeneralChatExists, autoResizeUserInput, isSendingMessage, resendMessage } from './modules/chat.js';
import { stampRow, syncDayBars } from './modules/messageTime.js';
import { showUsage, setUsageTotal } from './modules/messageUsage.js';
import { initMessageActions } from './modules/messageActions.js';
import { refreshChatDocuments } from './modules/chatDocuments.js';
import { initDevPanel, handleDebugEvent } from './modules/devPanel.js';
import { initSettings } from './modules/settings.js';
import { initSetupLock } from './modules/setupLock.js';
import { startEngineStatus, onEngineStatus, refreshEngineStatusNow } from './modules/engineStatus.js';
import { initWebSearch } from './modules/webSearch.js';
import { initLogin, getToken, getUser, logout, fetchWithAuth } from './modules/login.js';
import { makeUniqueChatTitle } from './modules/autoRename.js';
import { initFileLinks } from './modules/fileLinks.js';
import { initCreateMode } from './modules/createMode.js';
import { initDocumentFinder } from './modules/documentFinder.js';

const chatBox = document.getElementById('chatBox');
const userInput = document.getElementById('userInput');
const sendBtn = document.getElementById('sendBtn');
const typing = document.getElementById('typing');
const menuTrigger = document.getElementById('menuTrigger');
const smartMenuPanel = document.getElementById('smartMenuPanel');
const menuViewRoot = document.getElementById('menuViewRoot');
const menuViewLocal = document.getElementById('menuViewLocal');
const menuViewServices = document.getElementById('menuViewServices');
const menuViewOpenAI = document.getElementById('menuViewOpenAI');
const menuViewGoogle = document.getElementById('menuViewGoogle');
const toolMenuBtn = document.getElementById('toolMenuBtn');
const toolMenuPanel = document.getElementById('toolMenuPanel');
const addFileBtn = document.getElementById('addFileBtn');
const fileInput = document.getElementById('fileInput');
const transcriptionBtn = document.getElementById('transcriptionBtn');
const transcriptionModal = document.getElementById('transcriptionModal');
const transcriptionAudioInput = document.getElementById('transcriptionAudioInput');
const transcriptionMode = document.getElementById('transcriptionMode');
const transcriptionFormat = document.getElementById('transcriptionFormat');
const cancelTranscriptionBtn = document.getElementById('cancelTranscriptionBtn');
const processTranscriptionBtn = document.getElementById('processTranscriptionBtn');
const deleteConfirmModal = document.getElementById('deleteConfirmModal');
const deleteConfirmText = document.getElementById('deleteConfirmText');
const cancelDeleteBtn = document.getElementById('cancelDeleteBtn');
const confirmDeleteBtn = document.getElementById('confirmDeleteBtn');
const newProjectModal = document.getElementById('newProjectModal');
const newProjectNameInput = document.getElementById('newProjectNameInput');
const cancelNewProjectBtn = document.getElementById('cancelNewProjectBtn');
const confirmNewProjectBtn = document.getElementById('confirmNewProjectBtn');

let primaryModel = MODEL_PROFILES[HARDWARE_PROFILE][0].model;
let pendingAutoRename = null;

const assistantsState = {
  openai: { enabled: false, model: null },
  google: { enabled: false, model: null }
};

window.addEventListener('project-renamed', ({ detail }) => {
  if (pendingAutoRename?.projectId === detail.oldId) {
    pendingAutoRename = { ...pendingAutoRename, projectId: detail.newId };
  }
});

const sidebarDeps = {
  onLoadSidebar: () => loadSidebar(sidebarDeps),
  onLoadChatHistory: loadChatHistory,
  onRenderWelcomeScreen: renderWelcomeScreen,
  onSetPendingAutoRename: (val) => { pendingAutoRename = val; },
  onSetPendingBulkDelete: (val) => setPendingBulkDelete(val),
  onProjectModelChange: (model) => {
    if (!model || model === 'auto') return;
    primaryModel = model;
    updateMenuTriggerLabel(menuTrigger, primaryModel, assistantsState);
    refreshLocalActiveState(menuViewLocal, primaryModel);
    if (model === 'auto') primaryModel = 'auto';
  },
  deleteConfirmModal,
  deleteConfirmText,
  userInput
};

const chatDeps = {
  chatBox,
  typing,
  sendBtn,
  userInput,
  menuTrigger,
  HARDWARE_PROFILE,
  getPrimaryModel: () => primaryModel,
  onDebug: handleDebugEvent,
  getAssistantsState: () => assistantsState,
  updateMenuTriggerLabel,
  getAttachedFiles,
  clearAttachedFiles,
  loadSidebar,
  getSidebarDeps: () => sidebarDeps,
  getPendingAutoRename: () => pendingAutoRename,
  setPendingAutoRename: (val) => { pendingAutoRename = val; },
};

function showMenuView(viewName) {
  [menuViewRoot, menuViewLocal, menuViewServices, menuViewOpenAI, menuViewGoogle]
    .forEach(view => view.classList.add('hidden'));
  if (viewName === 'root') menuViewRoot.classList.remove('hidden');
  if (viewName === 'local') menuViewLocal.classList.remove('hidden');
  if (viewName === 'services') menuViewServices.classList.remove('hidden');
  if (viewName === 'openai') menuViewOpenAI.classList.remove('hidden');
  if (viewName === 'google') menuViewGoogle.classList.remove('hidden');
}

menuTrigger.addEventListener('click', () => {
  smartMenuPanel.classList.toggle('hidden');
  showMenuView('root');
});

document.querySelectorAll('[data-view]').forEach(btn => {
  btn.addEventListener('click', () => {
    showMenuView(btn.dataset.view);
    if (btn.dataset.view === 'local') refreshLocalModelsMenu();
  });
});

document.querySelectorAll('[data-back]').forEach(btn => {
  btn.addEventListener('click', () => showMenuView(btn.dataset.back));
});

// ─── Menú de modelos locales — se arma DESPUÉS de que HARDWARE_PROFILE esté
// resuelto (ver más abajo, tras `await initHardwareProfile()`). Si se arma
// acá arriba (código de nivel superior del módulo, se ejecuta antes que ese
// await), siempre usa el valor default ('desktop') de models.js sin importar
// cuál sea el perfil real — bug encontrado en vivo, ver DECISIONS.md →
// "Menú de modelos locales mostraba siempre la lista de desktop".
async function onLocalModelSelect(profileId) {
  if (profileId === 'back') { showMenuView('root'); return; }
  smartMenuPanel.classList.add('hidden');
  primaryModel = 'auto';
  let failure = '';
  try {
    const res = await fetchWithAuth(`${BASE_URL}/model-profiles/${encodeURIComponent(profileId)}/activate`, { method: 'POST' });
    if (!res.ok) failure = (await res.json()).error || 'No se pudo cambiar de perfil';
  } catch (err) {
    console.error('[app] no se pudo activar el perfil:', err.message);
  }
  refreshEngineStatusNow();
  await refreshLocalModelsMenu(failure);
  if (failure) {
    smartMenuPanel.classList.remove('hidden');
    showMenuView('local');
  }
}

updateMenuTriggerLabel(menuTrigger, primaryModel, assistantsState);
showMenuView('root');
refreshLocalActiveState(menuViewLocal, primaryModel);

document.querySelectorAll('.service-model').forEach(btn => {
  btn.addEventListener('click', () => {
    const service = btn.dataset.service;
    const model = btn.dataset.model;
    assistantsState[service].enabled = true;
    assistantsState[service].model = model;
    updateMenuTriggerLabel(menuTrigger, primaryModel, assistantsState);
    smartMenuPanel.classList.add('hidden');
  });
});

document.addEventListener('click', (e) => {
  if (!smartMenuPanel.contains(e.target) && !menuTrigger.contains(e.target))
    smartMenuPanel.classList.add('hidden');
  if (!toolMenuPanel.contains(e.target) && !toolMenuBtn.contains(e.target))
    toolMenuPanel.classList.add('hidden');
  document.querySelectorAll('.sidebar-context-menu').forEach(m => {
    if (!m.contains(e.target)) m.classList.add('hidden');
  });
});

toolMenuBtn.addEventListener('click', () => toolMenuPanel.classList.toggle('hidden'));

document.getElementById('newChatBtn').onclick = async () => {
  if (getSendingState()) return;
  setActiveChat({ projectId: 'general', chatId: null, mode: 'landing' });
  pendingAutoRename = null;
  renderWelcomeScreen();
  // Antes sin `await`: quedaba corriendo de fondo, sin orden garantizado
  // contra el propio `await loadSidebar(...)` que hace ensureGeneralChatExists()
  // al crear el chat real (ver chat.js) si el usuario mandaba el primer
  // mensaje rápido después de clickear "+ Nuevo chat" — dos refrescos de
  // sidebar en paralelo, candidato sospechoso para la burbuja de bienvenida
  // que quedaba pegada junto al mensaje real (ver DECISIONS.md). Con
  // `await`, este refresco termina antes de que el usuario pueda disparar
  // el segundo.
  await loadSidebar(sidebarDeps);
  userInput.focus();
};

// Importar al espacio general. La lógica vive en sidebar.js (promptImportChat)
// porque cada proyecto tiene su propio punto de entrada al mismo flujo — acá
// sólo cambia el destino.
document.getElementById('importChatBtn').onclick = () => {
  if (getSendingState()) return;
  promptImportChat('general', sidebarDeps);
};

document.getElementById('importProjectBtn').onclick = () => {
  if (getSendingState()) return;
  promptImportProject(sidebarDeps);
};

function renderWelcomeScreen() {
  chatBox.innerHTML = `
    <div class="welcome-screen">
      <h2>¿En qué puedo ayudarte?</h2>
      <p>Escribe un mensaje o usa una herramienta para iniciar un nuevo chat.</p>
    </div>
  `;
  refreshChatDocuments();
  setUsageTotal([]);
}

/**
 * Detecta si un mensaje guardado corresponde a una card de documento generado
 * (transcripción, documento exportado, etc.) y extrae sus datos para reconstruirla.
 * Formato esperado (ver transcription.js — documentSummary):
 *   📄 Documento generado
 *   Título · FORMATO
 *   ...
 *   [Ver documento](url)
 *   [Descargar](url)
 */
function parseDocumentCardMessage(content) {
  const text = String(content || '');
  if (!text.startsWith('📄 Documento generado')) return null;

  const titleLineMatch = text.match(/📄 Documento generado\n(.+?) · (\w+)/);
  const urlMatch = text.match(/\[Ver documento\]\((https?:\/\/[^\s)]+)\)/);
  const filenameMatch = text.match(/Archivo generado:\s*(\S+)/);

  if (!urlMatch) return null;

  const fileUrl = urlMatch[1];
  const filename = filenameMatch ? filenameMatch[1] : fileUrl.split('/').pop();
  const format = titleLineMatch ? titleLineMatch[2] : (filename.split('.').pop() || 'txt');
  const title = titleLineMatch ? titleLineMatch[1] : 'Documento';

  // previewText = todo el bloque entre el título y los links
  const previewMatch = text.match(/· \w+\n\n([\s\S]*?)\n\n\[Ver documento\]/);
  const previewText = previewMatch ? previewMatch[1] : '';

  return { title, format, filename, fileUrl, downloadUrl: fileUrl, previewText };
}

async function loadChatHistory() {
  try {
    if (chatBox.dataset.streaming === 'true' || chatBox.dataset.reloading === 'true') return;

    // Antes de pintar los mensajes: traer qué patches de este proyecto ya se
    // aplicaron, para que las tarjetas de patch del historial se dibujen con
    // el botón marcado. Tiene que ir ANTES del render, no después — si no, las
    // tarjetas ya se crearon consultando una lista vacía. Se espera a propósito
    // (no fire-and-forget) por el mismo motivo.
    await refreshAppliedPatches(getChatState().projectId);

    // chatId === 'default' es el placeholder del proyecto (ver
    // ensureGeneralChatExists en chat.js) — nunca debería tener contenido real
    // que mostrar. No pedirle historial al backend: se muestra la misma
    // pantalla de bienvenida que en "+ Nuevo chat". Es seguro porque todo
    // camino que agrega mensajes (enviar, transcribir) pasa antes por
    // ensureGeneralChatExists(), que para 'default' crea el chat real y
    // limpia la vista — la bienvenida no puede quedar pegada al mensaje.
    if (getChatState().chatId === 'default') {
      renderWelcomeScreen();
      refreshChatDocuments();
      return;
    }

    refreshChatDocuments();
    setUsageTotal([]);
    const requested = getChatState();
    const data = await getChatHistory();
    const current = getChatState();
    if (current.projectId !== requested.projectId || current.chatId !== requested.chatId) return;
    if (data.error === 'chat_missing') {
      setActiveChat({ projectId: 'general', chatId: null, mode: 'landing' });
      pendingAutoRename = null;
      renderWelcomeScreen();
      showErrorToast('Ese chat ya no existe.');
      await loadSidebar(sidebarDeps);
      return;
    }
    if (data.code === 'CHAT_DAMAGED') {
      chatBox.innerHTML = '';
      addErrorMessage(chatBox, data.error);
      return;
    }
    if (!data.ok || !Array.isArray(data.history)) return;
    chatBox.innerHTML = '';
    data.history.forEach(msg => {
      const sender = msg.role === 'user' ? 'Tú' : 'Tempest';
      const docCard = sender === 'Tempest' ? parseDocumentCardMessage(msg.content) : null;

      if (docCard) {
        stampRow(addDocumentCard(chatBox, docCard), msg.timestamp);
      } else {
        stampRow(addMessage(chatBox, sender, msg.content), msg.timestamp);
        showAnalysis(chatBox.lastElementChild, msg.analysis);
        showSources(chatBox.lastElementChild, msg.sources);
        showUsage(chatBox.lastElementChild, msg.usage, msg.role);
      }
    });
    syncDayBars(chatBox);
    setUsageTotal(data.history);
  } catch (error) {
    console.error('No se pudo cargar el historial:', error);
  }
}

await initLogin();
initFileLinks();
await initHardwareProfile();

// Recién acá HARDWARE_PROFILE tiene el valor real (persistido en
// app-settings.json, resuelto por el backend) — armar el menú de modelos
// locales antes de este punto siempre mostraba la lista de 'desktop' sin
// importar el perfil real. `refreshLocalModelsMenu` queda expuesta también
// para volver a armar el menú si el usuario cambia el perfil en vivo desde
// Configuración → Preferencias, sin tener que reiniciar la app.
async function refreshLocalModelsMenu(failure) {
  let items = [];
  let note = typeof failure === 'string' ? failure : '';
  try {
    const res = await fetchWithAuth(`${BASE_URL}/model-profiles`);
    const data = await res.json();
    items = (data.profiles || []).map(p => ({ id: p.id, label: p.name, active: p.active }));
    if (!items.length) note = 'No tienes perfiles de modelo autorizados.';
  } catch (err) {
    console.warn('[app] no se pudo leer la lista de perfiles:', err.message);
  }
  renderLocalModels(menuViewLocal, onLocalModelSelect, items, note);
  refreshLocalActiveState(menuViewLocal);
}
refreshLocalModelsMenu();
window.addEventListener('hardwareprofile-changed', refreshLocalModelsMenu);
let lastProfileSignature = null;
onEngineStatus((status) => {
  setActiveProfileName(status.activeProfileName);
  updateMenuTriggerLabel(menuTrigger, primaryModel, assistantsState);
  const signature = `${status.activeProfileId}|${status.pendingProfileId}`;
  if (signature === lastProfileSignature) return;
  lastProfileSignature = signature;
  refreshLocalModelsMenu();
});

renderWelcomeScreen();

initChat(chatDeps);

initMessageActions({
  chatBox,
  userInput,
  getAttachedFiles,
  resendMessage,
  autoResizeUserInput,
  isBusy: () => isSendingMessage() || getSendingState() || userInput.disabled
});

initCreateMode({
  bar: document.getElementById('createModeBar'),
  input: userInput,
  imageBtn: document.getElementById('createImageBtn'),
  videoBtn: document.getElementById('createVideoBtn'),
  toolMenuPanel
});

initDocumentFinder({
  bar: document.getElementById('documentBar'),
  panel: document.getElementById('documentFinderPanel'),
  input: userInput,
  button: document.getElementById('findDocumentBtn'),
  toolMenuPanel,
  otherModeButtons: [document.getElementById('createImageBtn'), document.getElementById('createVideoBtn')]
});

initAttachments({
  fileInput,
  addFileBtn,
  attachmentPreview: document.getElementById('attachmentPreview'),
  chatBox,
  toolMenuPanel
});

initTranscription({
  transcriptionBtn,
  transcriptionModal,
  transcriptionAudioInput,
  transcriptionMode,
  transcriptionFormat,
  cancelTranscriptionBtn,
  processTranscriptionBtn,
  toolMenuPanel,
  typing,
  sendBtn,
  userInput,
  isChatBusy: isSendingMessage
});

initDubbing({
  dubbingBtn: document.getElementById('dubbingBtn'),
  toolMenuPanel,
  isChatBusy: isSendingMessage
});

initModals({
  deleteConfirmModal,
  newProjectModal,
  newProjectNameInput,
  cancelDeleteBtn,
  confirmDeleteBtn,
  cancelNewProjectBtn,
  confirmNewProjectBtn,
  chatBox,
  fileInput,
  addFileBtn,
  toolMenuPanel,
  userInput,
  loadSidebar,
  getSidebarDeps: () => sidebarDeps,
  initAttachments,
  renderWelcomeScreen,
  setPendingAutoRename: (val) => { pendingAutoRename = val; }
});

const isAdmin = await initDevPanel();
await initSettings(isAdmin);
startEngineStatus();
initSetupLock(isAdmin);
await initWebSearch();
loadSidebar(sidebarDeps);