import {
  sendChatMessage,
  getChatHistory,
  createChat,
  generateDocument,
  saveMessageToHistory
} from '../api.js';
import { tryAutoRename } from './autoRename.js';
import { getWebSearchConfig } from './webSearch.js';

import { setActiveChat, getChatState } from '../chatState.js';
import { progressLabel } from './messageRenderer.js';
import { showSources } from './sourcesView.js';
import { stampRow, syncDayBars } from './messageTime.js';
import { showUsage, addUsageTurn } from './messageUsage.js';
import { showAnalysis } from './analysisView.js';
import {
  addMessage,
  addDocumentCard,
  addVisionUnavailableCard,
  addAttachmentTruncatedNotice,
  addAttachmentScopeNotice,
  addChatDocumentsNotice,
  addOutputTruncatedNotice,
  addResidencyNotice, addRouteNotice,
  showErrorToast,
  addErrorMessage
} from '../ui.js';
import { createStreamingBubble, finalizeStreamingBubble } from './streaming.js';
import { refreshChatDocuments } from './chatDocuments.js';
import { setSendingState, moveChatToTop } from './sidebar.js';
import { getCreateMode, clearCreateMode } from './createMode.js';
import { isSearchingDocument, searchDocuments, getDocumentFocus, focusConfig, carryDocumentFocus, markDocumentMissing } from './documentFinder.js';
import { abortCurrentStream } from '../api.js';
import { detectDocumentRequest } from './documentRequest.js';

// Códigos de rechazo esperado de Patch Mode. El backend ya manda un mensaje
// redactado para el usuario y explica la acción a tomar (moverse al proyecto
// correcto, adjuntar el archivo, reindexar), así que se muestra tal cual en
// vez de reemplazarlo por un error genérico. Si se agrega un rechazo nuevo en
// el backend, sumar su código acá.
const PATCH_REJECTION_CODES = new Set(['patch_no_context', 'patch_no_grounding']);

let _deps = null;
let _sending = false;

function showTime(chatBox, row, value) {
  stampRow(row, value);
  syncDayBars(chatBox);
}

