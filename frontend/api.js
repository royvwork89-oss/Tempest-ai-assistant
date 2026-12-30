import { getMemoryQuery, getChatState } from './chatState.js';
import { getToken } from './modules/login.js';
import { BASE_URL } from './config.js';

let _abortController = null;

export function abortCurrentStream() {
  if (_abortController) {
    _abortController.abort();
    _abortController = null;
  }
}

function authHeaders(extra = {}) {
  const token = getToken();
  const headers = { ...extra };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

function handleUnauthorized(response) {
  if (response.status === 401) {
    import('./modules/login.js').then(({ clearSession }) => {
      clearSession();
      location.reload();
    });
  }
  return response;
}

/**
 * onToken(token: string) → se llama con cada fragmento de texto
 * Retorna { ok, attachments } cuando termina el stream.
 */
export async function sendChatMessage(message, config = {}, files = [], onToken = null, onModel = null, onDebug = null, onSwitching = null, onQueue = null, onProgress = null) {
  const state = getChatState();
  const hasFiles = Array.isArray(files) && files.length > 0;

  let fetchRes;

  _abortController = new AbortController();
  const { signal } = _abortController;

  if (!hasFiles) {
    console.log('[api] sendChatMessage llamado desde:', new Error().stack?.split('\n').slice(1,4).join(' | '));
    fetchRes = await fetch(`${BASE_URL}/chat`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        message,
        projectId: state.projectId,
        chatId: state.chatId,
        config
      }),
      signal
    });
  } else {
    const formData = new FormData();
    formData.append('message', message);
    formData.append('projectId', state.projectId);
    formData.append('chatId', state.chatId);
    formData.append('config', JSON.stringify(config));
    files.forEach(file => formData.append('attachments', file));

    fetchRes = await fetch(`${BASE_URL}/chat`, {
      method: 'POST',
      headers: authHeaders(),
      body: formData,
      signal
    });
  }

  // ── Manejo de errores pre-stream (400, 500) ───────────────────
  handleUnauthorized(fetchRes);
  if (!fetchRes.ok) {
    let errorMessage = 'Error en el servidor';
    let errorCode = null;
    try {
      const errData = await fetchRes.json();
      errorCode = errData.code === 'CHAT_DAMAGED' ? errData.code : errData.error || null;
      errorMessage = errData.message || errData.error || errorMessage;
    } catch { /* sin body */ }

    // El código del backend viaja en `.code`, no embebido en el texto: quien
    // atrapa este error necesita distinguir un rechazo esperado (patch sin
    // contexto / sin grounding, que hay que mostrarle al usuario tal cual) de
    // una caída real del servidor. Antes se hacía con `errMsg.includes('Patch
    // Mode')` en chat.js, que se rompía en silencio apenas cambiaba la
    // redacción del mensaje.
    const err = new Error(errorMessage);
    err.code = errorCode;
    throw err;
  }

  // ── Leer stream SSE ───────────────────────────────────────────
  const reader = fetchRes.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let attachments = [];
  let usedModel = null;
  // Señal del backend: alguna imagen adjunta necesitaba análisis visual y no
  // estaba disponible. El aviso al usuario (con el enlace de descarga de
  // Ollama) lo dibuja chat.js, no el modelo — ver image.extractor.js.
  let visionUnavailable = false;
  let visionOff = null;
  let visionMissing = null;
  // Patch Mode: el backend puede reemplazar la respuesta cruda del modelo por
  // el patch recalculado contra el archivo real (ver reconcile.service.js).
  // Llega completo en [DONE], porque solo se conoce al terminar de generar.
  let replacedReply = null;
  let sources = [];
  // Avisos sobre el pedido, no sobre el contenido: qué adjuntos entraron
  // recortados y si la respuesta se cortó por tope de tokens. Los dibuja
  // chat.js — ver ui.js → addAttachmentTruncatedNotice.
  let truncatedAttachments = [];
  let outputTruncated = false;
  let residencyNotice = null;
  let routerFunction = null;
  let imageGen = null;
  let analysis = null;
  let sentAt = null;
  let finishedAt = null;
  let usage = null;
  // Documentos del chat (v3.1.0): qué recibió el modelo de cada uno, qué quedó
  // fuera y qué se guardó en este turno. null si el mensaje no usó este camino.
  let documents = null;

  while (true) {
    let done, value;
    try {
      ({ done, value } = await reader.read());
    } catch (err) {
      if (err.name === 'AbortError') return { ok: 'aborted', attachments, usedModel, visionUnavailable, truncatedAttachments, outputTruncated, documents, residencyNotice };
      throw err;
    }
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;

      const payload = trimmed.slice(5).trim();

      if (payload === '[QUEUED]' || payload === '[TURN]') {
        if (onQueue) onQueue(payload === '[QUEUED]');
        continue;
      }

      if (payload.startsWith('[SWITCHING_MODEL]')) {
        try {
          const meta = JSON.parse(payload.slice(17).trim());
          if (onSwitching) onSwitching(meta.model || null);
        } catch { /* sin meta */ }
        continue;
      }

      if (payload.startsWith('[PROGRESS]')) {
        try {
          const meta = JSON.parse(payload.slice(10).trim());
          if (onProgress) onProgress(meta);
        } catch { /* sin meta */ }
        continue;
      }

      if (payload.startsWith('[MODEL]')) {
        try {
          const meta = JSON.parse(payload.slice(7).trim());
          usedModel = meta.model || null;
          if (onModel) onModel(usedModel);
        } catch { /* sin meta */ }
        continue;
      }

      if (payload.startsWith('[DONE]')) {
        try {
          const meta = JSON.parse(payload.slice(6).trim());
          attachments = meta.attachments || [];
          usedModel = meta.model || null;
          visionUnavailable = meta.visionUnavailable === true;
          visionOff = typeof meta.visionOff === 'string' ? meta.visionOff : null;
          visionMissing = typeof meta.visionMissing === 'string' ? meta.visionMissing : null;
          replacedReply = typeof meta.replacedReply === 'string' ? meta.replacedReply : null;
          sources = Array.isArray(meta.sources) ? meta.sources : [];
          truncatedAttachments = Array.isArray(meta.truncatedAttachments) ? meta.truncatedAttachments : [];
          outputTruncated = meta.outputTruncated === true;
          documents = meta.documents && typeof meta.documents === 'object' ? meta.documents : null;
          residencyNotice = typeof meta.residencyNotice === 'string' ? meta.residencyNotice : null;
          routerFunction = meta.routerFunction && typeof meta.routerFunction === 'object' ? meta.routerFunction : null;
          imageGen = meta.imageGen && typeof meta.imageGen === 'object' ? meta.imageGen : null;
          analysis = meta.analysis && typeof meta.analysis === 'object' ? meta.analysis : null;
          sentAt = typeof meta.sentAt === 'string' ? meta.sentAt : null;
          finishedAt = typeof meta.finishedAt === 'string' ? meta.finishedAt : null;
          usage = meta.usage && typeof meta.usage === 'object' ? meta.usage : null;
        } catch { /* sin meta */ }
        continue;
      }

      if (payload.startsWith('[ERROR]')) {
        // Antes: solo se logueaba y el loop seguía — sendChatMessage()
        // terminaba devolviendo { ok: true } igual (el `while` sale por
        // `done` cuando el backend cierra la conexión después de este
        // evento). chat.js interpretaba eso como éxito y finalizaba una
        // burbuja vacía (fullText nunca se llenó, no hubo ningún [token]
        // antes del error) — el usuario no veía nada, ni la respuesta ni
        // un aviso de error. El backend sí loguea el error real
        // (requests-*.jsonl, ok:false) y sí manda este evento — el bug
        // estaba en que acá se lo descartaba en vez de propagarlo. Ver
        // DECISIONS.md.
        const message = payload.slice(7).trim();
        console.error('Stream error:', message);
        const err = new Error(message || 'Error generando la respuesta');
        err.code = 'stream_error';
        throw err;
      }

      if (payload.startsWith('[DEBUG]')) {
        try {
          const debug = JSON.parse(payload.slice(7).trim());
          if (onDebug) onDebug(debug);
        } catch { /* sin meta */ }
        continue;
      }

      // Restaurar saltos de línea escapados
      let token;
      try { token = JSON.parse(payload); } catch { token = payload; }
      if (onToken) onToken(token);
    }
  }

  _abortController = null;
  return { ok: true, attachments, usedModel, visionUnavailable, visionOff, visionMissing, replacedReply, truncatedAttachments, outputTruncated, documents, residencyNotice, routerFunction, imageGen, analysis, sources, sentAt, finishedAt, usage };
}

