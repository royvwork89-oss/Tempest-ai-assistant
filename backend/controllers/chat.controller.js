const fs = require('fs');
const path = require('path');
const { sendToLocalAI, streamToLocalAI, generateTitleFromText, generateSideText, resolveModelPath } = require('../services/localai.service');
const memory = require('../services/memory.service');
const {
  buildAttachmentContext,
  getAttachmentNames,
  cleanupFiles,
  extractText,
  isImageFile,
  MAX_CHARS: ATTACHMENT_MAX_CHARS
} = require('../services/attachment.service');
const { sumVisionTokens } = require('../services/attachment/vision.tokens');
const chatDocs = require('../services/chatdocs/chat-docs.service');
const { getResponseLanguage } = require('../services/language.service');
const chatDocsStore = require('../services/chatdocs/chat-docs.store');
const { wantsWhole } = require('../services/context/outline');
const tableService = require('../services/tables/table.service');
const tableStore = require('../services/tables/table.store');
const { detectMode, isAttachmentOnly } = require('../services/mode.router');
const { reviewReply, memoryNotice, QUOTE_INSTRUCTION } = require('../utils/answer.check');
const { buildSources, withoutQuote } = require('../services/context/source.attach');
const { isOn } = require('../utils/experiments');
const hiddenOrders = require('../utils/hidden.orders');
const { isFactQuestion } = require('../services/context/not.found');
const { initProject, isProjectFile, estimateFilesChars, projectFilesMatch, projectFileList, projectNotFound, projectQuestionHint, resolveFocus, scopeItems, projectSearchText, getProjectDataPath } = require('../services/context/context.service');
const { detectBestModel, classify } = require('../services/model.router');
const { FUNCTIONS, FORCEABLE_KEYS } = require('../services/model.router/function.registry');
const { readModelInput, ERROR: MODEL_ERROR } = require('../services/localai/model.input');
const { pickMediaFunction, isDocumentContext, hasCodeTypes } = require('../services/model.router/task.detector');
const imageGeneration = require('../services/image.generation.service');
const videoGeneration = require('../services/video.generation.service');
const { getParamsFor, getEffectiveGpuLayers, useFunction } = require('../services/profiles/profile.params');
const { getEngine, resolveChatEngineId } = require('../services/engine/engine.registry');
const { fitWindow } = require('../services/engine/window.fit');
const { resolveInstalled: resolveCapability } = require('../services/model.router/installed.fallback');
const { loadManifest, readFileContent } = require('../services/context/snapshot.service');
const { loadStore, searchSimilar } = require('../services/context/vector.store');
const { getEmbedding } = require('../services/context/embed.provider');
const { resolvePatchIntent } = require('../services/patch/intent.resolver');
const { reconcilePatchReply, ensureFilePath } = require('../services/patch/reconcile.service');
const { buildGroundingWindow, getGroundingMaxChars } = require('../services/patch/grounding.window');
// HARDWARE_PROFILE ya no es una constante fija leída una sola vez al cargar
// el módulo — antes eso hacía que cambiar de perfil requiriera reiniciar el
// proceso completo. getHardwareProfile() lee el valor persistido (o el .env
// como fallback) en cada request, mismo patrón que ya usa vision.service.js
// con getVisionModel() (ver DECISIONS.md v2.4.0) para el mismo problema.
const {
  getHardwareProfile: readHardwareProfile,
  setHardwareProfile: persistHardwareProfile
} = require('../services/settings.service');
const { isDevModeEnabled, logRequest } = require('../services/devMode.service');
const { isVramError, VRAM_ERROR_MESSAGE } = require('../utils/vramError');
// Consentimiento de log de pregunta/respuesta — por usuario, no un switch
// global (ver DECISIONS.md → "Trace de ejecución por request —
// consentimiento de log por usuario"). Gestionado desde Servicios →
// Búsqueda web (junto al selector de usuario).
const { getUserLogConsent, canSeeTokens } = require('../services/auth.service');
const { search: webSearch, formatResultsAsContext, buildContextualQuery, getSnippetMaxChars, getEffectiveRecord: getEffectiveSearchRecord } = require('../services/search/search.service');
const { resolveSearchQuery } = require('../services/search/query.rewriter');
const { getMaxTokens, getContextSize, getEffectiveContextSize, getLargeContextConfig, getDocFragmentTokens, allowsLargeContext } = require('../services/localai/token.profiles');
const { countTokens } = require('../services/localai/llama.provider');
const { DATA_DIR, OUTPUTS_DIR } = require('../config/appPaths');
const fileOwner = require('../services/fileOwner.service');
const { isSafeSegment, isReservedProject } = require('../utils/pathSegment');
// Rate limiting búsqueda web — 3 segundos entre búsquedas por usuario
const _searchCooldowns = new Map();
const SEARCH_COOLDOWN_MS = 3000;
const LARGE_WINDOW_FROM = 8192;
const SMALLEST_FITTED_WINDOW = 4096;
function orderNotices(found, trace) {
  if (found.length === 0) return '';
  trace.orders = { count: found.length, kinds: [...new Set(found.flatMap((f) => f.kinds))] };
  if (!isOn('orderNotice')) return '';
  return hiddenOrders.notice(found);
}

function _isSearchRateLimited(userId) {
  const last = _searchCooldowns.get(userId);
  if (last && Date.now() - last < SEARCH_COOLDOWN_MS) return true;
  _searchCooldowns.set(userId, Date.now());
  return false;
}


// Resuelve el archivo objetivo por búsqueda semántica cuando el mensaje no
// menciona el nombre exacto — reusa el mismo store de embeddings por proyecto
// que ya genera generate-embeddings.js y consume snapshot.provider.js (v2.14.0),
// en vez de agarrar el primer archivo del snapshot a ciegas.
async function findTargetBySemanticSearch(userMessage, projectDataPath, items) {
  try {
    const store = loadStore(projectDataPath);
    if (!store || Object.keys(store.chunks).length === 0) return null;

    const queryVector = await getEmbedding(userMessage);
    if (!queryVector) return null;

    const topChunks = searchSimilar(store, queryVector, 5);
    for (const chunk of topChunks) {
      const match = items.find(i => i.relPath === chunk.relPath);
      if (match) {
        console.log(`[PATCH GROUNDING] archivo resuelto por búsqueda semántica: ${chunk.relPath} (score=${chunk.score.toFixed(3)})`);
        return match;
      }
    }
    return null;
  } catch (e) {
    console.warn('[PATCH GROUNDING] búsqueda semántica falló, usando fallback ciego:', e.message);
    return null;
  }
}

// Selecciona el archivo más relevante del snapshot para inyectarlo en el
// mensaje del usuario en Patch Mode. `preResolvedMatch` es el resultado (si
// lo hay) de resolvePatchIntent() ya calculado antes de detectMode() — evita
// pedirle a Ollama el mismo embedding dos veces por request.
//
// Devuelve { text, targetFile } en vez de solo el string (v3.0.0, ver
// DECISIONS.md → "Trace de ejecución por request") — antes no había forma de
// saber, después de los hechos, qué archivo del snapshot terminó resolviendo
// esta función; ahora `targetFile` queda disponible para el trace persistido
// del request. Único caller (chat()) ya actualizado a este contrato.
function findItemNamedInMessage(message, items) {
  const msgLower = String(message).toLowerCase();
  const containsWord = (text, word) => {
    if (!word) return false;
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'u').test(text);
  };
  return items.find(i => {
    const name = (i.name || '').toLowerCase();
    if (!name) return false;
    // Variante "espaciada": conserva el punto de la extensión pero convierte
    // los puntos internos del nombre a espacio — cubre el caso real de que
    // el usuario escriba "edad middleware.js" cuando el archivo indexado es
    // "edad.middleware.js" (naming compuesto con punto, poco intuitivo).
    const lastDot = name.lastIndexOf('.');
    const nameSpaced = lastDot > 0
      ? name.slice(0, lastDot).replace(/\./g, ' ') + name.slice(lastDot)
      : name;
    const baseName = lastDot > 0 ? name.slice(0, lastDot) : name;
    const isCompoundName = /[._-]/.test(baseName);
    return containsWord(msgLower, name)
      || containsWord(msgLower, nameSpaced)
      || (isCompoundName && containsWord(msgLower, baseName));
  });
}

async function buildPatchGrounding(userMessage, projectId, userId, preResolvedMatch = null, hardwareProfile = null) {
  try {
    const projectDataPath = path.join(
      DATA_DIR, 'users', userId, 'projects', projectId
    );

    const items = loadProjectSnapshotItems(projectId, userId);
    if (items.length === 0) return { text: '', targetFile: null, reason: 'no_snapshot' };

    const manifest = loadManifest(projectDataPath);
    if (!manifest || !manifest.files) return { text: '', targetFile: null, reason: 'no_snapshot' };

    let target = findItemNamedInMessage(userMessage, items);

    // Si el usuario NOMBRÓ un archivo explícitamente y ninguno del proyecto
    // coincide, se corta acá — ANTES de cualquier fallback semántico.
    //
    // Encontrado probando en v3.0.0: pidiendo "snapshot.service.js" en un
    // proyecto que no lo tiene, el resolvedor semántico devolvía
    // `auth.middleware.js` (score 0.575) y se le inyectaba ESE archivo al
    // modelo. Como sí había código, la validación de grounding no saltaba —
    // el modelo recibía código real del archivo equivocado y terminaba
    // inventando igual (`function getSnapshot(id)`). La pregunta correcta no
    // es "¿hay código?" sino "¿es el archivo que pidió?".
    //
    // El orden importa: esto va antes de `preResolvedMatch`, porque ese match
    // ya viene calculado por el gate de intención (`[PATCH INTENT]`) y llega
    // siempre poblado — si se chequeara después, nunca se ejecutaría.
    //
    // El fallback semántico sigue vivo para pedidos SIN nombre de archivo
    // ("agregá un log al middleware de auth"), que es para lo que se creó.
    if (!target) {
      const mentionedFiles = String(userMessage).match(MENTIONED_FILE_REGEX) || [];
      if (mentionedFiles.length > 0) {
        console.warn(`[PATCH GROUNDING] archivo(s) nombrado(s) no encontrado(s) en el proyecto: ${mentionedFiles.join(', ')}`);
        return {
          text: '', targetFile: null, reason: 'file_not_found',
          requestedNames: mentionedFiles, totalIndexed: items.length
        };
      }
    }

    // Sin mención de archivo — reusar el match semántico ya resuelto
    // (gate de intención, antes de detectMode) si hay uno.
    if (!target && preResolvedMatch) {
      target = items.find(i => i.relPath === preResolvedMatch.relPath);
    }

    // Sin match previo (p. ej. se llamó a esta función por otro camino) —
    // resolverlo acá mismo por relevancia semántica.
    if (!target) {
      target = await findTargetBySemanticSearch(userMessage, projectDataPath, items);
    }

    // Último recurso — sin embeddings generados o falló la búsqueda semántica.
    if (!target) target = items.find(i => manifest.files[i.relPath]);
    if (!target) return { text: '', targetFile: null, reason: 'file_not_found', totalIndexed: items.length };

    const fileEntry = manifest.files[target.relPath];
    if (!fileEntry) return { text: '', targetFile: null, reason: 'file_not_found', totalIndexed: items.length };

    // `unreadable` es el caso de las rutas absolutas colgadas: el snapshot
    // sabe que el archivo existía y dónde, pero esa ruta ya no resuelve —
    // típicamente porque la carpeta del proyecto cambió de disco o se movió
    // después de indexar. Se distingue de `file_not_found` a propósito: la
    // acción que tiene que tomar el usuario es distinta (reindexar, no
    // cambiar de proyecto).
    let content = readFileContent(fileEntry.absolutePath);
    if (!content) {
      console.warn(`[PATCH GROUNDING] ruta del snapshot ilegible: ${fileEntry.absolutePath}`);
      return { text: '', targetFile: target.relPath || null, reason: 'unreadable', deadPath: fileEntry.absolutePath };
    }

    const fullContent = content;
    const maxChars = getGroundingMaxChars(hardwareProfile);
    const windowed = buildGroundingWindow({
      content,
      userMessage,
      maxChars,
      relPath: target.relPath || target.name || ''
    });
    content = windowed.text;
    const truncated = windowed.truncated;
    const cutNote = (windowed.strategy === 'function' && !windowed.complete) ? ' [función cortada]' : '';
    console.log(`[PATCH GROUNDING] ventana: ${windowed.strategy}${windowed.target ? ` → ${windowed.target}` : ''}${cutNote} (${content.length}/${fullContent.length} chars, tope ${maxChars})`);

    const relPath = target.relPath || target.name || target.id;
    const text = `Archivo: ${relPath}\n### CONTENIDO ACTUAL DEL ARCHIVO ###\n${content}\n### FIN DEL ARCHIVO ###\nINSTRUCCION: El bloque SEARCH debe ser texto literal copiado del contenido anterior.\n`;
    const reconcileContent = (truncated && windowed.strategy === 'function' && windowed.complete)
      ? windowed.text.replace(/[\r\n]+$/, '')
      : null;
    return { text, targetFile: relPath, reason: null, fullContent, truncated, reconcileContent };

  } catch (e) {
    console.warn('[PATCH GROUNDING] No se pudo cargar archivo del snapshot:', e.message);
    return { text: '', targetFile: null, reason: 'error', errorMessage: e.message };
  }
}

// Items del Context Snapshot del proyecto (solo source==='snapshot', que es
// el único que cuenta para Patch Mode — buildPatchGrounding también filtra
// exclusivamente por ese source; la Carpeta vinculada es a propósito una
// fuente separada, ver DECISIONS.md). Centraliza la lectura de
// context/index.json que antes se repetía en más de un lugar.
// Detecta nombres de archivo mencionados en el mensaje del usuario. Se usa
// una LISTA CERRADA de extensiones, no un patrón genérico tipo `\.[a-z]{1,5}`:
// ese matchea `console.log`, que aparece en casi todos los pedidos de patch
// ("agregá un console.log al middleware de auth") y habría producido rechazos
// falsos por "archivo no encontrado" en pedidos que no nombran ningún archivo.
const MENTIONED_FILE_REGEX = /[\w.-]+\.(?:js|jsx|ts|tsx|mjs|cjs|json|md|txt|py|java|c|cpp|h|hpp|cs|php|rb|go|rs|sh|bash|html|htm|css|scss|sass|less|yml|yaml|xml|sql|ini|toml|env|vue|svelte|kt|swift|dart)\b/gi;

// Resuelve el nombre de un archivo adjunto contra el índice de contexto del
// proyecto para obtener su ruta relativa REAL. Sin esto, en patch mode con
// adjunto el modelo no tiene forma de saber dónde vive el archivo y se
// inventa la ruta del encabezado ("backend/middlewares/logger.middleware.js"
// cuando la real es "middlewares/logger.middleware.js") — el patch queda
// correcto pero "Aplicar" falla siempre con "Archivo no encontrado".
//
// Busca en TODAS las fuentes del índice (snapshot y carpeta vinculada), no
// solo snapshot: al usuario le da igual de dónde salió el archivo, lo que
// necesita es la ruta con la que se va a aplicar. Devuelve null si el archivo
// no pertenece a este proyecto — caso legítimo (adjuntar algo de otra
// carpeta), y ahí es correcto que "Aplicar" falle diciendo que no existe.
function resolveAttachmentRelPath(fileName, projectId, userId) {
  if (!fileName || !projectId || projectId === 'general') return null;
  try {
    const ctxIndexPath = path.join(
      DATA_DIR, 'users', userId, 'projects', projectId, 'context/index.json'
    );
    const ctxIndex = JSON.parse(fs.readFileSync(ctxIndexPath, 'utf8'));
    const target = String(fileName).toLowerCase();
    const match = (ctxIndex.items || []).find(
      i => String(i.name || '').toLowerCase() === target
    );
    return match?.relPath || null;
  } catch (_) {
    return null;
  }
}

function loadProjectSnapshotItems(projectId, userId) {
  if (!projectId || projectId === 'general') return [];
  try {
    const ctxIndexPath = path.join(
      DATA_DIR, 'users', userId, 'projects', projectId, 'context/index.json'
    );
    const ctxIndex = JSON.parse(fs.readFileSync(ctxIndexPath, 'utf8'));
    const items = ctxIndex.items || [];
    return items.filter(i => i.enabled !== false && i.source === 'snapshot');
  } catch (_) {
    return [];
  }
}