const ICON_SEND = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M3.478 2.405a.75.75 0 0 0-.926.94l2.432 7.905H13.5a.75.75 0 0 1 0 1.5H4.984l-2.432 7.905a.75.75 0 0 0 .926.94 60.519 60.519 0 0 0 18.445-8.986.75.75 0 0 0 0-1.218A60.517 60.517 0 0 0 3.478 2.405z"/></svg>`;
const ICON_STOP = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>`;


export function isSendingMessage() {
  return _sending;
}

export function initChat(deps) {
  _deps = deps;

  const { userInput, sendBtn } = deps;

  userInput.addEventListener('input', autoResizeUserInput);
  userInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      sendMessage();
    }
  });

  sendBtn.addEventListener('click', (event) => {
    event.preventDefault();
    if (_sending) {
      abortCurrentStream();
    } else {
      sendMessage();
    }
  });
}

export function autoResizeUserInput() {
  const { userInput } = _deps;
  userInput.style.height = 'auto';
  const maxHeight = 400;
  const newHeight = Math.min(userInput.scrollHeight, maxHeight);
  userInput.style.height = `${newHeight}px`;
  userInput.style.overflowY = userInput.scrollHeight > maxHeight ? 'auto' : 'hidden';
}

export async function ensureGeneralChatExists() {
  const { chatBox, loadSidebar, getSidebarDeps, getPendingAutoRename, setPendingAutoRename } = _deps;
  const state = getChatState();
  // chatId === 'default' es el chat placeholder que createProject() genera
  // automáticamente al crear el proyecto (memory.service.js) — sidebar.js ya
  // lo excluye de la lista de chats visibles porque no es un chat real, es
  // solo el estado en blanco que se muestra al seleccionar la carpeta del
  // proyecto. Sin este chequeo, cualquier mensaje escrito ahí se guardaba
  // para siempre en ese mismo chat 'default' compartido en vez de crear un
  // chat nuevo — el "chat fantasma" que siempre está ahí sin nombre.
  if (state.chatId && state.chatId !== 'default' && state.mode !== 'landing') return;

  const id = 'chat-' + Date.now();
  const pending = getPendingAutoRename();
  if (pending && pending.chatId === null)
    setPendingAutoRename({ ...pending, chatId: id });

  const targetProjectId = state.projectId || 'general';
  const created = await createChat(id, targetProjectId);
  if (!created?.ok) throw new Error(created?.message || created?.error || 'No se pudo crear el chat');
  setActiveChat({ projectId: targetProjectId, chatId: id, mode: targetProjectId === 'general' ? 'chat' : 'project' });

  setPendingAutoRename({ type: 'chat', projectId: targetProjectId, chatId: id });

  await loadSidebar(getSidebarDeps());
  chatBox.innerHTML = '';
}


export function resendMessage(text) {
  return sendMessage(text);
}

async function sendMessage(override = null) {
  if (_sending) return;
  if (typeof override !== 'string' && isSearchingDocument()) {
    const query = _deps.userInput.value.trim();
    if (!query) return;
    _deps.userInput.value = '';
    autoResizeUserInput();
    searchDocuments(query);
    return;
  }
  _sending = true;

  const {
    chatBox, typing, sendBtn, userInput,
    getPrimaryModel, getAssistantsState,
    HARDWARE_PROFILE,
    menuTrigger,
    updateMenuTriggerLabel,
    getAttachedFiles, clearAttachedFiles,
    loadSidebar, getSidebarDeps,
    getPendingAutoRename, setPendingAutoRename,
  } = _deps;

  const isResend = typeof override === 'string';
  const message = (isResend ? override : userInput.value).trim();
  const files = isResend ? [] : getAttachedFiles();
  const createMode = isResend ? null : getCreateMode();

  if (!message && files.length === 0) {
    _sending = false;
    setSendingState(false);
    sendBtn.classList.remove('stop-mode');
    sendBtn.innerHTML = ICON_SEND;
    sendBtn.disabled = false;
    userInput.disabled = false;
    return;
  }

  if (createMode && files.length > 0) {
    showErrorToast(`Quita los archivos adjuntos: ${createMode.label} solo usa texto.`);
    _sending = false;
    setSendingState(false);
    sendBtn.classList.remove('stop-mode');
    sendBtn.innerHTML = ICON_SEND;
    sendBtn.disabled = false;
    userInput.disabled = false;
    return;
  }

  const focus = createMode ? null : getDocumentFocus();
  if (focus && files.length > 0) {
    showErrorToast('Con un documento elegido no se adjuntan archivos: sal con ✕ o quita los adjuntos.');
    _sending = false;
    setSendingState(false);
    return;
  }

  setSendingState(true);
  try {
    await ensureGeneralChatExists();
  } catch (error) {
    console.error('[chat] no se pudo crear el chat:', error);
    showErrorToast('No se pudo crear el chat.');
    _sending = false;
    setSendingState(false);
    return;
  }
  carryDocumentFocus(focus);
  const sentChat = getChatState();
  moveChatToTop(sentChat.projectId || 'general', sentChat.chatId);

  const primaryModel = getPrimaryModel();

  const config = {
    primaryModel,
    autoProfile: 'balanceado',
    hardwareProfile: HARDWARE_PROFILE,
    ...(createMode ? { forceFunction: createMode.key } : focusConfig()),
    assistants: Object.entries(getAssistantsState()).map(([provider, s]) => ({ provider, ...s })),
    ...getWebSearchConfig()
  };

  const visibleMessage = files.length > 0
    ? `${message || 'Analiza los archivos adjuntos.'}\n\n📎 Archivos adjuntos: ${files.map(file => file.name).join(', ')}`
    : message;

  const userRow = addMessage(chatBox, 'Tú', visibleMessage);
  userRow.dataset.sourceText = message;
  if (files.length > 0) userRow.dataset.hadFiles = '1';
  if (createMode) userRow.dataset.createMode = createMode.key;
  showTime(chatBox, userRow, new Date());

  if (!isResend) {
    userInput.value = '';
    autoResizeUserInput();
    clearCreateMode();
  }

  const documentRequest = createMode ? null : detectDocumentRequest(message);

  typing.textContent = documentRequest
    ? `Generando documento ${documentRequest.format.toUpperCase()}...`
    : (createMode ? createMode.typing : 'Tempest está pensando...');

  setSendingState(true);
  sendBtn.classList.add('stop-mode');
  sendBtn.innerHTML = ICON_STOP;
  sendBtn.title = 'Detener respuesta';
  userInput.disabled = true;

  try {
    if (documentRequest && files.length === 0) {
      // Captura el chat destino ANTES del await — mismo motivo que en
      // transcription.js: evita guardar en el chat equivocado si el usuario
      // navega mientras el documento se genera.
      const targetChat = getChatState();

      // BUG REAL, encontrado en pruebas de v3.0.0: `/document/generate` es un
      // endpoint aparte de chat.controller.js (el que sí guarda mensajes
      // automáticamente en el historial en cada request normal) — acá nadie
      // guardaba ni el mensaje del usuario ni la respuesta. El PDF/DOCX se
      // generaba y se veía bien en el momento, pero al recargar el chat
      // aparecía vacío — el archivo seguía existiendo en disco, solo se
      // perdía la tarjeta. Fix: guardar los dos mensajes a mano, mismo
      // patrón que ya usa transcription.js (`documentSummary` +
      // `saveMessageToHistory`), para que `parseDocumentCardMessage()` en
      // app.js pueda reconstruir la tarjeta al volver a cargar el historial.
      saveMessageToHistory('user', message, targetChat)
        .catch(err => console.error('[chat] no se pudo guardar mensaje de usuario (documento):', err.message));

      const data = await generateDocument(message, documentRequest.format, config);

      if (data.ok && data.document) {
        showTime(chatBox, addDocumentCard(chatBox, data.document), new Date());
        addUsageTurn(null);

        const documentSummary = [
          '📄 Documento generado',
          `${data.document.title || 'Documento'} · ${String(data.document.format || '').toUpperCase()}`,
          '',
          data.document.previewText || '',
          '',
          `[Ver documento](${data.document.fileUrl})`,
          `[Descargar](${data.document.downloadUrl || data.document.fileUrl})`
        ].join('\n');

        saveMessageToHistory('assistant', documentSummary, targetChat)
          .catch(err => console.error('[chat] no se pudo guardar mensaje de documento:', err.message));

        tryAutoRename({
          getPendingAutoRename, setPendingAutoRename,
          loadSidebar, getSidebarDeps,
          titleText: message.trim() || (files.length > 0 ? files.map(f => f.name).join(', ') : '')
        }).catch(err => console.error('[chat] tryAutoRename falló:', err.message));
      } else {
        addErrorMessage(chatBox, 'No pude generar el documento: ' + (data.error || 'Error desconocido'));
      }
      return; // el finally se ejecuta igual
    }

    const { row: replyRow, bubble, rawEl } = createStreamingBubble(chatBox);
    let fullText = '';

    // Capturar el estado de pendingAutoRename ANTES de lanzar el stream
    const pendingAtLaunch = getPendingAutoRename();
    const titleText = message.trim() || (files.length > 0 ? files.map(f => f.name).join(', ') : '');

    // Lanzar generación de título en paralelo al stream — sin loadSidebar
    const titlePromise = pendingAtLaunch
      ? tryAutoRename({
        getPendingAutoRename, setPendingAutoRename,
        loadSidebar: null,
        getSidebarDeps,
        titleText,
        usedModel: null
      }).catch(err => console.error('[chat] tryAutoRename paralelo falló:', err.message))
      : Promise.resolve();

    try {
      const data = await sendChatMessage(
        message || 'Analiza los archivos adjuntos.',
        config,
        files,
        (token) => {
          fullText += token;
          rawEl.textContent = fullText;
          chatBox.scrollTo({ top: chatBox.scrollHeight, behavior: 'smooth' });
        },
        (model) => {
          if (model && primaryModel === 'auto') {
            updateMenuTriggerLabel(menuTrigger, 'auto', getAssistantsState(), model);
          }
        },
        (debug) => {
          if (_deps.onDebug) _deps.onDebug(debug);
        },
        (switchingModel) => {
          typing.textContent = `Cambiando a ${switchingModel || 'nuevo modelo'}...`;
        },
        (waiting) => {
          typing.textContent = waiting
            ? 'Tempest está ocupado con otra respuesta. Tu mensaje está en cola...'
            : 'Tempest está pensando...';
        },
        (progress) => {
          const label = progressLabel(progress);
          if (label) typing.textContent = label;
        }
      );

      // `sendChatMessage()` no re-lanza AbortError si el corte pasa ANTES de
      // recibir el primer byte del stream (ver api.js) — devuelve
      // `{ ok: 'aborted' }` normal, que entra por este camino de "éxito" en
      // vez de por el catch de abajo (línea ~283, que sí sabe borrar la
      // burbuja vacía). Sin este chequeo, un Stop disparado durante el
      // cambio de modelo (fullText todavía vacío) dejaba una burbuja
      // "Tempest" pegada en el chat para siempre, sin texto ni error. Mismo
      // criterio que ya existía en el catch: burbuja vacía se borra, burbuja
      // con contenido parcial se finaliza normal. Ver DECISIONS.md.
      // Burbuja vacía = burbuja que se borra. Dos casos llegan acá sin texto:
      // el Stop temprano (ver DECISIONS.md) y, desde ahora, la imagen sin
      // visión disponible — el backend corta antes de invocar al modelo, así
      // que no llega ni un token y la respuesta es la tarjeta de abajo. Sin
      // esto quedaría una burbuja "Tempest" vacía colgada arriba del aviso.
      const finishedAt = data.finishedAt || new Date();
      showTime(chatBox, userRow, data.sentAt);
      showUsage(userRow, data.usage, 'user');
      if (!fullText && (data.ok === 'aborted' || data.visionUnavailable)) {
        bubble.remove();
      } else {
        finalizeStreamingBubble(bubble, rawEl, data.replacedReply || fullText);
        showTime(chatBox, replyRow, finishedAt);
        showUsage(replyRow, data.usage, 'assistant');
        showAnalysis(bubble, data.analysis);
        showSources(bubble, data.sources);
      }
      if (fullText || data.ok === true) addUsageTurn(data.usage);

      // Alguna imagen adjunta necesitaba análisis visual y no estaba
      // disponible. El aviso lo dibujamos nosotros, después de la respuesta
      // del modelo: el modelo solo dice que no pudo analizarla (frase corta,
      // ver image.extractor.js) y esta tarjeta explica qué falta y trae el
      // enlace de descarga. Ver DECISIONS.md.
      if (data.visionUnavailable) {
        showTime(chatBox, addVisionUnavailableCard(chatBox, data.visionOff, data.visionMissing), finishedAt);
      }

      // Avisos sobre el pedido, no sobre el contenido. Van antes de la burbuja
      // de respuesta (ver ui.js → placeNotice) para que se lean junto con ella.
      if (data.documents) {
        // Camino de documentos del chat (v3.1.0): el aviso sale de lo que el
        // backend dice que envió; el texto "valen solo para este mensaje" NO
        // aplica porque los documentos quedan guardados en el chat.
        addChatDocumentsNotice(chatBox, data.documents, bubble);
        refreshChatDocuments();
      } else if (Array.isArray(data.truncatedAttachments) && data.truncatedAttachments.length > 0) {
        addAttachmentTruncatedNotice(chatBox, data.truncatedAttachments, bubble);
      } else if (files.length > 0 && !data.visionUnavailable) {
        addAttachmentScopeNotice(chatBox, bubble);
      }

      if (data.outputTruncated) {
        addOutputTruncatedNotice(chatBox);
      }

      if (data.residencyNotice) {
        addResidencyNotice(chatBox, data.residencyNotice);
      }

      if (data.routerFunction) addRouteNotice(chatBox, data.routerFunction);

      if (data.usedModel && primaryModel === 'auto') {
        updateMenuTriggerLabel(menuTrigger, 'auto', getAssistantsState(), data.usedModel);
      }

      if (files.length > 0) {
        clearAttachedFiles();
        document.getElementById('attachmentPreview').innerHTML = '';
        document.getElementById('attachmentPreview').classList.add('hidden');
      }

      if (data.ok) {
        // Liberar UI antes de esperar el título — el renombrado es operación de fondo
        _sending = false;
        setSendingState(false);
        // Mismo riesgo que `data-streaming`: si loadSidebar tira, el flag
        // `reloading` quedaba en 'true' y loadChatHistory() dejaba de cargar
        // nada. El .finally() garantiza que se limpie pase lo que pase. No se
        // limpia en el finally de sendMessage() a propósito: esto corre en
        // segundo plano y ya habría terminado antes, borrando el flag mientras
        // la recarga todavía está en curso.
        titlePromise.then(async () => {
          chatBox.dataset.reloading = 'true';
          await loadSidebar(getSidebarDeps());
        }).catch(err => {
          console.error('[chat] recarga de sidebar post-título falló:', err);
        }).finally(() => {
          chatBox.dataset.reloading = '';
        });
      } else {
        bubble.remove();
        addErrorMessage(chatBox, 'Ocurrió un error al generar la respuesta. Intenta de nuevo.');
        await loadSidebar(getSidebarDeps());
      }
    } catch (streamError) {
      console.error(streamError);
      const errMsg = streamError?.message || '';
      if (errMsg === 'AbortError' || streamError?.name === 'AbortError') {
        if (fullText) {
          finalizeStreamingBubble(bubble, rawEl, fullText);
          showTime(chatBox, replyRow, new Date());
        } else {
          bubble.remove();
        }
        await loadSidebar(getSidebarDeps());
      } else if (streamError?.code === 'chat_missing') {
        bubble.remove();
        setActiveChat({ projectId: 'general', chatId: null, mode: 'landing' });
        setPendingAutoRename(null);
        if (!isResend) userInput.value = message;
        addErrorMessage(chatBox, 'Ese chat o proyecto ya no existe. Envía de nuevo para empezar un chat.');
        await loadSidebar(getSidebarDeps());
      } else if (streamError?.code === 'FOCUS_MISSING') {
        bubble.remove();
        userRow.remove();
        syncDayBars(chatBox);
        if (!isResend) userInput.value = message;
        markDocumentMissing();
        addErrorMessage(chatBox, errMsg);
      } else if (PATCH_REJECTION_CODES.has(streamError?.code) || streamError?.code === 'CHAT_DAMAGED') {
        // Rechazo esperado del backend, no una falla: el mensaje ya viene
        // redactado para el usuario y explica qué hacer. Se compara por
        // código (ver api.js) en vez de buscar texto dentro del mensaje.
        bubble.remove();
        addErrorMessage(chatBox, errMsg);
      } else if (streamError?.code === 'stream_error') {
        // Error real del backend a mitad de un stream ya abierto (ej. un
        // modelo que el router eligió pero cuyo .gguf no está descargado
        // todavía) — distinto de "no hay conexión": acá SÍ hay conexión,
        // el backend respondió y hasta logueó el error real en
        // requests-*.jsonl. Mostrar el mensaje de "sin conexión" acá sería
        // literalmente falso y mandaría al usuario a revisar lo que no es.
        // Ver DECISIONS.md.
        bubble.remove();
        showErrorToast('Ocurrió un error generando la respuesta.');
        addErrorMessage(chatBox, errMsg || 'Ocurrió un error al generar la respuesta. Intenta de nuevo.');
      } else {
        bubble.remove();
        showErrorToast('Sin conexión con el backend. ¿Está el servidor corriendo?');
        addErrorMessage(chatBox, 'No pude conectar con el backend. Verifica que el servidor esté activo.');
      }
    }
  } catch (error) {
    console.error(error);
    showErrorToast('Error inesperado. Revisa la consola.');
    addErrorMessage(chatBox, 'Ocurrió un error inesperado.');
  } finally {
    typing.textContent = '';
    sendBtn.classList.remove('stop-mode');
    sendBtn.innerHTML = ICON_SEND;
    sendBtn.title = 'Enviar';
    sendBtn.disabled = false;
    userInput.disabled = false;
    userInput.focus();
    _sending = false;
    setSendingState(false);

    // `data-streaming` lo pone createStreamingBubble() y lo limpiaba UN SOLO
    // lugar: finalizeStreamingBubble(). Todas las ramas de error hacen
    // bubble.remove() sin pasar por finalize, así que el flag quedaba en
    // 'true' de forma permanente — y loadChatHistory() (app.js) arranca con
    // `if (chatBox.dataset.streaming === 'true') return`. Resultado: la app
    // quedaba congelada, la sidebar cambiaba de chat pero el contenido nunca
    // se recargaba, hasta enviar otro mensaje que sí llegara a finalize.
    // Se limpia acá, en el finally, para cubrir TODAS las salidas de una vez
    // en lugar de parchear rama por rama. Ver DECISIONS.md.
    chatBox.removeAttribute('data-streaming');
  }
}