export async function getChatHistory() {
  const response = await fetch(`${BASE_URL}/chat/history?${getMemoryQuery()}`, {
    headers: authHeaders()
  });

  if (!response.ok && response.status !== 409 && response.status !== 404) {
    throw new Error('Error obteniendo historial');
  }

  return response.json();
}

export async function listChats(projectId = 'tempest') {
  const response = await fetch(`${BASE_URL}/chats?projectId=${encodeURIComponent(projectId)}`, {
    headers: authHeaders()
  });
  return response.json();
}

export async function createChat(chatId, projectId = 'tempest') {
  const response = await fetch(`${BASE_URL}/chat/create`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      chatId,
      projectId
    })
  });

  return response.json();
}

export async function deleteChat(chatId, projectId = 'tempest') {
  const response = await fetch(`${BASE_URL}/chat/delete`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      chatId,
      projectId
    })
  });

  return response.json();
}

export async function exportChat(chatId, projectId = 'general') {
  const response = await fetch(`${BASE_URL}/chat/export`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      chatId,
      projectId
    })
  });

  return response.json();
}

/**
 * Importa un chat desde el texto de un .md exportado. Se manda como JSON
 * (no FormData/multipart) a propósito: es texto plano, así no hace falta
 * meter multer ni un directorio temporal para un archivo que se consume
 * de una sola vez. Ver limit de express.json() en server.js.
 */