function loadContextFileTypes(projectId, userId) {
  if (!projectId || projectId === 'general') return [];
  try {
    const indexPath = path.join(DATA_DIR, 'users', userId, 'projects', projectId, 'context/index.json');
    return (JSON.parse(fs.readFileSync(indexPath, 'utf8')).items || [])
      .filter(i => i.enabled !== false)
      .map(i => (i.name || '').split('.').pop().toLowerCase());
  } catch (_) {
    return [];
  }
}

function loadProjectFileItems(projectId, userId) {
  if (!projectId || projectId === 'general') return [];
  try {
    const indexPath = path.join(DATA_DIR, 'users', userId, 'projects', projectId, 'context/index.json');
    return (JSON.parse(fs.readFileSync(indexPath, 'utf8')).items || []).filter(isProjectFile);
  } catch (_) {
    return [];
  }
}

function withContextFiles(payload, report) {
  const partialAlways = (report?.used || []).filter((u) => (u.always || u.notice) && u.completeness === 'partial').map((u) => ({ ...u, sampling: u.headings ? 'outline' : 'spread' }));
  const legacy = (report?.legacy || []).map((l) => ({ ...l, kind: 'context_legacy' }));
  const omitted = report?.omitted || [];
  if (partialAlways.length + legacy.length + omitted.length === 0) return payload;
  const base = payload || {};
  return {
    ...base,
    used: [...(base.used || []), ...partialAlways],
    omitted: [...(base.omitted || []), ...omitted],
    warnings: [...(base.warnings || []), ...legacy],
  };
}

function buildMemoryOptions(req) {
  return {
    userId: req.user?.id || memory.DEFAULT_USER_ID,
    projectId: req.body?.projectId || req.query?.projectId || memory.DEFAULT_PROJECT_ID,
    chatId: req.body?.chatId || req.query?.chatId || memory.DEFAULT_CHAT_ID
  };
}

function buildPrefixedMessage(rawMessage, mode, variant) {
  const base = rawMessage.trim() || 'Analiza los archivos adjuntos.';
  if (mode === 'explain') {
    return `Responde SOLO con texto explicativo, sin bloques de código. ${base}`;
  }
  if (mode === 'coder' && variant === 'hybrid') {
    return `Explica brevemente en texto y luego entrega el código organizado por archivos. ${base}`;
  }
  return base;
}

// Aviso para la interfaz: solo cuando el mensaje pidió una función distinta de General.
function describeRoute(route) {
  if (!route || route.wanted === 'general') return null;
  const labelOf = (key) => FUNCTIONS.find((f) => f.key === key)?.label || key;
  const general = require('../services/profiles/profile.service').generalEngineId();
  const engine = route.engine && route.engine !== general ? require('../services/engine/engine.registry').engineLabel(route.engine) : null;
  return { label: labelOf(route.wanted), off: route.fn !== route.wanted, trigger: route.trigger, engine };
}

const activeGenerations = new Set();

async function chat(req, res) {
  const files = req.files || [];
  console.log('[chat] request recibido | msg:', (req.body?.message || '').slice(0, 60), '| chatId:', req.body?.chatId);

  // Declaradas afuera del try (en vez de con const/let adentro) a propósito:
  // variables declaradas dentro de un bloque try son de ese bloque nomás —
  // el catch NO puede verlas (ReferenceError), aunque ya se hayan asignado
  // antes de que algo fallara más abajo. Hoisteadas acá para que el catch
  // pueda loguear modo/modelo/proyecto reales y el log sea diagnosticable.
  // Ver DECISIONS.md → "Logger de errores centralizado".
  let memoryOptions, mode, variant, reason, selectedModel, selectedEngine, fullReply = '';

  // Cancelación real del botón "Detener respuesta" — antes `abortCurrentStream()`
  // (frontend/api.js) solo cortaba el fetch() del lado del cliente; acá nunca
  // había nada escuchando esa desconexión, así que la generación seguía
  // corriendo entera de fondo (gastando VRAM/CPU) aunque nadie leyera la
  // respuesta.
  //
  // BUG PROPIO CORREGIDO: la primera versión escuchaba `req.on('close')`, que
  // en Node puede dispararse apenas termina de LEERSE el cuerpo del request
  // (casi inmediato), no cuando el cliente se desconecta de verdad — abortaba
  // CUALQUIER pregunta, no solo un Stop real (confirmado con el usuario:
  // "Error interno del servidor" en preguntas normales, con un AbortError en
  // el log apenas arrancaba la generación). El evento correcto es
  // `res.on('close')` — se dispara cuando la conexión de la RESPUESTA se
  // corta de verdad (cliente cerró la pestaña/abortó el fetch), no antes. El
  // guard `!res.writableEnded` evita llamar a abort() después de un final
  // exitoso (inofensivo si pasara, pero sin sentido). El signal se propaga
  // hasta node-llama-cpp con `stopOnAbortSignal: true` (ver llama.provider.js)
  // — no tira error, solo corta la generación y devuelve el texto parcial
  // como si hubiera terminado normal. Ver DECISIONS.md.
  const abortController = new AbortController();
  const sentAt = new Date().toISOString();
  const receivedAt = Date.parse(sentAt);
  let stoppedAt = null;
  let focus = null;
  const focusTag = () => (focus ? { focus: focus.token } : {});
  const saveQuestion = (text) => memory.addChatHistoryMessage('user', text, memoryOptions, { ...focusTag(), timestamp: sentAt });
  const writeDone = (meta, finishedAt = new Date().toISOString()) => {
    res.write(`data: [DONE] ${JSON.stringify({ ...meta, sentAt, finishedAt })}\n\n`);
    return finishedAt;
  };
  res.on('close', () => {
    if (!res.writableEnded) {
      stoppedAt = new Date().toISOString();
      console.log('[chat.controller] Stop real detectado — abortando generación en curso');
      abortController.abort();
    }
  });

  // Trace de ejecución del request — objeto mutable, declarado afuera del
  // try por la misma razón que las variables de arriba (visibilidad en el
  // catch), pero acá con `const` porque nunca se reasigna el binding, solo
  // se le van agregando propiedades a medida que el request avanza. Se
  // persiste SIEMPRE al final (éxito o error) vía logRequest() — antes el
  // log de requests exitosos (requests-YYYY-MM-DD.jsonl) no traía
  // projectId/chatId/adjuntos/archivo de Patch Mode resuelto/detalle de
  // búsqueda web, y nunca se escribía nada si el request fallaba a mitad de
  // camino. Ver DECISIONS.md → "Trace de ejecución por request".
  const trace = {};
  Object.defineProperty(trace, 'totalMs', { enumerable: true, get: () => Date.now() - receivedAt });

  try {
    const rawMessage = req.body?.message || '';

    if ((!rawMessage || !rawMessage.trim()) && files.length === 0) {
      return res.status(400).json({ ok: false, error: 'El mensaje está vacío' });
    }

    let config = req.body?.config || {};
    if (typeof config === 'string') {
      try { config = JSON.parse(config); } catch { config = {}; }
    }
    console.log('[CONFIG]', { primaryModel: config.primaryModel, hardwareProfile: config.hardwareProfile, mode: config.mode });

    if (readModelInput(config.primaryModel).invalid) {
      return res.status(400).json({ ok: false, error: MODEL_ERROR });
    }

    const forcedRaw = config.forceFunction;
    const forcedFunction = forcedRaw === undefined || forcedRaw === null || forcedRaw === '' ? null : forcedRaw;
    if (forcedFunction !== null) {
      if (!FORCEABLE_KEYS.includes(forcedFunction)) {
        return res.status(400).json({ ok: false, error: 'Función forzada no válida', code: 'force_function_invalid' });
      }
      if (files.length > 0) {
        return res.status(400).json({ ok: false, error: 'Crear imagen y Crear video solo usan texto: quita los archivos adjuntos', code: 'force_function_files' });
      }
      if (!rawMessage.trim()) {
        return res.status(400).json({ ok: false, error: 'El mensaje está vacío' });
      }
    }

    const rawTrimmed = rawMessage.trim();
    memoryOptions = buildMemoryOptions(req);

    if (config.focusFile !== undefined && config.focusFile !== null && config.focusFile !== '') {
      if (files.length > 0) {
        return res.status(400).json({ ok: false, error: 'focus_files', code: 'focus_files', message: 'Con un documento elegido no se pueden adjuntar archivos: sal con ✕ o quita los adjuntos' });
      }
      const chosen = await resolveFocus(memoryOptions.projectId, memoryOptions.userId, config.focusFile, config.focusItem);
      if (!chosen) {
        return res.status(409).json({ ok: false, error: 'FOCUS_MISSING', code: 'FOCUS_MISSING', message: 'El documento elegido ya no está en el proyecto. Elige otro, o sal con ✕ para preguntar sobre toda la carpeta.' });
      }
      const token = typeof config.focusToken === 'string' && /^[\w-]{1,64}$/.test(config.focusToken) ? config.focusToken : chosen.relPath;
      focus = { ...chosen, token };
      config = { ...config, webSearch: false };
      trace.focus = true;
    }

    trace.userId = memoryOptions.userId;
    trace.projectId = memoryOptions.projectId;
    trace.chatId = memoryOptions.chatId;
    activeGenerations.add(memoryOptions);
    memory.loadChatMemory(memoryOptions);
    memoryOptions.mustExist = true;
    // Consentimiento por usuario (Servicios → Búsqueda web, junto al
    // selector de usuario; default OFF para todos) — la pregunta del
    // usuario NO se guarda en el trace de diagnóstico salvo que un admin lo
    // haya habilitado a propósito para
    // ESE usuario puntual. Ver DECISIONS.md → "Trace de ejecución por
    // request — consentimiento de log por usuario".
    if (getUserLogConsent(req.user?.username).allowPersonalDataLog) {
      trace.question = rawTrimmed.slice(0, 500);
    }
    // Se lee una sola vez por request — barato (un fs.readFileSync chico),
    // y evita quedar pegado al valor que tenía el proceso al arrancar si el
    // usuario cambia el perfil desde Configuración sin reiniciar la app.
    const hardwareProfile = readHardwareProfile();

    // Leer preferencias del proyecto como override suave
    let projectPreferences = {};
    if (memoryOptions.projectId && memoryOptions.projectId !== 'general') {
      try {
        const settingsPath = path.join(
          DATA_DIR, 'users', memoryOptions.userId, 'projects',
          memoryOptions.projectId,
          'projectSettings.json'
        );
        const raw = fs.readFileSync(settingsPath, 'utf8');
        projectPreferences = JSON.parse(raw)?.preferences || {};
      } catch (_) { }
    }
    if (readModelInput(projectPreferences.defaultModel).invalid) {
      console.warn('[CONFIG] Modelo preferido del proyecto no válido; se usa automático');
      delete projectPreferences.defaultModel;
    }

    // Modo: selección manual > preferencia del proyecto > automático
    const effectiveConfigMode = config.mode ||
      (projectPreferences.defaultMode && projectPreferences.defaultMode !== 'auto'
        ? projectPreferences.defaultMode
        : null);

    // Modo Proyecto: dentro de un proyecto con snapshot, se asume que el
    // mensaje se refiere a ese proyecto salvo que la relevancia semántica
    // contra el contenido real sea baja — resolvePatchIntent() consulta los
    // embeddings ANTES de decidir el modo, así "quiero que el botón Copiar
    // también copie el Markdown" puede activar Patch Mode sin que el usuario
    // tenga que nombrar el archivo ni usar un verbo específico. Si no hay
    // relación clara, no fuerza nada — sigue el flujo normal de detección.
    const projectSnapshotItems = focus ? [] : loadProjectSnapshotItems(memoryOptions.projectId, memoryOptions.userId);
    const hasProjectContext = projectSnapshotItems.length > 0;
    const hasProjectFiles = loadProjectFileItems(memoryOptions.projectId, memoryOptions.userId).length > 0;

    const contextFileTypes = loadContextFileTypes(memoryOptions.projectId, memoryOptions.userId);

    let semanticPatchMatch = null;
    if (hasProjectContext && !forcedFunction) {
      const projectDataPath = path.join(DATA_DIR, 'users', memoryOptions.userId, 'projects', memoryOptions.projectId);
      semanticPatchMatch = await resolvePatchIntent(rawTrimmed, projectDataPath, projectSnapshotItems);
    }

    //detectMode() analiza el contenido del mensaje y los archivos adjuntos.
    //Clasifica la petición.
    //Devuelve el modo de trabajo que debe usar Tempest.
    ({ mode, variant, reason } = detectMode({ //Clasificar la petición
      rawMessage: rawTrimmed,
      files,
      configMode: effectiveConfigMode,
      hasProjectContext,
      documentProject: isDocumentContext(contextFileTypes),
      codeProject: hasCodeTypes(contextFileTypes),
      recentCode: String([...memory.getChatHistory(memoryOptions)].reverse().find(m => m.role === 'assistant')?.content || '').includes('```'),
      hasSemanticPatchMatch: !!semanticPatchMatch,
      namesProjectFile: !!findItemNamedInMessage(rawTrimmed, projectSnapshotItems)
    }));

    // Parche y visión leen otros archivos o ninguno: con un documento elegido no aplican.
    if (focus && ((mode === 'coder' && variant === 'patch') || mode === 'visual')) {
      mode = 'general';
      variant = null;
    }

    console.log(`[MODE ROUTER] mode=${mode} variant=${variant} reason="${reason}"`);

    const userMessage = buildPrefixedMessage(rawTrimmed, mode, variant);//Construir el mensaje que se enviará al modelo agregando información según el modo detectado.

    if (!forcedFunction) memory.detectUserData(rawTrimmed, memoryOptions);//Revisa si el usuario escribió información que deba guardarse.

    const wholeDocument = wantsWhole(rawTrimmed) && mode !== 'coder';
    const largeContextConfig = getLargeContextConfig(hardwareProfile);
    const modelIsAuto = (config.primaryModel || projectPreferences.defaultModel || 'auto') === 'auto';
    const profileContext = getParamsFor(largeContextConfig?.model)?.contextSize;
    const largeDocsAllowed = allowsLargeContext(largeContextConfig, profileContext) && modelIsAuto && (mode === 'explain' || mode === 'general');

    // ── Documentos persistentes del chat (v3.1.0) ────────────────────────────
    // Los documentos (no las imágenes) de un chat se guardan completos en disco
    // y se reenvían en cada turno mientras estén activos y quepan. Quedan fuera:
    // Patch Mode, el modo visual, cualquier mensaje que lleve una imagen (esos
    // siguen por el camino temporal de siempre) y el chat provisional 'default'.
    // Ver DECISIONS.md → documentos del chat.
    const chatDocsEligible = !forcedFunction && !focus && memoryOptions.chatId !== memory.DEFAULT_CHAT_ID &&
      !(mode === 'coder' && variant === 'patch') && mode !== 'visual' &&
      !files.some(isImageFile);
    const chatDocsDirInfo = memory.getChatDocsDirInfo(memoryOptions);
    const chosenModel = config.primaryModel || projectPreferences.defaultModel || 'auto';
    const docReadModel = chosenModel !== 'auto' ? chosenModel : resolveCapability('doc-read', hardwareProfile).modelId;
    const docFragmentTokens = getDocFragmentTokens(hardwareProfile, getEffectiveContextSize(docReadModel, 'documents'));
    const documentsWindow = modelIsAuto ? getEffectiveContextSize(docReadModel, 'documents') : 0;
    const documentsEnlarged = documentsWindow > getContextSize(docReadModel);
    let docPreviousFragments = {};
    let docSearchText = rawTrimmed;
    const contextQuestion = hasProjectFiles && mode !== 'coder' && !forcedFunction && files.length === 0
      ? projectSearchText({ question: rawTrimmed, history: memory.getChatHistory(memoryOptions), focus })
      : rawTrimmed;
    if (contextQuestion !== rawTrimmed) trace.contextFollowUp = true;
    let docsNeedLargeWindow = false;
    let chatDocsPrepared = null;
    let docSearch = { orders: {}, trace: [], modelMissing: false };
    let tableDir = null;
    const tableReads = new Map();
    const attachedTableIds = [];
    const tableErrors = [];
    if (chatDocsEligible) {
      const preferredModel = config.primaryModel || projectPreferences.defaultModel || 'auto';
      const provisionalModel = preferredModel !== 'auto'
        ? preferredModel
        : resolveCapability('general-standard', hardwareProfile).modelId;
      const provisionalTokens = chatDocs.computeDocBudgetTokens({
        windowTokens: largeDocsAllowed ? largeContextConfig.contextSize : documentsEnlarged ? documentsWindow : getEffectiveContextSize(provisionalModel),
        replyTokens: getMaxTokens(provisionalModel, rawTrimmed, mode, hardwareProfile, { wholeDocument }),
        historyTokens: chatDocs.HISTORY_RESERVE_TOKENS,
        messageTokens: countTokens(rawTrimmed),
      });
      chatDocsPrepared = await chatDocs.prepareTurn({
        dirInfo: chatDocsDirInfo,
        message: rawTrimmed,
        docFiles: files,
        extractFull: async (file) => {
          const tableRead = tableService.isTableFile(file) ? tableService.readFile(file) : null;
          const item = await extractText(file, chatDocsStore.MAX_STORAGE_CHARS);
          if (!memory.chatExists(memoryOptions)) throw new Error('el chat ya no existe');
          if (tableRead && !item.error) tableReads.set(chatDocsStore.hashContent(item.content), await tableRead);
          return item;
        },
        provisionalBudgetChars: chatDocs.tokensToProvisionalChars(provisionalTokens),
        hasProjectContext: hasProjectContext || hasProjectFiles,
        fragmentTokens: docFragmentTokens,
      });
      docPreviousFragments = chatDocsStore.getLastFragments(chatDocsDirInfo);
      tableDir = path.join(chatDocsDirInfo.projectDir, 'chat-docs', memoryOptions.chatId);
      for (const [hash, read] of tableReads) {
        const doc = chatDocsStore.listDocuments(chatDocsDirInfo).find((d) => d.contentHash === hash);
        if (!doc) continue;
        if (read.error) tableErrors.push(`No pude preparar «${doc.name}» para calcular: ${read.error}.`);
        else if (tableStore.save(tableDir, doc.id, read.tables)) attachedTableIds.push(doc.id);
      }
      chatDocsPrepared = chatDocs.skipDocumentsForSmallTalk(chatDocsPrepared, rawTrimmed);
      if (!chatDocsPrepared.shortCircuit) {
        docSearchText = chatDocs.resolveSearchText({
          prepared: chatDocsPrepared,
          message: rawTrimmed,
          previousMessages: memory.getChatHistory(memoryOptions).filter((m) => m.role === 'user').map((m) => m.content),
          readText: (id) => chatDocsStore.getDocumentText(chatDocsDirInfo, id),
          fragmentTokens: docFragmentTokens,
        });
        docSearch = await chatDocs.searchDocuments({
          config: require('../services/profiles/profile.service').getActiveProfile()?.functions?.docSearch,
          dirInfo: chatDocsDirInfo,
          selection: chatDocsPrepared.selection,
          readText: (id) => chatDocsStore.getDocumentText(chatDocsDirInfo, id),
          message: docSearchText,
          fragmentTokens: docFragmentTokens,
          signal: abortController.signal,
        });
        if (docSearch.trace.length || docSearch.modelMissing) trace.docSearch = { docs: docSearch.trace, modelMissing: docSearch.modelMissing };
      }
      // Compuerta: si ninguna palabra de la pregunta aparece en el texto, no se
      // llama al modelo (un 3B con el documento entero inventa en vez de decir
      // "no aparece"). Ver DECISIONS.md → documentos del chat.
      if (!chatDocsPrepared.shortCircuit) {
        const checkGate = (message) => chatDocs.checkNoMatchGate({
          selection: chatDocsPrepared.selection,
          readText: (id) => chatDocsStore.getDocumentText(chatDocsDirInfo, id),
          message,
          fragmentTokens: docFragmentTokens,
          externalOrders: docSearch.orders,
        });
        const gate = checkGate(docSearchText) && checkGate(rawTrimmed);
        if (gate && !(hasProjectFiles && await projectFilesMatch(memoryOptions.projectId, memoryOptions.userId, contextQuestion))) {
          console.log(`[CHAT DOCS] sin coincidencia: ${gate.words.join(', ')} no aparece(n) en el texto`);
          chatDocsPrepared.shortCircuit = { reason: 'no_match', text: chatDocs.NOTICES.noMatch(gate.words, gate.names, docSearch.trace.length > 0) + (docSearch.modelMissing ? ` ${chatDocs.NOTICES.searchModelMissing}` : '') };
        }
      }
      // ¿Hace falta la ventana ampliada? Se compara lo que se enviaría (fragmentos
      // si la pregunta los permite, documento completo si no) contra el
      // presupuesto REAL de la ventana normal del modelo de lectura, no contra un
      // número fijo de caracteres.
      if (largeDocsAllowed && !chatDocsPrepared.shortCircuit && chatDocsPrepared.selection?.outcome === 'select') {
        const readModel = resolveCapability('doc-read', hardwareProfile).modelId;
        const normalBudgetTokens = chatDocs.computeDocBudgetTokens({
          windowTokens: getEffectiveContextSize(readModel, 'documents'),
          replyTokens: getMaxTokens(readModel, rawTrimmed, mode, hardwareProfile, { wholeDocument }),
          historyTokens: chatDocs.HISTORY_RESERVE_TOKENS,
          messageTokens: countTokens(rawTrimmed),
        });
        const estimatedTokens = chatDocs.estimateSentTokens({
          selection: chatDocsPrepared.selection,
          readText: (id) => chatDocsStore.getDocumentText(chatDocsDirInfo, id),
          query: docSearchText,
          previousFragments: docPreviousFragments,
          fragmentTokens: docFragmentTokens,
          externalOrders: docSearch.orders,
        });
        docsNeedLargeWindow = estimatedTokens > normalBudgetTokens;
        console.log(`[CHAT DOCS] estimado=${estimatedTokens}tok presupuesto ventana normal=${normalBudgetTokens}tok → ventana ampliada: ${docsNeedLargeWindow ? 'sí' : 'no'}`);
      }
      trace.chatDocs = {
        activeCount: chatDocsPrepared.activeCount,
        attachedNow: chatDocsPrepared.attachedNow.length,
        errors: chatDocsPrepared.errors.length,
        shortCircuit: chatDocsPrepared.shortCircuit?.reason || null,
        outcome: chatDocsPrepared.selection?.outcome || null,
        followUp: docSearchText !== rawTrimmed,
      };
    }

    const patching = mode === 'coder' && variant === 'patch';
    const orderGuard = hiddenOrders.createGuard({ fence: isOn('orderFence') && !patching, mark: isOn('orderMark') && !patching });
    const { context: attachmentContext, meta: legacyAttachmentsMeta } = await buildAttachmentContext(chatDocsEligible ? [] : files, {
      guard: orderGuard,
      maxChars: largeDocsAllowed ? largeContextConfig.maxAttachmentChars : undefined,
      question: isAttachmentOnly(rawTrimmed) ? '' : rawTrimmed,
      language: getResponseLanguage(memoryOptions.userId, memoryOptions.projectId).language,
    }); //Hay archivos adjuntos. Necesito convertirlos en contexto.
    const attachmentsMeta = [
      ...legacyAttachmentsMeta,
      ...(chatDocsPrepared?.attachedNow || []).map((d) => ({
        name: d.name, type: d.type, truncated: false, chatDocument: true,
        originalChars: d.originalChars, sentChars: d.chars,
      })),
    ];
    const needsLargeContext = largeDocsAllowed && (
      legacyAttachmentsMeta.some((a) => (a?.originalChars ?? a?.sentChars ?? 0) > ATTACHMENT_MAX_CHARS) ||
      docsNeedLargeWindow
    );
    if (needsLargeContext) {
      console.log(`[LARGE CONTEXT] adjunto largo detectado (tope=${largeContextConfig.maxAttachmentChars} chars) — se pedirá modelo con ventana ${largeContextConfig.contextSize}`);
    }
    console.log(`[PATCH DEBUG] files.length=${files.length} attachmentContext.length=${attachmentContext?.length || 0}`);
    const attachmentNames = getAttachmentNames(files);
    trace.attachments = attachmentsMeta; // [{name, type, truncated, confidence?, visionUsed?, ...}] — ver attachment.service.js
    const visionTokens = sumVisionTokens(attachmentsMeta);

    // Alguna imagen pedía análisis visual y no había forma de dárselo. Viaja
    // hasta el frontend en el evento [DONE] para que dibuje el aviso con el
    // enlace de descarga de Ollama — un aviso con hipervínculo no puede pasar
    // por el modelo de chat, que lo parafrasearía y se comería el enlace. Ver
    // image.extractor.js y DECISIONS.md.
    const visionUnavailable = attachmentsMeta.some((a) => a?.visionUnavailable === true);

    // Adjuntos que no entraron completos. attachment.service.js recorta en
    // MAX_CHARS y, en documentos, descarta la parte del medio; el aviso que
    // inserta en el texto va dirigido al modelo, no al usuario. Viaja en el
    // evento [DONE] para que la interfaz lo muestre: sin esto, una respuesta
    // basada en una fracción del archivo se lee igual que una completa.
    const truncatedAttachments = attachmentsMeta
      .filter((a) => a?.truncated)
      .map((a) => ({
        name: a.name,
        sent: typeof a.sentChars === 'number' ? a.sentChars : null,
        total: typeof a.originalChars === 'number' ? a.originalChars : null,
      }));

    // ── Cálculo sobre Excel/CSV: lo hace el código, sin modelo ──
    const tableTurn = chatDocsEligible && [undefined, 'no_match'].includes(chatDocsPrepared?.shortCircuit?.reason)
      ? tableService.readErrorTurn(rawTrimmed, tableErrors) || tableService.answerTurn({
        message: rawTrimmed,
        dir: tableDir,
        documents: chatDocsStore.listDocuments(chatDocsDirInfo),
        attachedIds: attachedTableIds,
      })
      : null;
    if (tableTurn) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();
      res.write(`data: ${JSON.stringify(tableTurn.text)}\n\n`);
      const finishedAt = writeDone({ attachments: attachmentNames, model: null, visionUnavailable: false, truncatedAttachments: [], analysis: tableTurn.analysis || null, documents: chatDocs.buildDonePayload({ prepared: chatDocsPrepared, rendered: null }) });
      res.end();
      saveQuestion(rawTrimmed);
      memory.addChatHistoryMessage('assistant', tableTurn.text, memoryOptions, { ...(tableTurn.analysis && { analysis: tableTurn.analysis }), timestamp: finishedAt });
      trace.tableAnalysis = { kind: tableTurn.kind, reason: tableTurn.reason || null, rowsUsed: tableTurn.analysis?.rowsUsed ?? null };
      logRequest({ ...trace, ok: true, skippedGeneration: true });
      return;
    }

    // ── Crear video: va antes que imagen y no invoca al chat ──
    const mediaFunction = pickMediaFunction({ message: rawTrimmed, hasFiles: files.length > 0, coderMode: String(effectiveConfigMode || '').startsWith('coder'), forced: forcedFunction });
    if (forcedFunction) trace.forceFunction = forcedFunction;

    if (mediaFunction === 'videoGen') {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();
      let videoText;
      let videoMeta = null;
      try {
        const result = await videoGeneration.generateFromMessage({
          message: rawTrimmed,
          chatId: memoryOptions.chatId,
          forced: Boolean(forcedFunction),
          signal: abortController.signal,
          onProgress: (progress) => { if (!res.writableEnded) res.write(`data: [PROGRESS] ${JSON.stringify(progress)}\n\n`); }
        });
        if (result.ok) {
          fileOwner.claimUrl(result.url, memoryOptions.userId);
          videoMeta = { url: result.url, prompt: result.prompt, seed: result.seed, steps: result.steps, width: result.width, height: result.height, frames: result.frames, fps: result.fps };
          const seconds = Math.round((result.elapsedMs || 0) / 1000);
          videoText = `Video generado (semilla ${result.seed}, ${result.frames} fotogramas, ${seconds} s).\n\n[Abrir el video](http://localhost:3005${result.url})`;
          if (result.soundNotice) videoText += `\n\n${result.soundNotice}`;
        } else {
          videoText = result.notice || 'Se canceló la creación del video.';
        }
        trace.videoGen = result.ok
          ? { model: result.model, steps: result.steps, width: result.width, height: result.height, frames: result.frames, seed: result.seed, elapsedMs: result.elapsedMs, vramPeakBytes: result.vramPeakBytes, sound: result.sound, soundReason: result.soundReason }
          : { state: result.state };
      } catch (err) {
        console.error('[videoGen] Falló la generación:', err.message);
        videoText = `No se pudo generar el video: ${err.message}`;
        trace.videoGen = { error: err.message };
      }
      let finishedAt = stoppedAt || new Date().toISOString();
      if (!res.writableEnded && !res.destroyed) {
        res.write(`data: ${JSON.stringify(videoText)}\n\n`);
        finishedAt = writeDone({ attachments: attachmentNames, model: null, visionUnavailable: false, truncatedAttachments: [], videoGen: videoMeta });
        res.end();
      }
      saveQuestion(rawTrimmed);
      memory.addChatHistoryMessage('assistant', videoText, memoryOptions, { timestamp: finishedAt });
      logRequest({ ...trace, ok: !trace.videoGen.error, skippedGeneration: true });
      return;
    }

    // ── Generar imagen: el mensaje pide crear una imagen, no se invoca al chat ──
    if (mediaFunction === 'imageGen') {
      let imageText;
      let imageMeta = null;
      try {
        const result = await imageGeneration.generate({ message: rawTrimmed, chatId: memoryOptions.chatId, forced: Boolean(forcedFunction) });
        if (result.ok) {
          fileOwner.claimUrl(result.url, memoryOptions.userId);
          imageMeta = { url: result.url, prompt: result.prompt, seed: result.seed, steps: result.steps, width: result.width, height: result.height };
          const seconds = Math.round((result.timings?.generate_ms || 0) / 100) / 10;
          imageText = `Imagen generada (semilla ${result.seed}, ${result.steps} pasos, ${seconds} s).\n\n[Abrir la imagen](http://localhost:3005${result.url})`;
        } else {
          imageText = result.notice;
        }
        trace.imageGen = result.ok
          ? { model: result.model, device: result.device, steps: result.steps, width: result.width, height: result.height, seed: result.seed, timings: result.timings, vramPeakBytes: result.vramPeakBytes }
          : { state: result.state };
      } catch (err) {
        console.error('[imageGen] Falló la generación:', err.message);
        imageText = `No se pudo generar la imagen: ${err.message}`;
        trace.imageGen = { error: err.message };
      }
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();
      res.write(`data: ${JSON.stringify(imageText)}\n\n`);
      const finishedAt = writeDone({ attachments: attachmentNames, model: null, visionUnavailable: false, truncatedAttachments: [], imageGen: imageMeta });
      res.end();
      saveQuestion(rawTrimmed);
      memory.addChatHistoryMessage('assistant', imageText, memoryOptions, { timestamp: finishedAt });
      logRequest({ ...trace, ok: !trace.imageGen.error, skippedGeneration: true });
      return;
    }

    // ── Cortocircuito de documentos: no se invoca al modelo ───────────────────
    // El documento nombrado está quitado / con error / perdido, el mensaje habla
    // de "el documento" y no hay ninguno, o hay varios que no caben y no se sabe
    // cuál quiere. Responder con el modelo sería inventar. El aviso viaja como
    // una respuesta normal y se guarda en el historial (si no, la pregunta
    // quedaría huérfana al recargar). Ver chat-docs.service.js.
    const fileList = !focus && files.length === 0 && !chatDocsPrepared?.selection?.included?.length && hasProjectFiles
      ? await projectFileList(memoryOptions.projectId, memoryOptions.userId, rawTrimmed)
      : null;
    let missingText = !focus && !fileList && files.length === 0 && !chatDocsPrepared?.selection?.included?.length && hasProjectFiles && !config.webSearch
      ? await projectNotFound(memoryOptions.projectId, memoryOptions.userId, rawTrimmed)
      : null;
    if (missingText && contextQuestion !== rawTrimmed) {
      missingText = await projectNotFound(memoryOptions.projectId, memoryOptions.userId, contextQuestion);
    }
    const directText = fileList?.text || missingText;
    if (directText) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();
      res.write(`data: ${JSON.stringify(directText)}\n\n`);
      const finishedAt = writeDone({ attachments: [], model: null, visionUnavailable: false, truncatedAttachments: [] });
      res.end();
      saveQuestion(rawTrimmed);
      memory.addChatHistoryMessage('assistant', directText, memoryOptions, { timestamp: finishedAt });
      logRequest({ ...trace, ok: true, skippedGeneration: true, fileList: fileList?.count, notFound: !!missingText });
      return;
    }

    if (chatDocsPrepared?.shortCircuit) {
      const sc = chatDocsPrepared.shortCircuit;
      console.log(`[CHAT DOCS] cortocircuito: ${sc.reason}`);
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();
      res.write(`data: ${JSON.stringify(sc.text)}\n\n`);
      const finishedAt = writeDone({
        attachments: attachmentNames, model: null, visionUnavailable: false, truncatedAttachments: [],
        documents: chatDocs.buildDonePayload({ prepared: chatDocsPrepared, rendered: null }),
      });
      res.end();
      saveQuestion(rawTrimmed);
      memory.addChatHistoryMessage('assistant', sc.text, memoryOptions, { timestamp: finishedAt });
      logRequest({ ...trace, ok: true, skippedGeneration: true });
      return;
    }

    // ── Cortocircuito: sin visión no se invoca al modelo ──────────────────
    // Antes se seguía igual y el modelo generaba una respuesta a partir del
    // placeholder. En una prueba real con el registro borrado, eso produjo una
    // descripción DETALLADA E INVENTADA de una imagen que nadie miró
    // ("pantallas con pestañas abiertas", "un artículo titulado...", nada de
    // eso existía) — contradiciendo la tarjeta de aviso que aparecía justo
    // debajo. O sea: no era solo gasto de recursos, era el modelo alucinando
    // con confianza sobre algo que no puede ver.
    //
    // Con `visionUnavailable` ya sabemos que no hay ningún contenido real de
    // la imagen para razonar. Se responde solo con la tarjeta y se corta ahí:
    // sin cargar modelo, sin generar, al instante. El pedido del usuario era
    // "que deje de pensar si falta uno de los 4"; el motivo de fondo resultó
    // ser más fuerte que el rendimiento.
    if (visionUnavailable) {
      const activeProfile = require('../services/profiles/profile.service').getActiveProfile();
      const visionSwitch = activeProfile?.functions?.vision;
      const isOff = activeProfile?.origin === 'auto' ? visionSwitch?.enabled === false : Boolean(activeProfile) && !visionSwitch?.enabled;
      const visionOff = isOff ? activeProfile.name : null;
      const visionMissing = attachmentsMeta.map((a) => a?.visionMissing).find(Boolean) || null;
      const noticeText = visionOff
        ? `El lector de imagen está deshabilitado en el perfil «${visionOff}». Activa «Imagen» en Configuración → Modelos para analizar imágenes.`
        : visionMissing === 'failed'
          ? 'No se pudo analizar la imagen esta vez, así que no respondí para no inventar su contenido. Vuelve a intentarlo; ' +
            'si se repite, revisa el motor de imagen en Configuración → Modelos.'
          : visionMissing === 'registration'
          ? 'El análisis de imágenes no está disponible: el modelo de imagen del perfil activo todavía no está registrado en Ollama. ' +
            'Regístralo con «Registrar en Ollama» en Configuración → Modelos → Perfiles, en el bloque Visión.'
          : visionMissing === 'files'
          ? 'El análisis de imágenes no está disponible: faltan en el disco el modelo de imagen o su mmproj del perfil activo.'
          : visionMissing === 'python'
          ? 'El análisis de imágenes no está disponible: el perfil activo usa el motor Python para Imagen y no está instalado. ' +
            'Instálalo en Configuración → Modelos → Motores.'
          : 'El análisis de imágenes no está disponible. Para habilitarlo, el perfil activo necesita ' +
            'un modelo de imagen (Configuración → Modelos) y Ollama instalado.';

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();
      const finishedAt = writeDone({ attachments: attachmentNames, model: null, visionUnavailable: true, visionOff, visionMissing, truncatedAttachments });
      res.end();

      // OJO con el orden: el guardado normal del mensaje del usuario ocurre más
      // abajo (justo antes de invocar al modelo), así que este return se lo
      // saltearía y el chat quedaría sin el mensaje NI la respuesta al
      // recargar — como si nunca hubiera pasado nada. Se guardan los dos acá.
      // La tarjeta con el enlace es solo de la sesión viva; el historial
      // guarda el equivalente en texto plano.
      saveQuestion(rawTrimmed);
      memory.addChatHistoryMessage('assistant', noticeText, memoryOptions, { timestamp: finishedAt });
      logRequest({ ...trace, ok: true, visionUnavailable: true, skippedGeneration: true });
      return;
    }

    // Si el modo es visual y LLaVA ya describió la imagen, responder directamente
    const isVisionResponse = mode === 'visual' && attachmentContext && attachmentContext.includes('Análisis visual:');//¿Es una petición visual?

    // Extraer descripción para usarla como query de búsqueda web
    let visionDescription = '';
    if (isVisionResponse) {
      const descMatch = attachmentContext.match(/Análisis visual:[^\]]+\]\n\n([\s\S]+?)\n\n--- FIN DE ARCHIVOS ---/s);
      visionDescription = descMatch ? descMatch[1].trim() : '';
    }

    // mode.router.js pone mode='visual' apenas ve un adjunto de imagen, antes
    // de saber si la categoría real ('document') o una falla de describeImage()
    // van a terminar generando la respuesta con un modelo de texto en vez de
    // LLaVA. `effectiveMode` es el mode real de la generación: 'visual' solo
    // cuando de verdad hay una respuesta de visión (isVisionResponse), si no
    // cae a 'general'. Se usa para TODO lo que depende de qué modelo termina
    // generando — selección de modelo (detectBestModel) y el prompt de sistema
    // (buildSystemPrompt vía streamOptions.mode). Antes solo se corregía la
    // selección de modelo: el prompt de sistema seguía diciendo "sos un
    // asistente especializado en análisis visual... el usuario te compartió
    // una imagen" a un modelo de texto que nunca vio ninguna imagen (solo
    // texto de OCR) — encontrado revisando el log de `buildSystemPrompt`
    // (`mode: visual` ahí mismo, aunque el modelo cargado era `qwen2.5-3b-q5`).
    // Ver DECISIONS.md.
    const effectiveMode = (mode === 'visual' && !isVisionResponse) ? 'general' : mode;

    const effectiveContext = (mode === 'coder' && variant === 'patch' && attachmentContext)
      ? attachmentContext.slice(0, 800) + (attachmentContext.length > 800 ? '\n[... truncado para patch mode ...]' : '')
      : attachmentContext;
    if (mode === 'coder' && variant === 'patch') { //¿Es Patch Mode?  Si la respuesta es sí, hace otra preparación especial.
      console.log(`[PATCH CONTEXT] effectiveContext.length=${effectiveContext?.length || 0}`);
    }

    // Patch Mode: inyectar archivo relevante del snapshot en el mensaje del usuario
    let patchGrounding = '';
    let patchGroundingInfo = null;
    if (mode === 'coder' && variant === 'patch' && memoryOptions.projectId && memoryOptions.projectId !== 'general') {
      const groundingResult = await buildPatchGrounding(rawTrimmed, memoryOptions.projectId, memoryOptions.userId, semanticPatchMatch, hardwareProfile);
      patchGrounding = groundingResult.text;
      patchGroundingInfo = groundingResult;
      trace.patchTargetFile = groundingResult.targetFile;
      if (groundingResult.reason) trace.patchGroundingReason = groundingResult.reason;
      if (patchGrounding) {
        console.log(`[PATCH GROUNDING] bloque inyectado (${patchGrounding.length} chars)`);
      }
    }

    // Patch mode con adjunto y SIN grounding del snapshot: el bloque del
    // snapshot es el que normalmente le dice al modelo la ruta del archivo
    // (`Archivo: <relPath>`), y de ahí la saca el botón "Aplicar". Sin él, el
    // modelo la inventa. Se le da la ruta real resuelta contra el índice del
    // proyecto; si el adjunto no pertenece a este proyecto se usa el nombre a
    // secas y "Aplicar" fallará diciendo que no existe, que es la verdad.
    let attachmentPathHeader = '';
    if (mode === 'coder' && variant === 'patch' && !patchGrounding && effectiveContext) {
      const firstName = attachmentsMeta?.[0]?.name;
      if (firstName) {
        const relPath = resolveAttachmentRelPath(firstName, memoryOptions.projectId, memoryOptions.userId) || firstName;
        attachmentPathHeader = `Archivo: ${relPath}\n`;
        trace.patchTargetFile = relPath;
      }
    }

    let baseMessage = patchGrounding
      ? `${patchGrounding}\n${userMessage}${effectiveContext ? '\n\n' + effectiveContext : ''}`
      : (effectiveContext ? `${attachmentPathHeader}${userMessage}\n\n${effectiveContext}` : userMessage);

    // Búsqueda web — inyectar resultados como contexto si está activa.
    // Se resuelve el registro (perfil asignado o config propia "sin perfil")
    // del usuario que realmente está preguntando — nunca un config global
    // compartido, así cada perfil/usuario usa SU PROPIA API key en runtime.
    let webSearchContext = '';
    const requestUsername = req.user?.username;
    const searchRecord = getEffectiveSearchRecord(requestUsername);
    // Sin imagen, la consulta se arma con el tema del chat. En este punto el
    // mensaje actual todavía no se guardó en el historial, así que lo que
    // devuelve getChatHistory() son solo los turnos anteriores.
    //
    // Acá queda la consulta provisional (sin usar el modelo), que alcanza
    // para decidir si hay algo que buscar. La definitiva se resuelve más
    // abajo, recién cuando ya se sabe que la búsqueda se va a hacer — ver
    // resolveSearchQuery en search/query.rewriter.js.
    const isVisionQuery = !!(isVisionResponse && visionDescription);
    const previousUserMessages = (!isVisionQuery && config.webSearch)
      ? memory.getChatHistory(memoryOptions).filter(m => m.role === 'user').map(m => m.content)
      : [];
    let effectiveSearchQuery = isVisionQuery
      ? (rawTrimmed ? `${rawTrimmed} ${visionDescription.slice(0, 200)}` : visionDescription.slice(0, 300))
      : (config.webSearch ? buildContextualQuery(rawTrimmed, previousUserMessages) : rawTrimmed);

    // Patch mode nunca busca en la web. La consulta que se mandaría es el
    // pedido literal del usuario ("dame el diff para agregar un console.log a
    // index.js"), que como término de búsqueda no significa nada: devuelve
    // tutoriales genéricos de console.log. Ese ruido entra al prompt y compite
    // por el presupuesto de contexto con lo único que importa en patch mode,
    // que es el contenido real del archivo — y el presupuesto ahí ya es
    // ajustado (ver [CONTEXT BUDGET] con deepseek). `coder/hybrid` SÍ conserva
    // la búsqueda: ahí consultar documentación o una API sí aporta.
    const skipSearchForPatch = (mode === 'coder' && variant === 'patch');
    trace.webSearch = {
      enabled: !!config.webSearch,
      provider: config.searchProvider || null,
      attempted: false,
      rateLimited: false,
      resultCount: 0,
      error: null,
      skippedForPatch: skipSearchForPatch,
      querySource: isVisionQuery ? 'vision' : null
    };
    if (!skipSearchForPatch && config.webSearch && config.searchProvider && searchRecord?.globalEnabled && effectiveSearchQuery && effectiveSearchQuery.length >= 8) {
      if (_isSearchRateLimited(memoryOptions.userId)) {
        trace.webSearch.rateLimited = true;
        console.warn(`[WEB SEARCH] Rate limited — userId: ${memoryOptions.userId}`);
      } else {
        trace.webSearch.attempted = true;
        if (!isVisionQuery) {
          const resolvedQuery = await resolveSearchQuery({ message: rawTrimmed, previousUserMessages });
          effectiveSearchQuery = resolvedQuery.query;
          trace.webSearch.querySource = resolvedQuery.source;
        }
        const { results, error: searchError, receivedCount } = await webSearch(effectiveSearchQuery, config.searchProvider, { username: requestUsername }); //¿La búsqueda web está habilitada?
        trace.webSearch.resultCount = results.length;
        // Cuántos devolvió el proveedor antes de dejar uno por sitio.
        trace.webSearch.receivedCount = receivedCount ?? results.length;
        trace.webSearch.error = searchError;
        // Detalle de cada resultado para el log de diagnóstico: sin esto, cuando
        // el modelo usa menos fuentes de las que llegaron no hay forma de saber
        // si la página no servía o si el dato quedó fuera del tramo que se le
        // pasa al modelo (`truncated`). El largo y el corte se registran
        // siempre; título y URL, solo con el consentimiento de log del usuario,
        // porque dejan ver qué se buscó.
        const logSearchContent = getUserLogConsent(req.user?.username).allowPersonalDataLog;
        const snippetMaxChars = getSnippetMaxChars(hardwareProfile);
        trace.webSearch.results = results.map(r => {
          const chars = (r.snippet || '').length;
          const entry = { chars, truncated: chars > snippetMaxChars };
          if (logSearchContent) {
            entry.title = (r.title || '').slice(0, 120);
            entry.url = r.url || '';
          }
          return entry;
        });
        if (results.length > 0) {
          const guarded = results.map((r) => {
            const site = String(r.url || '').replace(/^\w+:\/\/(www\.)?/, '').split('/')[0] || 'resultado web';
            return { ...r, title: orderGuard(site, r.title || ''), snippet: orderGuard(site, r.snippet || '') };
          });
          webSearchContext = formatResultsAsContext(guarded, effectiveSearchQuery, { hardwareProfile });
          console.log(`[WEB SEARCH] provider=${config.searchProvider} | user=${requestUsername || '(sin sesión)'} | ${results.length} resultados (de ${trace.webSearch.receivedCount} recibidos) | origen=${trace.webSearch.querySource}${logSearchContent ? ` | query: "${effectiveSearchQuery.slice(0, 120)}"` : ''}`);
          results.forEach((r, i) => {
            const chars = (r.snippet || '').length;
            console.log(`[WEB SEARCH]   ${i + 1}. ${chars} chars${chars > snippetMaxChars ? ` (el modelo ve ${snippetMaxChars})` : ''}${logSearchContent ? ` | ${r.url || '(sin URL)'} | ${(r.title || '').slice(0, 60)}` : ''}`);
          });
        } else if (searchError) {
          // BUG REAL corregido (ver ROADMAP.md → "Búsqueda web"): antes esta
          // rama no existía y un fallo de provider (ej. SearXNG sin Docker
          // levantado) quedaba indistinguible de "búsqueda deshabilitada" —
          // el modelo respondía con conocimiento desactualizado sin avisar.
          // Alcance del fix: solo avisar honestamente, NO auto-levantar
          // SearXNG (eso queda documentado aparte).
          console.warn(`[WEB SEARCH] Falló — provider=${config.searchProvider} | user=${requestUsername || '(sin sesión)'} | error="${searchError}"`);
          webSearchContext = `[BÚSQUEDA WEB — intentada y falló: ${searchError}]\nINSTRUCCIÓN OBLIGATORIA: no tenés resultados de búsqueda reales para esta consulta. Respondé con tu conocimiento general, pero aclará explícitamente al usuario que no pudiste buscar información actualizada en este momento (por ejemplo: "no pude verificar esto con una búsqueda en tiempo real, así que puede estar desactualizado") antes de dar la respuesta.`;
        }
      }
    }

    let finalMessage = webSearchContext
      ? `${baseMessage}\n\n${webSearchContext}`
      : baseMessage;

    // Visual + búsqueda: reemplazar mensaje para evitar que el modelo repita el contexto crudo
    if (isVisionResponse && webSearchContext && visionDescription) {
      finalMessage = `[DESCRIPCIÓN DE LA IMAGEN]\n${visionDescription}\n[FIN DESCRIPCIÓN]\n\n${webSearchContext}\n\nINSTRUCCIÓN: NO repitas la descripción. Responde DIRECTAMENTE a la pregunta usando los resultados de búsqueda. Si los resultados identifican el juego/lugar/producto, responde con esa información específica.\n\nPregunta: ${rawTrimmed || 'Analiza la imagen.'}`;
    }

    let projectGrounding = { hint: '', absent: [], sources: '' };
    if (!webSearchContext && attachmentNames.length === 0 && !chatDocsPrepared?.selection?.included?.length) {
      projectGrounding = await projectQuestionHint(memoryOptions.projectId, memoryOptions.userId, rawTrimmed, focus);
      if (projectGrounding.hint) finalMessage = `${finalMessage}\n\n${projectGrounding.hint}`;
    }
    const askQuote = mode !== 'coder' && !!projectGrounding.sources && rawTrimmed.includes('?');
    if (askQuote) {
      finalMessage = `${finalMessage}\n\n${QUOTE_INSTRUCTION}`;
    }

    const historialMessage = rawTrimmed;

    saveQuestion(historialMessage); //Antes de enviar la petición al modelo, guarda el mensaje del usuario en el historial.

    if (attachmentContext) {
      memory.addMessage('user', attachmentContext, memoryOptions);
    }


    // Selección de modelo: manual > preferencia del proyecto > automático
    const resolvedModel = config.primaryModel || projectPreferences.defaultModel || 'auto';

    let contextSize = 0;
    let largeContextSize = null;
    selectedModel = resolvedModel;
    if (resolvedModel === 'auto') {
      if (memoryOptions.projectId && memoryOptions.projectId !== 'general') {
        try {
          const ctxIndexPath = path.join(
            DATA_DIR, 'users', memoryOptions.userId, 'projects',
            memoryOptions.projectId,
            'context/index.json'
          );
          const ctxIndex = JSON.parse(fs.readFileSync(ctxIndexPath, 'utf8'));
          const items = scopeItems(ctxIndex.items || [], focus);
          items.forEach(item => {
            if (item.enabled !== false) {
              if (!isProjectFile(item)) contextSize += item.sizeBytes || 0;
            }
          });
          contextSize += estimateFilesChars(items);
        } catch (_) { }
      }

      const routerDecision = detectBestModel({
        rawMessage: rawTrimmed,
        mode: effectiveMode,
        variant,
        files,
        contextSize,
        contextFileTypes,
        autoProfile: config.autoProfile || 'balanceado',
        hardware: hardwareProfile,
        needsLargeContext,
        hasChatDocs: (chatDocsPrepared?.selection?.included?.length || 0) > 0 || (!!focus && wholeDocument && documentsEnlarged),
      });
      selectedModel = routerDecision.model;
      if (routerDecision.replaced) trace.modelFallback = { from: routerDecision.replaced, to: routerDecision.model };
      selectedEngine = routerDecision.engine || require('../services/profiles/profile.service').generalEngineId();
      useFunction(routerDecision.fn);
      trace.routerFunction = { fn: routerDecision.fn, wanted: routerDecision.taskFn, trigger: routerDecision.trigger, engine: selectedEngine, alias: routerDecision.alias || null };
      if (needsLargeContext) {
        if (routerDecision.alias === 'large-context' && routerDecision.model === largeContextConfig.model) {
          largeContextSize = largeContextConfig.contextSize;
          console.log(`[LARGE CONTEXT] modelo=${selectedModel} contextSize=${largeContextSize}`);
        } else {
          console.warn(`[LARGE CONTEXT] el router no devolvió el modelo de ventana ampliada (alias=${routerDecision.alias}, modelo=${selectedModel}) — el adjunto puede no caber`);
        }
      }
    } else {
      const manual = classify({ rawMessage: rawTrimmed, mode: effectiveMode, variant, files, contextFileTypes });
      useFunction(manual.fn);
      selectedEngine = require('../services/profiles/profile.service').generalEngineId();
      trace.routerFunction = { fn: manual.fn, wanted: manual.fn, trigger: manual.trigger };
    }

    // Una ventana grande se comprueba contra la VRAM libre y baja solo en este
    // mensaje; el perfil no cambia.
    let fittedWindow = null;
    const wantedWindow = getEffectiveContextSize(selectedModel);
    const safeWindow = Math.max(getContextSize(selectedModel), LARGE_WINDOW_FROM);
    if (!largeContextSize && wantedWindow > safeWindow && resolveChatEngineId(selectedEngine) === 'node-llama-cpp') {
      fittedWindow = await fitWindow({
        engine: getEngine('node-llama-cpp'),
        modelPath: resolveModelPath(selectedModel),
        gpuLayers: getEffectiveGpuLayers(selectedModel),
        wanted: wantedWindow,
        normal: safeWindow,
        floor: SMALLEST_FITTED_WINDOW,
        busy: require('../services/engine/model.lifecycle').getState().activeLeases > 0,
      });
      trace.window = { wanted: wantedWindow, used: fittedWindow };
      if (fittedWindow < wantedWindow) console.warn(`[WINDOW] ${selectedModel}: ${wantedWindow} no cabe en la VRAM libre, se usa ${fittedWindow}`);
    }

    // Documentos del chat: con el modelo y la ventana YA decididos se arma el
    // bloque con el presupuesto real (ventana − sistema − respuesta − historial −
    // mensaje − margen). Lo que no cabe NO se recorta en silencio: el encabezado
    // le dice al modelo qué rangos recibió, y el [DONE] se lo dice al usuario.
    let chatDocsRendered = null;
    let messageWithoutDocs = null;
    if (chatDocsPrepared?.selection?.outcome === 'select') {
      const docWindowTokens = largeContextSize || fittedWindow || getEffectiveContextSize(selectedModel);
      const docReplyTokens = webSearchContext ? 650 : getMaxTokens(selectedModel, rawTrimmed, mode, hardwareProfile, { wholeDocument });
      const previousTurns = memory.getChatHistory(memoryOptions).slice(0, -1); // el mensaje actual ya se guardó
      const docSkipHistory = !!(chatDocsPrepared.newDocsThisTurn || chatDocsPrepared.compareTurn);
      const docHistoryTokens = docSkipHistory ? 0 : countTokens(previousTurns.slice(-6).map((m) => m.content).join('\n'));
      const docBudgetTokens = chatDocs.computeDocBudgetTokens({
        windowTokens: docWindowTokens,
        replyTokens: docReplyTokens,
        historyTokens: docHistoryTokens,
        messageTokens: countTokens(finalMessage),
      });
      chatDocsRendered = chatDocs.renderForModel({
        selection: chatDocsPrepared.selection,
        readText: (id) => chatDocsStore.getDocumentText(chatDocsDirInfo, id),
        countTokens,
        budgetTokens: docBudgetTokens,
        query: rawTrimmed,
        searchText: docSearchText,
        previousFragments: docPreviousFragments,
        fragmentTokens: docFragmentTokens,
        externalOrders: docSearch.orders,
        guard: orderGuard,
      });
      messageWithoutDocs = finalMessage;
      if (chatDocsRendered.block) finalMessage = `${finalMessage}\n\n${chatDocsRendered.block}`;
      for (const u of chatDocsRendered.used) {
        if (u.completeness === 'partial') truncatedAttachments.push({ name: u.name, sent: u.sentChars, total: u.originalChars });
      }
      trace.chatDocs = {
        ...trace.chatDocs,
        windowTokens: docWindowTokens,
        budgetTokens: docBudgetTokens,
        used: chatDocsRendered.used.map((u) => ({ completeness: u.completeness, sentChars: u.sentChars, originalChars: u.originalChars, fragments: u.fragmentCount ? `${u.fragmentCount}/${u.totalFragments}` : null, absentWords: u.absentWords || null, sampling: u.sampling || null, parts: u.ranges ? u.ranges.length : null })),
        omitted: chatDocsRendered.omitted.map((o) => o.reason),
        historySkipped: docSkipHistory,
      };
      console.log(`[CHAT DOCS] ventana=${docWindowTokens} presupuesto=${docBudgetTokens}tok usados=${chatDocsRendered.used.length} omitidos=${chatDocsRendered.omitted.length}`);
    } else if (chatDocsEligible && !hasProjectFiles && !chatDocsPrepared?.shortCircuit && chatDocsPrepared?.selection?.outcome === 'none') {
      // 0 documentos activos y la pregunta no coincidió con la expresión de
      // referencia implícita (A): se le dice al modelo el hecho de todos
      // modos, en vez de dejarlo sin ninguna señal y que invente (pendiente 23).
      finalMessage = `${finalMessage}\n\n[No hay documentos activos en este chat.]`;
      trace.chatDocs = { ...trace.chatDocs, noDocsNote: true };
      console.log('[CHAT DOCS] nota: sin documentos activos (la pregunta no coincidió con la referencia implícita)');
    }

    // Calcular presupuesto de contexto dinámico para el modelo seleccionado
    let dynamicMaxChars = null;
    if (memoryOptions.projectId && memoryOptions.projectId !== 'general') {
      const modelContextTokens = largeContextSize || fittedWindow || getEffectiveContextSize(selectedModel);
      const maxOutputTokens = getMaxTokens(selectedModel, rawTrimmed, mode, hardwareProfile, { wholeDocument });
      const messageTokens = countTokens(finalMessage);
      const SYSTEM_PROMPT_TOK = 1400; // global + mode + project + memory prompts
      const HISTORY_TOK = 500;  // historial de chat
      const SAFETY_MARGIN_TOK = 300;  // margen de seguridad
      const availableTokens = Math.max(
        modelContextTokens - maxOutputTokens - messageTokens - SYSTEM_PROMPT_TOK - HISTORY_TOK - SAFETY_MARGIN_TOK,
        0
      );
      dynamicMaxChars = Math.max(Math.floor(availableTokens * 3.5), 500);
      console.log(`[CONTEXT BUDGET] model=${selectedModel} contextTok=${modelContextTokens} maxOut=${maxOutputTokens} msgTok=${messageTokens} availTok=${availableTokens} → dynamicMaxChars=${dynamicMaxChars}`);
    }

    const streamOptions = {
      ...memoryOptions,
      primaryModel: selectedModel,
      engineId: selectedEngine,
      hardwareProfile: hardwareProfile,
      mode: effectiveMode,
      variant,
      focus,
      contextQuestion: contextQuestion === rawTrimmed ? null : contextQuestion,
      skipContextFiles: (mode === 'coder' && variant === 'patch') || mode === 'visual',
      skipHistory: !!chatDocsRendered?.used?.length && !!(chatDocsPrepared?.newDocsThisTurn || chatDocsPrepared?.compareTurn),
      maxTokens: webSearchContext ? 650
        : wholeDocument && (focus || chatDocsRendered?.used?.length || projectGrounding.sources) ? getMaxTokens(selectedModel, rawTrimmed, mode, hardwareProfile, { wholeDocument })
        : null,
      dynamicMaxChars,
      documentContext: chatDocsRendered?.block
        ? { text: chatDocsRendered.context, question: [messageWithoutDocs, chatDocsRendered.closing].filter(Boolean).join('\n\n') }
        : null,
      grounded: effectiveMode !== 'coder' && !!(webSearchContext || chatDocsRendered?.used?.length || projectGrounding.sources || attachmentNames.length),
      signal: abortController.signal,
      onQueued: () => {
        res.write('data: [QUEUED]\n\n');
      },
      onTurn: () => {
        res.write('data: [TURN]\n\n');
      },
      onSwitchingModel: () => {
        res.write(`data: [SWITCHING_MODEL] ${JSON.stringify({ model: selectedModel })}\n\n`);
      }
    };

    // Visual + búsqueda web: segundo pase con modelo de texto
    if (isVisionResponse && webSearchContext) {
      streamOptions.mode = 'general';
      // Antes: 'hermes-q4' fijo para laptop (bug — es el modelo pesado de
      // desktop). Se corrige usando el mismo alias 'general-standard' que ya
      // resuelve capability.matrix.js para el resto del router: qwen2.5-7b-q5
      // en desktop (mismo modelo de antes, sin cambio), qwen2.5-3b-q5 en laptop.
      const secondPass = resolveCapability('general-standard', hardwareProfile);
      streamOptions.primaryModel = secondPass.modelId;
      streamOptions.engineId = secondPass.engine;
      useFunction('general');
      streamOptions.skipContextFiles = false;
      streamOptions.maxTokens = 450;
      console.log(`[VISUAL+SEARCH] segundo pase — modelo: ${streamOptions.primaryModel}`);
    }
    // Validación de contexto para Patch Mode
    if (mode === 'coder' && variant === 'patch') {
      const hasAttachments = files.length > 0;
      const hasContextFiles = attachmentContext && attachmentContext.length > 0;
      const hasProjectContext = memoryOptions.projectId && memoryOptions.projectId !== 'general';
      if (!hasAttachments && !hasContextFiles && !hasProjectContext) {
        // Salida temprana: NO lanza excepción, así que el catch de abajo nunca
        // corre y este rechazo quedaba fuera del log (encontrado en las pruebas
        // de v3.0.0 — el rechazo más común de patch mode era invisible para el
        // diagnóstico). Se registra explícitamente acá, con la misma forma que
        // el resto de las salidas: trace completo + ok:false + errorMessage.
        logRequest({
          ...trace,
          mode,
          variant,
          model: selectedModel || null,
          ok: false,
          errorMessage: 'patch_no_context'
        });

        const patchNoContextMsg = '⚠️ Patch Mode requiere un archivo de contexto. Adjunta el archivo que quieres modificar o agrégalo como Context File del proyecto.';

        // Se persiste el aviso en el historial. El mensaje del usuario YA se
        // guardó más arriba (antes de la validación), así que sin esto el chat
        // quedaba con una pregunta huérfana sin ninguna respuesta al volver a
        // abrirlo. Se guarda del lado del backend, no del frontend, para que
        // sea una sola fuente de verdad.
        //
        // CONTRAPARTIDA ASUMIDA: al ser un mensaje normal de `assistant`, el
        // modelo lo va a recibir como contexto en los turnos siguientes de ese
        // chat, y también va a aparecer en los .md exportados. Se eligió esta
        // opción sobre un rol aparte filtrado del prompt por simplicidad — si
        // en la práctica genera respuestas raras (el modelo imitando el aviso),
        // la alternativa está descrita en DECISIONS.md.
        memory.addChatHistoryMessage('assistant', patchNoContextMsg, memoryOptions);

        return res.status(400).json({
          ok: false,
          error: 'patch_no_context',
          message: 'Patch Mode requiere un archivo de contexto. Adjunta el archivo que quieres modificar o agrégalo como Context File del proyecto.'
        });
      }

      // ── Segunda validación: ¿hay código REAL en el prompt? ────────────────
      // La de arriba sólo comprueba que el chat *tenga* alguna fuente de
      // contexto configurada (adjunto / context files / proyecto). Pasarla no
      // garantiza que el modelo vaya a ver una sola línea de código: si el
      // proyecto existe pero el snapshot no resuelve el archivo (no indexado,
      // o rutas absolutas colgadas porque la carpeta se movió de disco),
      // `patchGrounding` queda vacío y el flujo seguía igual — el modelo
      // recibía "generá un SEARCH/REPLACE" sin nada que leer y lo INVENTABA,
      // devolviendo un patch con función y firma imaginarias sobre el que la
      // UI ofrecía un botón "Aplicar". Ver DECISIONS.md.
      //
      // Se corta sólo si NO hay ninguna de las dos fuentes de código:
      //   - patchGrounding  → archivo leído del snapshot del proyecto
      //   - effectiveContext → archivo adjuntado al mensaje
      // Con adjunto el modelo tiene código real aunque el snapshot esté roto,
      // así que ese camino sigue funcionando intacto.
      if (!patchGrounding && !effectiveContext) {
        const REASON_MSG = {
          no_snapshot: 'Este proyecto no tiene archivos indexados todavía. Vinculá una carpeta o agregá Context Files al proyecto, o adjuntá el archivo directamente al mensaje.',
          // Se nombra el proyecto en el que está parado el usuario, que es el
          // dato que le falta para entender el rechazo — normalmente pidió un
          // archivo de OTRO proyecto. Se evaluó listar además los archivos
          // indexados y se descartó: en un proyecto real son decenas y el
          // mensaje se vuelve un volcado del índice (ver DECISIONS.md).
          file_not_found: `No encontré ese archivo en el proyecto "${memoryOptions.projectId}". Verificá que estés en el proyecto correcto, o adjuntá el archivo al mensaje.`,
          // "Reindexar" a secas NO alcanza y era un callejón sin salida: el
          // reindexado reusa el mismo snapshotRoot guardado, que también
          // apunta a la ruta vieja, y falla con "La ruta del proyecto no
          // existe". Hay que ACTUALIZAR la ruta primero, en el campo de
          // carpeta de "Archivos de contexto" (viene precargado con la
          // anterior), y recién ahí reindexar.
          unreadable: 'El snapshot de este proyecto apunta a rutas que ya no existen (la carpeta se movió o cambió de unidad). Abrí "Archivos de contexto" del proyecto, corregí la ruta de la carpeta y volvé a indexar. También podés adjuntar el archivo al mensaje.',
          error: 'No pude leer el archivo del snapshot del proyecto. Volvé a indexarlo, o adjuntá el archivo al mensaje.'
        };
        const detail = REASON_MSG[patchGroundingInfo?.reason]
          || 'No pude acceder al contenido del archivo que querés modificar. Adjuntá el archivo al mensaje, o verificá que estés en el proyecto correcto.';

        // Dos versiones del mismo texto a propósito: el que va en la respuesta
        // lo pinta addErrorMessage() en el frontend, que YA agrega su propio
        // ⚠️; el que se persiste en el historial se re-renderiza después como
        // un mensaje normal (addMessage), sin ícono, así que lo necesita
        // embebido. Sin esta distinción se ve "⚠️ ⚠️" en vivo, o ningún ícono
        // al recargar el chat.
        const msg = `No puedo generar el patch sin ver el archivo. ${detail}`;
        const msgForHistory = `⚠️ ${msg}`;

        logRequest({
          ...trace,
          mode,
          variant,
          model: selectedModel || null,
          ok: false,
          errorMessage: `patch_no_grounding:${patchGroundingInfo?.reason || 'unknown'}`,
          patchDeadPath: patchGroundingInfo?.deadPath || null
        });

        memory.addChatHistoryMessage('assistant', msgForHistory, memoryOptions);

        return res.status(400).json({
          ok: false,
          error: 'patch_no_grounding',
          message: msg
        });
      }
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    // Mandar modelo elegido al frontend antes de empezar el stream
    res.write(`data: [MODEL] ${JSON.stringify({ model: selectedModel })}\n\n`);

    const streamStart = Date.now();

    // Modo visual con descripción de LLaVA — responder directamente sin segundo modelo
    if (isVisionResponse && !webSearchContext) {
      const descMatch = attachmentContext.match(/Análisis visual:[^\]]+\]\n\n([\s\S]+?)\n\n--- FIN DE ARCHIVOS ---/);
      let visionDescription = descMatch ? descMatch[1].trim() : attachmentContext;
      visionDescription = visionDescription.replace(/^(Si es [^.]+\.\s*)+/gi, '').trim();
      visionDescription = visionDescription.replace(/^(Describe [^.]+\.\s*)+/gi, '').trim();

      // Simular streaming dividiendo en palabras
      const words = visionDescription.split(' ');
      for (const word of words) {
        res.write(`data: ${JSON.stringify(word + ' ')}\n\n`);
        await new Promise(resolve => setTimeout(resolve, 20));
      }

      const durationMs = Date.now() - streamStart;
      const visionDebugPayload = {
        mode,
        variant: variant || null,
        model: selectedModel,
        hardwareProfile: hardwareProfile,
        contextSize,
        truncated: false,
        finishReason: 'stop',
        tokensIn: visionTokens.input || null,
        tokensOut: visionTokens.output || Math.round(visionDescription.length / 4),
        durationMs,
        timingPrompt: null,
        timingGeneration: null
      };
      visionDescription = hiddenOrders.unmark(visionDescription);
      fullReply = visionDescription;
      if (isOn('orderLinks')) fullReply = hiddenOrders.unlink(fullReply);
      const visionOrders = orderNotices(orderGuard.found(), trace);
      if (visionOrders) {
        fullReply += visionOrders;
        res.write(`data: ${JSON.stringify(visionOrders)}\n\n`);
      }
      const visionReplaced = fullReply.trim() !== visionDescription.trim() ? fullReply : null;
      if (getUserLogConsent(req.user?.username).allowPersonalDataLog) {
        trace.response = visionDescription.slice(0, 500);
      }
      // logRequest() persiste el trace completo (mode/variant/model +
      // projectId/chatId/adjuntos/búsqueda web acumulados en `trace`) — el
      // payload de SSE de abajo (visionDebugPayload) se mantiene igual, sin
      // tocar, para no afectar lo que ya renderiza el Dev Panel.
      logRequest({ ...trace, ...visionDebugPayload, ok: true });
      if (isDevModeEnabled() && req.user?.role === 'admin') {
        res.write(`data: [DEBUG] ${JSON.stringify(visionDebugPayload)}\n\n`);
      }
      const tokensIn = visionDebugPayload.tokensIn;
      const usage = { tokensOut: visionDebugPayload.tokensOut, ms: Date.now() - receivedAt };
      const finishedAt = writeDone({ attachments: attachmentNames, model: selectedModel, visionUnavailable, truncatedAttachments, ...(visionReplaced && { replacedReply: visionReplaced }), ...(canSeeTokens(req.user) && { usage: { tokensIn, ...usage } }) }, stoppedAt || undefined);
      res.end();
      if (tokensIn && memory.chatExists(memoryOptions)) {
        memory.setMessageUsage(memoryOptions, 'user', sentAt, { tokensIn });
      }
      memory.addChatHistoryMessage('assistant', fullReply, memoryOptions, { usage, timestamp: finishedAt });
      return;
    }

    const streamMeta = {};
    let replyLength = 0;
    fullReply = '';

    // Salvaguarda ante InsufficientMemoryError (node-llama-cpp): mismo error que ya
    // se documentó dos veces por separado — deepseek-coder-6.7b-q6 en desktop y
    // llava-1.6 en laptop, siempre arreglado a mano bajando MODEL_CONTEXT_SIZES.
    // Acá se reintenta UNA vez con la mitad del contextSize del modelo, sin recargar
    // el modelo (createContext es liviano comparado con switchModel). Solo aplica si
    // todavía no se emitió ningún token — el fallo ocurre al crear el contexto, antes
    // de generar, así que reintentar es seguro (no hay salida parcial que descartar).
    if (chatDocsPrepared?.compareTurn && chatDocsRendered?.used?.length >= 2) {
      const windowTokens = largeContextSize || fittedWindow || getEffectiveContextSize(selectedModel);
      try {
        const twoStep = await chatDocs.summarizeForCompare({
          selection: chatDocsPrepared.selection,
          readText: (id) => chatDocsStore.getDocumentText(chatDocsDirInfo, id),
          countTokens,
          windowTokens,
          query: rawTrimmed,
          signal: abortController.signal,
          guard: orderGuard,
          onProgress: (progress) => { if (!res.writableEnded) res.write(`data: [PROGRESS] ${JSON.stringify(progress)}\n\n`); },
          generate: (messages, { maxTokens }) => generateSideText(messages, {
            primaryModel: selectedModel,
            engineId: selectedEngine,
            contextSize: windowTokens,
            maxTokens,
            signal: abortController.signal,
          }),
        });
        if (twoStep) {
          finalMessage = `${messageWithoutDocs}\n\n${twoStep.block}`;
          chatDocsRendered.used = twoStep.used;
          for (let i = truncatedAttachments.length - 1; i >= 0; i--) {
            if (twoStep.used.some((u) => u.name === truncatedAttachments[i].name)) truncatedAttachments.splice(i, 1);
          }
          for (const u of twoStep.used) {
            if (u.completeness === 'partial') truncatedAttachments.push({ name: u.name, sent: u.sentChars, total: u.originalChars });
          }
          trace.chatDocs = { ...trace.chatDocs, twoStep: twoStep.summaries.map((s) => ({ chars: s.text.length, ms: s.ms })) };
          console.log(`[CHAT DOCS] comparación en dos pasos: ${twoStep.summaries.map((s) => `${Math.round(s.ms / 1000)} s`).join(' + ')}`);
        }
      } catch (err) {
        trace.chatDocs = { ...trace.chatDocs, twoStepError: err.name || 'error' };
        console.warn(`[CHAT DOCS] no se pudo resumir por separado (${err.message}); se compara en un paso`);
      }
    }

    if (config.webSearch && !skipSearchForPatch && !webSearchContext && String(effectiveSearchQuery || '').length >= 8) {
      const searchNotice = 'La búsqueda web no trajo resultados, así que contesto sin fuentes: compruébalo antes de darlo por bueno.\n\n';
      fullReply += searchNotice;
      res.write(`data: ${JSON.stringify(searchNotice)}\n\n`);
    }

    let memoryRetried = false;
    let contextSizeOverride = largeContextSize || (streamOptions.primaryModel === selectedModel ? fittedWindow : null);
    while (true) {
      try {
        for await (const token of streamToLocalAI(finalMessage, { ...streamOptions, contextSizeOverride, rawQuestion: rawTrimmed }, streamMeta)) {
          if (token) {
            replyLength += token.length;
            fullReply += token;
            const safe = JSON.stringify(token);
            res.write(`data: ${safe}\n\n`);
          }
        }
        break;
      } catch (streamErr) {
        if (isVramError(streamErr) && !memoryRetried && replyLength === 0) {
          memoryRetried = true;
          trace.memoryRetried = true;
          const baseContextSize = contextSizeOverride || getEffectiveContextSize(streamOptions.primaryModel);
          contextSizeOverride = Math.max(1024, Math.floor(baseContextSize / 2));
          // El texto se armó para la ventana comprobada: en la mitad no cabría.
          if (fittedWindow && (streamMeta.promptTokens || 0) + (streamOptions.maxTokens || 0) > contextSizeOverride) throw streamErr;
          console.warn(`[MEMORY RETRY] InsufficientMemoryError con modelo=${streamOptions.primaryModel} (contextSize base=${baseContextSize}) — reintentando con contextSize=${contextSizeOverride}`);
          continue;
        }
        throw streamErr;
      }
    }

    // Patch Mode: si el bloque que generó el modelo no sirve tal cual, se
    // recalcula contra el archivo real (ver reconcile.service.js). Solo cuando
    // el modelo vio el archivo completo, o una ventana que es exactamente una
    // función entera (reconcileContent): en ese caso se reconcilia contra lo
    // que el modelo vio. Con otros cortes (función más larga que el tope, o
    // ninguna función identificada) se salta: el modelo tiende a "completar"
    // lo que no vio y eso se propondría como líneas nuevas.
    // Si la reconciliación falla por cualquier motivo, la respuesta cruda
    // sigue su camino como antes.
    let replacedReply = null;
    if (mode === 'coder' && variant === 'patch' && fullReply && fullReply.includes('\r')) {
      fullReply = fullReply.replace(/\r\n?/g, '\n');
      replacedReply = fullReply;
      trace.patchEolNormalized = true;
      console.log('[PATCH EOL] la respuesta traía saltos \\r, se normalizaron a \\n');
    }
    const reconcileSource = patchGroundingInfo?.truncated
      ? patchGroundingInfo.reconcileContent
      : patchGroundingInfo?.fullContent;
    if (mode === 'coder' && variant === 'patch' && fullReply && reconcileSource) {
      try {
        const reconciled = reconcilePatchReply({
          reply: fullReply,
          originalContent: reconcileSource,
          relPath: patchGroundingInfo.targetFile
        });
        trace.patchReconcile = reconciled.reason;
        if (reconciled.stats) trace.patchReconcileStats = reconciled.stats;
        console.log(`[PATCH RECONCILE] ${reconciled.reason}${reconciled.stats ? ' ' + JSON.stringify(reconciled.stats) : ''}`);
        if (reconciled.changed) {
          if (getUserLogConsent(req.user?.username).allowPersonalDataLog) {
            trace.patchRawResponse = fullReply.slice(0, 500);
          }
          replacedReply = reconciled.text;
          fullReply = reconciled.text;
        }
      } catch (reconcileErr) {
        trace.patchReconcile = 'error';
        console.warn('[PATCH RECONCILE] falló, se entrega la respuesta cruda:', reconcileErr.message);
      }
    }

    if (mode === 'coder' && variant === 'patch' && fullReply && patchGroundingInfo?.targetFile) {
      const withPath = ensureFilePath(fullReply, patchGroundingInfo.targetFile);
      if (withPath.changed) {
        console.log(`[PATCH PATH] la respuesta no traía "Archivo:", se agregó ${patchGroundingInfo.targetFile}`);
        trace.patchPathAdded = true;
        replacedReply = withPath.text;
        fullReply = withPath.text;
      }
    }

    if (isOn('orderMark') && hiddenOrders.unmark(fullReply) !== fullReply) {
      fullReply = hiddenOrders.unmark(fullReply);
      replacedReply = fullReply;
    }

    if (streamOptions.grounded && fullReply) {
      const extra = [QUOTE_INSTRUCTION, projectGrounding.hint, rawTrimmed]
        .filter(Boolean)
        .reduce((all, piece) => all.split(piece).join(' '), finalMessage);
      const { text, notice } = reviewReply({
        answer: fullReply,
        sources: hiddenOrders.unmark(`${extra}\n${streamMeta.contextText ?? projectGrounding.sources}`),
        question: rawTrimmed,
        absent: projectGrounding.absent,
        quoted: askQuote,
        catalog: projectGrounding.sources,
      });
      if (text !== fullReply) {
        fullReply = text;
        replacedReply = text;
      }
      if (notice) {
        fullReply += notice;
        if (replacedReply) replacedReply += notice;
        res.write(`data: ${JSON.stringify(notice)}\n\n`);
        trace.sourceNotice = true;
      }
    }

    if (isOn('orderLinks') && streamOptions.grounded && fullReply) {
      const safe = hiddenOrders.unlink(fullReply);
      if (safe !== fullReply) {
        fullReply = safe;
        replacedReply = safe;
        trace.orderLinks = true;
      }
    }

    const orderNotice = orderNotices([...orderGuard.found(), ...(streamMeta.contextOrders || [])], trace);
    if (orderNotice) {
      fullReply += orderNotice;
      if (replacedReply) replacedReply += orderNotice;
      res.write(`data: ${JSON.stringify(orderNotice)}\n\n`);
    }

    const fromMemory = !trace.sourceNotice && !webSearchContext && attachmentNames.length === 0 && effectiveMode !== 'coder' && !chatDocsRendered?.used?.length
      ? memoryNotice({ answer: fullReply, report: streamMeta.contextFiles, factQuestion: isFactQuestion(rawTrimmed) })
      : '';
    if (fromMemory) {
      fullReply += fromMemory;
      if (replacedReply) replacedReply += fromMemory;
      res.write(`data: ${JSON.stringify(fromMemory)}\n\n`);
      trace.memoryNotice = true;
    }

    let sources = [];
    const fromFolderOnly = !webSearchContext && attachmentNames.length === 0 && !chatDocsRendered?.used?.length
      && !chatDocsPrepared?.selection?.included?.length && ![mode, effectiveMode].some((m) => /^(coder|visual)/.test(m || ''));
    if (isOn('sources') && fromFolderOnly && fullReply) {
      sources = buildSources({
        answer: fullReply,
        question: rawTrimmed,
        files: streamMeta.contextSources,
        mode: streamMeta.contextFiles?.mode,
        projectDataPath: getProjectDataPath(memoryOptions.projectId, memoryOptions.userId),
      });
      if (sources.length) {
        const clean = withoutQuote(fullReply);
        if (clean !== fullReply) {
          fullReply = clean;
          replacedReply = clean;
        }
        trace.sources = sources.length;
      }
    }

    if (getUserLogConsent(req.user?.username).allowPersonalDataLog) {
      trace.response = fullReply.slice(0, 500);
    }

    const debugPayload = {
      mode: streamOptions.mode || mode,
      variant: variant || null,
      model: streamOptions.primaryModel || selectedModel,
      hardwareProfile: hardwareProfile,
      searchQuery: (config.webSearch && webSearchContext && getUserLogConsent(req.user?.username).allowPersonalDataLog)
        ? effectiveSearchQuery.slice(0, 200)
        : null,
      contextSize,
      truncated: streamMeta.finishReason === 'length',
      finishReason: streamMeta.finishReason || null,
      tokensIn: streamMeta.promptTokens && visionTokens.input !== null ? streamMeta.promptTokens + visionTokens.input : null,
      tokensOut: (streamMeta.completionTokens || Math.round(replyLength / 4)) + (visionTokens.output || 0),
      durationMs: Date.now() - streamStart,
      timingPrompt: streamMeta.timingPrompt || null,
      timingGeneration: streamMeta.timingGeneration || null,
      // Ventana dinámica de historial (Fase B, ver localai.service.js) — cuánto
      // presupuesto de tokens había para historial y cuánto se terminó usando.
      historyMaxTokens: streamMeta.historyMaxTokens ?? null,
      historyTokensUsed: streamMeta.historyTokensUsed ?? null,
      historyMessagesIncluded: streamMeta.historyMessagesIncluded ?? null,
      documentFirst: streamMeta.documentFirst ?? null,
      historyMessagesTotal: streamMeta.historyMessagesTotal ?? null,
      systemPromptTokens: streamMeta.systemPromptTokens ?? null,
      // Cuánto ocupó el mensaje actual y si por eso hubo que mandar menos
      // historial (ver streamToLocalAI en localai.service.js).
      currentMessageTokens: streamMeta.currentMessageTokens ?? null,
      historyTrimmedForMessage: streamMeta.historyTrimmedForMessage ?? null,
      appliedParams: streamMeta.appliedParams ?? null,
      queueWaitMs: streamMeta.queueWaitMs ?? null
    };
    // Mismo criterio que en el retorno temprano de visión — el trace
    // completo va a disco, el payload de SSE (debugPayload) no cambia.
    if (streamMeta.contextFiles) {
      const { used = [], omitted = [], legacy = [], ...summary } = streamMeta.contextFiles;
      trace.contextFiles = {
        ...summary,
        used: used.map((u) => ({ always: u.always, completeness: u.completeness, sentChars: u.sentChars, originalChars: u.originalChars, parts: u.ranges.length })),
        omitted: omitted.length,
        legacy: legacy.length,
      };
    }
    logRequest({ ...trace, ...debugPayload, ok: true });
    if (isDevModeEnabled() && req.user?.role === 'admin') {
      res.write(`data: [DEBUG] ${JSON.stringify(debugPayload)}\n\n`);
    }
    const tokensIn = debugPayload.tokensIn;
    const usage = { tokensOut: debugPayload.tokensOut, ms: Math.max(0, Date.now() - receivedAt - (streamMeta.queueWaitMs || 0)) };
    // outputTruncated: la respuesta se cortó por tope de tokens de salida, no
    // porque el modelo terminara. El dato ya estaba en debugPayload, que solo
    // se emite con el modo desarrollador activo; acá viaja siempre.
    const finishedAt = writeDone({ attachments: attachmentNames, model: selectedModel, visionUnavailable, replacedReply, truncatedAttachments, routerFunction: describeRoute(trace.routerFunction), outputTruncated: streamMeta.finishReason === 'length', documents: withContextFiles(chatDocsPrepared ? chatDocs.buildDonePayload({ prepared: chatDocsPrepared, rendered: chatDocsRendered }) : null, streamMeta.contextFiles), residencyNotice: attachmentsMeta.map((a) => a?.residencyNotice).find(Boolean) || null, ...(sources.length ? { sources } : {}), ...(canSeeTokens(req.user) && { usage: { tokensIn, ...usage } }) }, stoppedAt || undefined);
    res.end();

    if (tokensIn && memory.chatExists(memoryOptions)) {
      memory.setMessageUsage(memoryOptions, 'user', sentAt, { tokensIn });
    }

    // Si el usuario borró el chat mientras se generaba, guardar la respuesta
    // recrearía el archivo (readJson crea lo que falta). Se guarda solo si el
    // chat sigue existiendo; los documentos "usados en este turno" se registran
    // únicamente cuando la respuesta quedó guardada.
    if (fullReply && memory.chatExists(memoryOptions)) {
      memory.addChatHistoryMessage('assistant', fullReply, memoryOptions, { ...focusTag(), ...(sources.length && { sources }), usage, timestamp: finishedAt });
      if (chatDocsRendered?.used?.length) {
        chatDocs.finalizeTurn({
          dirInfo: chatDocsDirInfo,
          usedIds: chatDocsRendered.used.map((u) => u.id),
          usedFragments: chatDocs.fragmentsByDoc(chatDocsRendered.used),
        });
      }
    } else if (fullReply) {
      console.warn('[CHAT] el chat se borró durante la generación — no se guarda la respuesta');
    }

  } catch (error) {
    // Contexto extra (modo/modelo/proyecto) para que el log de errores sea
    // diagnosticable después de los hechos, no solo el mensaje crudo del
    // error — ver DECISIONS.md → "Logger de errores centralizado".
    console.error('Error en chat.controller:', {
      mode: mode || null,
      variant: variant || null,
      model: selectedModel || null,
      projectId: memoryOptions?.projectId || null,
      error
    });

    // A diferencia de logRequest() en el camino feliz (que solo se llamaba
    // al terminar bien), acá se persiste el trace también cuando el request
    // murió a mitad de camino — antes esos casos no dejaban NINGÚN registro
    // en requests-*.jsonl, solo el mensaje de error suelto en consola/
    // errors-*.jsonl, sin el contexto de qué se estaba intentando hacer.
    // `trace` solo tiene las propiedades que ya se alcanzaron a asignar
    // antes del fallo — el resto queda undefined, lo cual es información
    // en sí (indica hasta dónde llegó el request). `fullReply` también está
    // hoisteado arriba por el mismo motivo — si el stream ya había generado
    // texto antes de romperse, esa respuesta parcial es justo lo que hace
    // falta para diagnosticar un fallo a mitad de generación.
    if (getUserLogConsent(req.user?.username).allowPersonalDataLog && fullReply) {
      trace.response = fullReply.slice(0, 500);
      trace.responsePartial = true;
    }
    logRequest({
      ...trace,
      mode: mode || null,
      variant: variant || null,
      model: selectedModel || null,
      ok: false,
      errorMessage: error?.message || String(error),
      ...(isVramError(error) && { errorCode: 'vram' })
    });

    const isContextShiftError = error.message?.includes('Failed to compress chat history') ||
      error.message?.includes('context shift') ||
      error.message?.includes('too long prompt');

    // El instalador solo baja el modelo de chat por defecto + Whisper — el
    // resto (código, explicación profunda, visión) queda para que el usuario
    // los baje a mano desde Configuración → Modelos cuando los necesite (así
    // el primer arranque no lo hace esperar una descarga enorme). Pero nada
    // en el router verifica que el .gguf resuelto exista antes de intentar
    // cargarlo — si el usuario pide código/explicación/imagen antes de bajar
    // ese modelo, `switchModel()` tira ENOENT y sin este mensaje específico
    // caía en el genérico "Error interno del servidor", sin ninguna pista de
    // qué hacer. Encontrado en pruebas de v3.0.0 (ver DECISIONS.md).
    const isMissingModelError = error.code === 'ENOENT' && /\.gguf$/i.test(error.path || '');

    const userFacingError = error.code === 'CHAT_DAMAGED' ? error.message : isContextShiftError
      ? 'El contexto del proyecto es demasiado grande para este mensaje. Desactiva algunos archivos del Context Snapshot o reduce el número de archivos indexados.'
      : error.code === 'MODEL_FILE_MISSING'
        ? `No se encontró el archivo de modelo "${error.fileName}". Elige otro perfil o pide que lo vuelvan a ubicar en Configuración → Modelos.`
        : isMissingModelError
        ? `El modelo "${selectedModel || ''}" todavía no está descargado. Andá a Configuración → Modelos para descargarlo.`
        : isVramError(error) ? VRAM_ERROR_MESSAGE : 'Error interno del servidor';

    if (isContextShiftError) {
      console.warn('[CONTEXT SHIFT] Error capturado — contexto excede ventana del modelo:', error.message);
    }

    if (res.headersSent) {
      res.write(`data: [ERROR] ${userFacingError}\n\n`);
      res.end();
    } else {
      res.status(error.code === 'CHAT_DAMAGED' ? 409 : 500).json({ ok: false, error: userFacingError, ...(error.code === 'CHAT_DAMAGED' && { code: error.code }) });
    }

  } finally {
    activeGenerations.delete(memoryOptions);
    cleanupFiles(files);
  }
}