export async function importChat(markdown, projectId = 'general') {
  const response = await fetch(`${BASE_URL}/chat/import`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      markdown,
      projectId
    })
  });

  return response.json();
}

export async function renameChat(chatId, newTitle, projectId = 'general') {
  const response = await fetch(`${BASE_URL}/chat/rename`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      chatId,
      newTitle,
      projectId
    })
  });

  return response.json();
}

export async function exportProject(projectId) {
  const response = await fetch(`${BASE_URL}/project/export`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ projectId })
  });

  return response.json();
}

/**
 * `data` es el contenido crudo del .tempestproj (JSON como string). Se manda
 * tal cual, sin parsear en el frontend: parsear acá sólo serviría para
 * re-serializarlo enseguida y duplicaría la validación que igual hay que
 * hacer del lado del backend.
 */
export async function importProject(data) {
  const response = await fetch(`${BASE_URL}/project/import`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ data })
  });

  return response.json();
}

export async function renameProject(oldProjectId, newProjectId) {
  const response = await fetch(`${BASE_URL}/project/rename`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      oldProjectId,
      newProjectId
    })
  });

  return response.json();
}

export async function listProjects() {
  const response = await fetch(`${BASE_URL}/projects`, {
    headers: authHeaders()
  });
  return response.json();
}

export async function createProject(projectId) {
  const response = await fetch(`${BASE_URL}/project/create`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ projectId })
  });

  return response.json();
}

export async function deleteProject(projectId) {
  const response = await fetch(`${BASE_URL}/project/delete`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ projectId })
  });

  return response.json();
}

export async function transcribeAudio(audioFile, options = {}) {
  const formData = new FormData();
  formData.append('audio', audioFile);
  formData.append('mode', options.mode || 'plain');
  formData.append('format', options.format || 'txt');

  const response = await fetch(`${BASE_URL}/transcribe`, {
    method: 'POST',
    headers: authHeaders(),
    body: formData,
    signal: options.signal
  });

  if (!response.headers.get('content-type')?.includes('text/event-stream')) {
    return response.json();
  }

  return readTranscriptionStream(response, options.onProgress);
}

async function dubbingGlossaryRequest(path, options = {}) {
  const response = await fetch(`${BASE_URL}/dubbing/glossary${path}`, {
    ...options,
    headers: authHeaders(options.headers)
  });

  return handleUnauthorized(response).json();
}

export function addDubbingKeepTerms(terms) {
  return dubbingGlossaryRequest('/keep/terms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ terms })
  });
}

export function getDubbingGlossary() {
  return dubbingGlossaryRequest('');
}