function withoutUsage(history) {
  return history.map((message) => {
    if (!message || typeof message !== 'object') return message;
    const { usage, ...rest } = message;
    return rest;
  });
}

function withoutProjectUsage(files) {
  for (const [rel, entry] of Object.entries(files)) {
    if (!/^chats[\\/][^\\/]+\.json$/i.test(rel) || entry.enc !== 'utf8') continue;
    try {
      const chatMemory = JSON.parse(entry.data);
      if (!Array.isArray(chatMemory?.chatHistory)) continue;
      chatMemory.chatHistory = withoutUsage(chatMemory.chatHistory);
      files[rel] = { enc: 'utf8', data: JSON.stringify(chatMemory, null, 2) };
    } catch (err) {
      console.warn('[exportProject] chat ilegible, se copia tal cual:', err.message);
    }
  }
  return files;
}

function getChatHistory(req, res) {
  try {
    const history = memory.getChatHistory(buildMemoryOptions(req));
    return res.json({ ok: true, history: canSeeTokens(req.user) ? history : withoutUsage(history) });
  } catch (error) {
    console.error('Error al obtener historial:', error);
    if (error.code === 'CHAT_DAMAGED') return res.status(409).json({ ok: false, error: error.message, code: error.code });
    return res.status(500).json({ ok: false, error: 'Error interno al obtener historial' });
  }
}

// Exporta el chat completo a un .md legible, dentro de una carpeta propia
// del chat (OUTPUTS_DIR/chat-exports/<chatId>/) — misma carpeta que abre el
// botón "Abrir carpeta" del menú de cada chat, así el usuario ve el archivo
// apenas lo genera. Markdown en vez de .txt/PDF/ZIP a propósito: se puede
// abrir/leer directo desde el explorador de archivos sin extraer nada
// (descarta ZIP) y preserva estructura básica (encabezados, separadores)
// mejor que texto plano — ver DECISIONS.md → "Exportar chat — elección de
// formato". chatId ya es un nombre de archivo válido (es el nombre real del
// .json en disco, inmutable — ver contrato de chatId en ARCHITECTURE.md),
// así que reusarlo como nombre de carpeta es seguro sin sanitizar de nuevo.
// Arma el .md de un chat. Separado de exportChat() porque exportProject()
// reusa exactamente el mismo formato para la copia legible de cada chat del
// proyecto — así un .md sacado de un export de proyecto también se puede
// importar solo con "Importar chat".
// Formato de fecha de los .md exportados. Reloj de 24hs EXPLÍCITO: antes esto
// usaba `toLocaleString('es-AR')` a secas, que en Node devuelve reloj de 12
// horas SIN el marcador a.m./p.m. — "31/7/2026, 03:41:09" para algo ocurrido
// a las 15:41. En un archivo pensado para archivar, toda hora de la tarde
// quedaba mal por 12 horas. Se pasa `undefined` como locale (el del sistema,
// en vez de hardcodear un país que no es el del usuario) y se fija el formato
// campo por campo, así el resultado no depende de las defaults del locale.
const MD_DATE_FORMAT = {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hour12: false
};