export function saveDubbingGlossary(kind, text) {
  return dubbingGlossaryRequest(`/${kind}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text })
  });
}

export function deleteDubbingGlossary(kind) {
  return dubbingGlossaryRequest(`/${kind}`, { method: 'DELETE' });
}

async function vocabularyRequest(options = {}) {
  const response = await fetch(`${BASE_URL}/transcribe/vocabulary`, {
    ...options,
    headers: authHeaders(options.headers)
  });

  return handleUnauthorized(response).json();
}

export function getVocabulary() {
  return vocabularyRequest();
}

export function saveVocabulary(text) {
  return vocabularyRequest({
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text })
  });
}

export function deleteVocabulary() {
  return vocabularyRequest({ method: 'DELETE' });
}

async function readTranscriptionStream(response, onProgress) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const messages = buffer.split('\n\n');
    buffer = messages.pop();

    for (const message of messages) {
      if (!message.startsWith('data: ')) continue;

      const event = JSON.parse(message.slice(6));
      if (event.type === 'progress') onProgress?.(event);
      if (event.type === 'done') return { ok: true, transcription: event.transcription };
      if (event.type === 'error') return { ok: false, error: event.error };
    }
  }

  throw new Error('La transcripción se interrumpió');
}

export async function generateTitle(text, type = 'chat', model = null) {
  const response = await fetch(`${BASE_URL}/title/generate`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ text, type, model })
  });

  return response.json();
}

export async function generateDocument(prompt, format = 'txt', config = {}) {
  const state = getChatState();
  const response = await fetch(`${BASE_URL}/document/generate`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      prompt,
      format,
      projectId: state.projectId,
      chatId: state.chatId,
      config
    })
  });

  const data = await response.json();
  return data.error === 'chat_missing' ? { ...data, error: data.message } : data;
}


// ─── Context Files ─────────────────────────────────────────────────────────

export async function listContextItems(projectId) {
 const response = await fetch(`${BASE_URL}/project/${encodeURIComponent(projectId)}/context/items`, {
    headers: authHeaders()
  });
  return response.json();
}

export async function findDocuments(projectId, { query, limit, similar }) {
  const response = await fetch(`${BASE_URL}/project/${encodeURIComponent(projectId)}/context/find`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ query, limit, similar })
  });
  return handleUnauthorized(response).json();
}

export async function uploadContextFiles(projectId, files) {
  const formData = new FormData();
  Array.from(files).forEach(file => formData.append('files', file));

  const response = await fetch(`${BASE_URL}/project/${encodeURIComponent(projectId)}/context/upload`, {
    method: 'POST',
    headers: authHeaders(),
    body: formData
  });

  return response.json();
}

export async function updateContextItem(projectId, itemId, changes) {
  const response = await fetch(`${BASE_URL}/project/${encodeURIComponent(projectId)}/context/item/${encodeURIComponent(itemId)}`, {
    method: 'PATCH',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(changes)
  });

  return response.json();
}

export async function deleteContextItem(projectId, itemId) {
  const response = await fetch(`${BASE_URL}/project/${encodeURIComponent(projectId)}/context/item/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
    headers: authHeaders()
  });

  return response.json();
}

// ─── Project Settings ───────────────────────────────────────────────────────

export async function getProjectSettings(projectId) {
  const res = await fetch(`${BASE_URL}/project/${encodeURIComponent(projectId)}/settings`, {
    headers: authHeaders()
  });
  return res.json();
}

export async function updateProjectSettings(projectId, updates) {
  const res = await fetch(`${BASE_URL}/project/${encodeURIComponent(projectId)}/settings`, {
    method: 'PATCH',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(updates)
  });
  return res.json();
}

export async function saveMessageToHistory(role, content, target = null) {
  const state = target || getChatState();
  const response = await fetch(`${BASE_URL}/chat/message/save`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      role,
      content,
      projectId: state.projectId,
      chatId: state.chatId
    })
  });
  return response.json();
}

async function dubbingRequest(path, options = {}) {
  const response = await fetch(`${BASE_URL}/dubbing${path}`, {
    ...options,
    headers: authHeaders(options.headers)
  });
  return handleUnauthorized(response).json();
}

const dubbingJson = (method, body) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body || {})
});

export function getDubbingStatus() {
  return dubbingRequest('/status');
}

export function startDubbing({ media, sample, targets, sourceLanguage, outputKind, voiceMode, review, backgroundDb }) {
  const form = new FormData();
  form.append('media', media);
  if (sample) form.append('sample', sample);
  form.append('targets', JSON.stringify(targets));
  form.append('sourceLanguage', sourceLanguage);
  form.append('outputKind', outputKind);
  form.append('voiceMode', voiceMode);
  form.append('review', review ? 'true' : 'false');
  if (backgroundDb !== undefined && backgroundDb !== '') form.append('backgroundDb', String(backgroundDb));
  return dubbingRequest('/jobs', { method: 'POST', body: form });
}

export function remixDubbing(id, backgroundDb) {
  return dubbingRequest(`/jobs/${id}/remix`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ backgroundDb })
  });
}

export function getDubbingJob(id) {
  return dubbingRequest(`/jobs/${id}`);
}

export function cancelDubbing(id) {
  return dubbingRequest(`/jobs/${id}/cancel`, dubbingJson('POST'));
}

export function resumeDubbing(id) {
  return dubbingRequest(`/jobs/${id}/resume`, dubbingJson('POST'));
}

export function continueDubbing(id) {
  return dubbingRequest(`/jobs/${id}/continue`, dubbingJson('POST'));
}

export function retranslateDubbing(id, terms) {
  return dubbingRequest(`/jobs/${id}/retranslate`, dubbingJson('POST', { terms }));
}

export function editDubbingTranslation(id, language, segments) {
  return dubbingRequest(`/jobs/${id}/translations/${language}`, dubbingJson('PUT', { segments }));
}

export function deliverDubbing(id, directory, fileName) {
  return dubbingRequest(`/jobs/${id}/deliver`, dubbingJson('POST', { directory, fileName }));
}

export function listDubbingJobs() {
  return dubbingRequest('/jobs');
}