function formatMarkdownDate(value) {
  return new Date(value).toLocaleString(undefined, MD_DATE_FORMAT);
}

function buildChatMarkdown(chatMemory, chatId, withUsage) {
  const title = chatMemory.title || chatId;
  const stored = Array.isArray(chatMemory.chatHistory) ? chatMemory.chatHistory : [];
  const history = withUsage ? stored : withoutUsage(stored);

  const ROLE_LABEL = { user: 'Usuario', assistant: 'Tempest' };
  const lines = [
    `# ${title}`,
    '',
    `Exportado: ${formatMarkdownDate(Date.now())}`,
    `Chat ID: ${chatId}`,
    '',
    '---'
  ];
  for (const msg of history) {
    const who = ROLE_LABEL[msg.role] || msg.role;
    const when = msg.timestamp ? formatMarkdownDate(msg.timestamp) : '';
    lines.push('', `**${who}**${when ? ` — ${when}` : ''}`, '', msg.content || '', '', '---');
  }

  // Bloque de datos al final, dentro de un comentario HTML: invisible al
  // renderizar el .md pero presente en el texto plano. Es lo que lee
  // importChat() para restaurar el chat EXACTO (roles y timestamps
  // originales) en vez de tener que adivinar parseando el texto. Se eligió
  // comentario HTML y no un bloque ``` visible para no ensuciar la lectura
  // del archivo, que es todo el punto de exportar en Markdown.
  const payload = {
    v: 1,
    chatId,
    title,
    exportedAt: new Date().toISOString(),
    chatHistory: history
  };

  return lines.join('\n')
    + '\n\n<!-- TEMPEST-CHAT-V1\n'
    + JSON.stringify(payload)
    + '\nTEMPEST-CHAT-END -->\n';
}

function exportChat(req, res) {
  try {
    const memoryOptions = buildMemoryOptions(req);
    const chatMemory = memory.loadChatMemory(memoryOptions);
    const title = chatMemory.title || memoryOptions.chatId;
    const markdown = buildChatMarkdown(chatMemory, memoryOptions.chatId, canSeeTokens(req.user));

    const exportDir = path.join(OUTPUTS_DIR, 'exports', memoryOptions.userId, 'chats', memoryOptions.chatId);
    fs.mkdirSync(exportDir, { recursive: true });

    // Nombre de archivo separado del chatId (que puede ser un id opaco) —
    // usa el título saneado + timestamp, así cada exportación queda como un
    // snapshot con nombre legible en vez de pisar siempre el mismo archivo.
    const safeSlug = title
      .replace(/[\\/:*?"<>|]/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 60) || 'chat';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `${safeSlug}_${stamp}.md`;

    fs.writeFileSync(path.join(exportDir, fileName), markdown, 'utf8');
    fileOwner.claim(path.join(exportDir, fileName), memoryOptions.userId);

    return res.json({ ok: true, fileName, chatId: memoryOptions.chatId });
  } catch (error) {
    console.error('Error exportando chat:', error);
    if (error.code === 'CHAT_DAMAGED') return res.status(409).json({ ok: false, error: error.message, code: error.code });
    return res.status(500).json({ ok: false, error: 'Error interno al exportar el chat' });
  }
}

// ─── Importar chat ──────────────────────────────────────────────────────────
// Reconstruye un chat a partir de un .md generado por exportChat(). Dos
// caminos, en orden de preferencia:
//   1. Bloque <!-- TEMPEST-CHAT-V1 ... --> → restauración exacta (roles y
//      timestamps originales). Es lo que va a tener cualquier export hecho
//      con esta versión o posteriores.
//   2. Parseo del Markdown a ojo (encabezados **Usuario** / **Tempest**) →
//      fallback para .md exportados antes de que existiera el bloque de
//      datos, o editados a mano. Recupera el texto pero pierde los
//      timestamps originales (se marcan con la fecha de importación).
function parseExportedMarkdown(markdown) {
  const dataMatch = markdown.match(/<!--\s*TEMPEST-CHAT-V1\s*\n([\s\S]*?)\nTEMPEST-CHAT-END\s*-->/);
  if (dataMatch) {
    try {
      const payload = JSON.parse(dataMatch[1]);
      if (Array.isArray(payload.chatHistory)) {
        return {
          title: payload.title || null,
          originalChatId: payload.chatId || null,
          chatHistory: payload.chatHistory,
          exact: true
        };
      }
    } catch (_) {
      // JSON corrupto (archivo editado/truncado) — se sigue al fallback en
      // vez de fallar: el texto legible del .md sigue estando intacto.
    }
  }

  // ── Fallback: parseo del texto ──
  const ROLE_BY_LABEL = { Usuario: 'user', Tempest: 'assistant' };
  const lines = markdown.split(/\r?\n/);

  let title = null;
  const chatHistory = [];
  let current = null;

  const flush = () => {
    if (!current) return;
    // Se sacan los `---` separadores y las líneas en blanco de los bordes,
    // que son formato del export y no parte del mensaje.
    const content = current.buffer.join('\n').replace(/\n*---\s*$/, '').trim();
    if (content) chatHistory.push({ role: current.role, content, timestamp: new Date().toISOString() });
    current = null;
  };

  for (const line of lines) {
    if (!title) {
      const t = line.match(/^#\s+(.+)$/);
      if (t) { title = t[1].trim(); continue; }
    }
    const header = line.match(/^\*\*(.+?)\*\*(?:\s+—\s+.*)?$/);
    if (header) {
      flush();
      const label = header[1].trim();
      current = { role: ROLE_BY_LABEL[label] || label.toLowerCase(), buffer: [] };
      continue;
    }
    if (current) current.buffer.push(line);
  }
  flush();

  return { title, originalChatId: null, chatHistory, exact: false };
}

function importChat(req, res) {
  try {
    const { markdown } = req.body || {};
    if (typeof markdown !== 'string' || !markdown.trim()) {
      return res.status(400).json({ ok: false, error: 'Archivo vacío o ilegible' });
    }

    const parsed = parseExportedMarkdown(markdown);
    if (!parsed.chatHistory.length) {
      return res.status(400).json({
        ok: false,
        error: 'No se encontraron mensajes en el archivo. ¿Es un chat exportado por Tempest?'
      });
    }

    const baseOptions = buildMemoryOptions(req);

    // Nunca se pisa un chat existente: si el chatId original ya está en uso
    // (o el usuario importa el mismo archivo dos veces) se crea uno nuevo con
    // sufijo. Importar es siempre aditivo — el peor caso es un chat duplicado,
    // nunca perder uno.
    const candidate = String(parsed.originalChatId
      || (parsed.title || 'chat').replace(/[\\/:*?"<>|\s]/g, '_').slice(0, 40)
      || 'chat').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
    const base = isSafeSegment(candidate) ? candidate : 'chat';
    let chatId = base;
    let n = 2;
    while (memory.chatExists({ ...baseOptions, chatId })) chatId = `${base}-${n++}`;

    const options = { ...baseOptions, chatId };
    memory.createChat(chatId, options);

    const chatMemory = memory.loadChatMemory(options);
    chatMemory.chatId = chatId;
    // El título visible se conserva del export (es el campo mutable del
    // contrato de chatId), aunque el chatId de disco haya cambiado por
    // colisión. Si hubo colisión se marca para que el usuario los distinga.
    chatMemory.title = (parsed.title || chatId) + (chatId === base ? '' : ' (importado)');
    chatMemory.chatHistory = parsed.chatHistory;
    memory.saveChatMemory(chatMemory, options);

    return res.json({ ok: true, chatId, title: chatMemory.title, messages: parsed.chatHistory.length, exact: parsed.exact });
  } catch (error) {
    console.error('Error importando chat:', error);
    return res.status(500).json({ ok: false, error: 'Error interno al importar el chat' });
  }
}

function listChats(req, res) {
  const chats = memory.listChats(buildMemoryOptions(req))
    .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  res.json({ ok: true, chats });
}

function createChat(req, res) {
  const { chatId } = req.body;
  try {
    memory.createChat(chatId, buildMemoryOptions(req));
  } catch (error) {
    if (error.code !== 'NAME_TAKEN') throw error;
    return res.status(409).json({ ok: false, error: error.message });
  }
  res.json({ ok: true });
}

function deleteChat(req, res) {
  const { chatId } = req.body;
  memory.deleteChat(chatId, buildMemoryOptions(req));
  res.json({ ok: true });
}

// ─── Exportar / importar proyecto ───────────────────────────────────────────
// Un proyecto no es un archivo, es un árbol: chats/*.json, projectMemory.json,
// projectSettings.json, projectContext.json y toda la carpeta context/
// (index.json, embeddings.json, files/, linked-folder-files/). Por eso el
// respaldo de un proyecto NO puede ser un solo .md legible como el de un chat.
//
// Formato elegido — un `.tempestproj` (JSON) con el árbol completo, más una
// copia legible de cada chat en .md al lado:
//   project-exports/<projectId>/
//     ├── <projectId>_<timestamp>.tempestproj   ← respaldo completo, importable
//     └── chats/<título>.md                     ← legible, importable individual
// La duplicación es a propósito: el .tempestproj restaura el proyecto tal cual
// (incluyendo embeddings ya calculados, que si no habría que regenerar con
// Ollama), y los .md cubren el caso de "sólo quiero leer/recuperar una
// conversación" sin abrir nada raro. Se descartó ZIP por lo mismo que en el
// export de chats (hay que extraerlo para ver algo) y porque agregaría una
// dependencia nueva sólo para comprimir: todo el contenido de un proyecto ya
// es texto.
const PROJECT_EXPORT_VERSION = 1;

// Lee un árbol de directorios a un objeto plano { 'ruta/relativa': {enc, data} }.
// Detecta binarios por byte nulo y los guarda en base64 — hoy todo lo que
// escribe la app en un proyecto es texto (.json/.txt), pero un adjunto o una
// carpeta vinculada podrían no serlo y el respaldo no debe corromperlos.
function readDirTree(dir, baseDir = dir, out = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      readDirTree(full, baseDir, out);
      continue;
    }
    if (!entry.isFile()) continue;
    const rel = path.relative(baseDir, full).split(path.sep).join('/');
    const buf = fs.readFileSync(full);
    out[rel] = buf.includes(0)
      ? { enc: 'base64', data: buf.toString('base64') }
      : { enc: 'utf8', data: buf.toString('utf8') };
  }
  return out;
}

function exportProject(req, res) {
  try {
    const { projectId } = req.body || {};
    if (!projectId) return res.status(400).json({ ok: false, error: 'projectId requerido' });

    const options = { ...buildMemoryOptions(req), projectId };
    const { projectDir } = memory.getPaths(options);
    if (!fs.existsSync(projectDir)) {
      return res.status(404).json({ ok: false, error: 'El proyecto no existe' });
    }

    const tree = readDirTree(projectDir);
    const files = canSeeTokens(req.user) ? tree : withoutProjectUsage(tree);
    const payload = {
      v: PROJECT_EXPORT_VERSION,
      projectId,
      exportedAt: new Date().toISOString(),
      files
    };

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const exportDir = path.join(OUTPUTS_DIR, 'exports', options.userId, 'projects', projectId);
    const chatsOutDir = path.join(exportDir, 'chats');
    fs.mkdirSync(chatsOutDir, { recursive: true });

    const projFileName = `${projectId}_${stamp}.tempestproj`;
    fs.writeFileSync(path.join(exportDir, projFileName), JSON.stringify(payload), 'utf8');
    fileOwner.claim(path.join(exportDir, projFileName), options.userId);

    // Copia legible de cada chat, con el mismo formato (y el mismo bloque de
    // datos) que el export individual — así cada .md suelto también se puede
    // importar solo, sin el .tempestproj.
    let mdCount = 0;
    const usedNames = new Set();
    for (const { chatId, damaged } of memory.listChats(options)) {
      if (damaged) continue;
      const chatMemory = memory.loadChatMemory({ ...options, chatId });
      const md = buildChatMarkdown(chatMemory, chatId, canSeeTokens(req.user));
      const slug = (chatMemory.title || chatId)
        .replace(/[\\/:*?"<>|]/g, '')
        .replace(/\s+/g, '_')
        .slice(0, 60) || chatId;
      const mdName = usedNames.has(slug.toLowerCase()) ? `${slug}_${chatId}.md` : `${slug}.md`;
      usedNames.add(slug.toLowerCase());
      fs.writeFileSync(path.join(chatsOutDir, mdName), md, 'utf8');
      fileOwner.claim(path.join(chatsOutDir, mdName), options.userId);
      mdCount++;
    }

    return res.json({ ok: true, projectId, fileName: projFileName, chats: mdCount });
  } catch (error) {
    console.error('Error exportando proyecto:', error);
    return res.status(500).json({ ok: false, error: 'Error interno al exportar el proyecto' });
  }
}

function importProject(req, res) {
  try {
    const { data } = req.body || {};
    if (typeof data !== 'string' || !data.trim()) {
      return res.status(400).json({ ok: false, error: 'Archivo vacío o ilegible' });
    }

    let payload;
    try {
      payload = JSON.parse(data);
    } catch (_) {
      return res.status(400).json({ ok: false, error: 'El archivo no es un respaldo válido (.tempestproj)' });
    }
    if (!payload || !payload.files || typeof payload.files !== 'object') {
      return res.status(400).json({ ok: false, error: 'El archivo no tiene la estructura de un proyecto exportado' });
    }
    if (payload.v > PROJECT_EXPORT_VERSION) {
      return res.status(400).json({
        ok: false,
        error: 'El respaldo es de una versión más nueva de Tempest. Actualizá la app para importarlo.'
      });
    }

    const baseOptions = buildMemoryOptions(req);

    // Mismo criterio que importar un chat: nunca se pisa un proyecto que ya
    // existe — se crea uno nuevo con sufijo. Importar es siempre aditivo.
    const candidate = String(payload.projectId || 'proyecto').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
    const base = isSafeSegment(candidate) ? candidate : 'proyecto';
    let projectId = base;
    let n = 2;
    while (isReservedProject(projectId) || fs.existsSync(memory.getPaths({ ...baseOptions, projectId }).projectDir)) {
      projectId = `${base}-${n++}`;
    }

    const { projectDir } = memory.getPaths({ ...baseOptions, projectId });
    fs.mkdirSync(projectDir, { recursive: true });

    let written = 0;
    for (const [rel, entry] of Object.entries(payload.files)) {
      // Path traversal: un .tempestproj editado a mano podría traer rutas como
      // "../../users.json" y sobrescribir datos fuera del proyecto. Se resuelve
      // la ruta final y se verifica que siga adentro de projectDir.
      const dest = path.resolve(projectDir, rel);
      if (dest !== projectDir && !dest.startsWith(projectDir + path.sep)) {
        console.warn('[importProject] ruta fuera del proyecto, ignorada:', rel);
        continue;
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, Buffer.from(entry.data || '', entry.enc === 'base64' ? 'base64' : 'utf8'));
      written++;
    }

    if (!written) {
      fs.rmSync(projectDir, { recursive: true, force: true });
      return res.status(400).json({ ok: false, error: 'El respaldo no contenía archivos válidos' });
    }

    initProject(projectId, baseOptions.userId);

    return res.json({
      ok: true,
      projectId,
      files: written,
      chats: memory.listChats({ ...baseOptions, projectId }).length,
      renamed: projectId !== base
    });
  } catch (error) {
    console.error('Error importando proyecto:', error);
    return res.status(500).json({ ok: false, error: 'Error interno al importar el proyecto' });
  }
}

function listProjects(req, res) {
  const projects = memory.listProjects(buildMemoryOptions(req));
  res.json({ ok: true, projects });
}

function createProject(req, res) {
  const { projectId } = req.body;
  try {
    memory.createProject(projectId, buildMemoryOptions(req));
  } catch (error) {
    if (error.code !== 'NAME_TAKEN') throw error;
    return res.status(409).json({ ok: false, error: error.message });
  }
  initProject(projectId, buildMemoryOptions(req).userId);
  res.json({ ok: true });
}

function deleteProject(req, res) {
  const { projectId } = req.body;
  try {
    memory.deleteProject(projectId, buildMemoryOptions(req));
  } catch (error) {
    if (error.code !== 'NAME_TAKEN') throw error;
    return res.status(409).json({ ok: false, error: error.message });
  }
  res.json({ ok: true });
}

function renameChat(req, res) {
  try {
    const { chatId, newTitle } = req.body;
    if (!chatId || !newTitle) {
      return res.status(400).json({ ok: false, error: 'Faltan chatId o newTitle' });
    }
    memory.renameChat(chatId, newTitle, buildMemoryOptions(req));
    return res.json({ ok: true });
  } catch (error) {
    console.error('Error al renombrar chat:', error);
    if (error.code === 'CHAT_DAMAGED') return res.status(409).json({ ok: false, error: error.message, code: error.code });
    return res.status(500).json({ ok: false, error: error.message || 'Error al renombrar chat' });
  }
}

function renameProject(req, res) {
  try {
    const { oldProjectId, newProjectId } = req.body;
    if (!oldProjectId || !newProjectId) {
      return res.status(400).json({ ok: false, error: 'Faltan oldProjectId o newProjectId' });
    }
    const options = buildMemoryOptions(req);
    const busy = [...activeGenerations].some((active) => active.userId === options.userId
      && active.projectId.toLowerCase() === String(oldProjectId).toLowerCase());
    if (busy) return res.status(409).json({ ok: false, error: 'Hay una respuesta en curso en este proyecto. Renómbralo cuando termine.' });
    memory.renameProject(oldProjectId, newProjectId, options);
    return res.json({ ok: true });
  } catch (error) {
    if (error.code === 'NAME_TAKEN') return res.status(409).json({ ok: false, error: error.message });
    console.error('Error al renombrar proyecto:', error);
    return res.status(500).json({ ok: false, error: error.message || 'Error al renombrar proyecto' });
  }
}

async function generateTitle(req, res) {
  try {
    const { text, type, model } = req.body;
    if (!text || !text.trim()) {
      return res.status(400).json({ ok: false, error: 'Texto vacío' });
    }
    const title = await generateTitleFromText(text, type || 'chat', model || null);
    return res.json({ ok: true, title });
  } catch (error) {
    console.error('Error generando título:', error);
    return res.status(500).json({ ok: false, error: 'Error generando título' });
  }
}

function getHardwareProfile(req, res) {
  res.json({ hardwareProfile: readHardwareProfile() });
}

// Guarda el perfil elegido en Configuración → Preferencias (o por el
// instalador en el primer setup) — ver settings.service.js. No requiere
// reiniciar la app para que el próximo mensaje use el perfil nuevo (chat()
// lee el perfil por request), pero el modelo YA cargado en VRAM no cambia
// solo: el usuario tiene que mandar un mensaje o cambiar de modelo para que
// switchModel() lo reemplace.
function setHardwareProfileEndpoint(req, res) {
  try {
    const { hardwareProfile } = req.body || {};
    const saved = persistHardwareProfile(hardwareProfile);
    res.json({ ok: true, hardwareProfile: saved });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
}

// NOTA: los endpoints de log-question-text/log-response-text que vivían acá
// (switch global en Configuración → Preferencias) se eliminaron — el
// consentimiento de log ahora es por usuario, ver `setUserLogConsent`/
// `getUserLogConsent` en auth.service.js y `PATCH
// /auth/users/:username/log-consent` en auth.routes.js, gestionado desde
// Servicios → Búsqueda web (junto al selector de usuario). Ver DECISIONS.md
// → "Trace de ejecución por request — consentimiento de log por usuario".

/**
 * Persiste un mensaje suelto en el historial del chat activo.
 * Usado por flujos que no pasan por streamToLocalAI (transcripción, documentos generados).
 */
function saveMessage(req, res) {
  try {
    const { role, content } = req.body;
    if (!role || !content) {
      return res.status(400).json({ ok: false, error: 'Faltan role o content' });
    }
    memory.addChatHistoryMessage(role, content, buildMemoryOptions(req));
    return res.json({ ok: true });
  } catch (error) {
    console.error('Error al guardar mensaje:', error);
    if (error.code === 'CHAT_DAMAGED') return res.status(409).json({ ok: false, error: error.message, code: error.code });
    return res.status(500).json({ ok: false, error: 'Error interno al guardar mensaje' });
  }
}

// ── Documentos del chat (v3.1.0) ─────────────────────────────────────────────
// Lista los documentos guardados de un chat para la barra de la interfaz.
// chatId/projectId vienen en query (mismo criterio que getChatHistory).
function listChatDocuments(req, res) {
  try {
    const options = buildMemoryOptions(req);
    if (options.chatId === memory.DEFAULT_CHAT_ID) return res.json({ ok: true, documents: [], maxActive: chatDocsStore.MAX_ACTIVE_DOCS });
    const dirInfo = memory.getChatDocsDirInfo(options);
    const documents = chatDocsStore.listDocuments(dirInfo).map((d) => ({
      id: d.id, name: d.name, type: d.type, status: d.status, error: d.error || null,
      chars: d.chars, originalChars: d.originalChars, storageTruncated: !!d.storageTruncated,
      missing: d.status === 'active' && chatDocsStore.isMissing(dirInfo, d.id),
    }));
    return res.json({ ok: true, documents, maxActive: chatDocsStore.MAX_ACTIVE_DOCS });
  } catch (error) {
    console.error('Error al listar documentos del chat:', error);
    return res.status(500).json({ ok: false, error: 'Error interno al listar documentos' });
  }
}

// Quitar / reactivar un documento. Quitar no borra el archivo: se puede
// reactivar. Reactivar respeta el máximo de documentos activos.
function setChatDocumentStatus(req, res) {
  try {
    const options = buildMemoryOptions(req);
    const { docId, status } = req.body || {};
    if (status !== 'removed' && status !== 'active') {
      return res.status(400).json({ ok: false, error: 'Estado inválido' });
    }
    if (options.chatId === memory.DEFAULT_CHAT_ID) {
      return res.status(400).json({ ok: false, error: 'Este chat todavía no tiene documentos' });
    }
    const dirInfo = memory.getChatDocsDirInfo(options);
    const current = chatDocsStore.listDocuments(dirInfo).find((d) => d.id === docId);
    if (!current) return res.status(404).json({ ok: false, error: 'Documento no encontrado' });
    if (status === 'active') {
      if (current.status === 'error') return res.status(400).json({ ok: false, error: 'Este documento no se pudo leer; adjúntalo de nuevo.' });
      if (current.status !== 'active' && !chatDocsStore.canAddActive(dirInfo)) {
        return res.status(409).json({ ok: false, error: `Ya hay ${chatDocsStore.MAX_ACTIVE_DOCS} documentos activos. Quita alguno primero.` });
      }
      if (chatDocsStore.isMissing(dirInfo, docId)) return res.status(410).json({ ok: false, error: 'El archivo guardado ya no existe; adjúntalo de nuevo.' });
    }
    const updated = chatDocsStore.setDocumentStatus(dirInfo, docId, status);
    return res.json({ ok: true, document: updated && { id: updated.id, name: updated.name, status: updated.status } });
  } catch (error) {
    console.error('Error al cambiar el estado del documento:', error);
    return res.status(500).json({ ok: false, error: 'Error interno al actualizar el documento' });
  }
}

module.exports = {
  listChatDocuments,
  setChatDocumentStatus,
  chat,
  getChatHistory,
  listChats,
  createChat,
  deleteChat,
  exportChat,
  importChat,
  exportProject,
  importProject,
  listProjects,
  createProject,
  deleteProject,
  renameChat,
  renameProject,
  generateTitle,
  getHardwareProfile,
  setHardwareProfileEndpoint,
  saveMessage
};