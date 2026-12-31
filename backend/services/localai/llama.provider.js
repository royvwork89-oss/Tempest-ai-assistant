'use strict';

// ─── ESTADO DEL PROVIDER ──────────────────────────────────────────────────────
let _status          = 'loading'; // 'loading' | 'ready' | 'error'
let _error           = null;
let _llama           = null;
let _model           = null;
let _activeModelPath = null;
let _progress         = 0; // 0..1 — progreso de carga del modelo actual (node-llama-cpp onLoadProgress)

function getStatus()      { return { status: _status, error: _error, progress: _progress }; }
function getActiveModel() { return _activeModelPath; }

// ─── CONTEO REAL DE TOKENS ────────────────────────────────────────────────────
function countTokens(text) {
  if (!_model || _status !== 'ready') {
    return Math.ceil((text || '').length / 3.5); // fallback si el modelo no está listo
  }
  try {
    return _model.tokenize(text || '').length;
  } catch {
    return Math.ceil((text || '').length / 3.5);
  }
}

// ─── CHAT WRAPPER POR FAMILIA DE MODELO ───────────────────────────────────────
function getChatWrapperName(modelPath) {
  const name = modelPath.toLowerCase();
  if (name.includes('gemma'))                                             return 'gemma';
  if (name.includes('llava') || name.includes('mistral'))                return 'mistral';
  if (name.includes('llama-3') || name.includes('llama3') ||
      name.includes('hermes-3-llama-3'))                                 return 'llama3';
  // deepseek-coder-instruct usa su propia plantilla ("### Instruction: /
  // ### Response:", estilo Alpaca) — no ChatML. Confirmado contra la
  // plantilla publicada del modelo (ver DECISIONS.md). Usar ChatML acá
  // hacía que el modelo no reconociera bien el prompt/grounding — salida
  // errática, ignorando el contenido real inyectado.
  if (name.includes('deepseek'))                                         return 'alpaca';
  if (name.includes('qwen'))                                             return 'qwen';
  if (name.includes('phi'))                                              return 'chatml';
  return 'chatml';
}

// Un archivo fuera del catálogo no tiene familia conocida por el nombre: se deja
// que node-llama-cpp elija el wrapper con la plantilla del propio GGUF.
function isCatalogModelFile(modelPath) {
  try {
    const base = require('path').basename(modelPath || '').toLowerCase();
    return require('../localai.service').getKnownModelFiles().includes(base);
  } catch {
    return true;
  }
}

// ─── INICIALIZACIÓN ───────────────────────────────────────────────────────────
async function init(modelPath, gpuLayers = 99) {
  _progress = 0;
  try {
    console.log('[llama] Cargando modelo:', modelPath);
    const { getLlama, LlamaLogLevel } = await import('node-llama-cpp');

    // 'cuda' a secas fuerza SOLO ese binario — si el runtime de CUDA no está
    // bien instalado/no coincide (ver DECISIONS.md → "node-llama-cpp
    // NoBinaryFoundError en laptop sin CUDA Toolkit"), node-llama-cpp explota
    // en vez de degradar. 'auto' deja que elija el mejor disponible (CUDA si
    // funciona, CPU si no) — mismo comportamiento en la máquina donde CUDA sí
    // anda bien, y evita el crash total en la que no.
    _llama = _llama || await getLlama({
      gpu: 'auto',
      logLevel: LlamaLogLevel.warn
    });

    _model = await _llama.loadModel({
      modelPath,
      gpuLayers,
      onLoadProgress: (loadProgress) => { _progress = loadProgress; }
    });
    _activeModelPath = modelPath;
    _status   = 'ready';
    _progress = 1;
    console.log('[llama] Modelo listo ✅');
  } catch (err) {
    _status = 'error';
    _error  = err.message;
    console.error('[llama] Error cargando modelo:', err.message);
  }
}

// ─── CAMBIO DINÁMICO DE MODELO ────────────────────────────────────────────────
// BUG REAL, encontrado en pruebas de v3.0.0 vía log real de la app empaquetada
// (ver ROADMAP.md → "CRÍTICO — switchModel() deja la app entera sin modelo si
// la carga nueva falla"): esta función descartaba el modelo activo ANTES de
// intentar cargar el nuevo. Si la carga nueva fallaba (modelo no descargado,
// sin VRAM, etc.), el modelo viejo ya estaba disposed — la app quedaba sin
// NINGÚN modelo cargado y `_status` pegado en 'error' de forma GLOBAL
// (variables a nivel de módulo, compartidas por chat/documentos/
// transcripción). Reproducido en vivo: un chat falló al enrutar a un modelo
// no descargado, y 5 minutos después, sin relación aparente, un pedido de
// documento totalmente distinto falló con el mismo "Modelo no disponible
// (error)" — solo reiniciar la app lo arreglaba.
//
// Fix: si la carga del modelo nuevo falla, reintentar cargar el modelo
// ANTERIOR antes de relanzar el error, en vez de dejar la app sin ninguno.
// A propósito NO se invierte el orden a "cargar el nuevo primero, recién
// después descartar el viejo" — esta app está pensada para hardware con poca
// VRAM (todo el proyecto de perfiles laptop/desktop gira en torno a esto, y
// ya se vieron varios InsufficientMemoryError reales), así que tener dos
// modelos cargados a la vez, aunque sea brevemente, puede fallar por sí solo.
// Con este fix sigue habiendo un solo modelo en memoria en todo momento — la
// única diferencia es que ante un fallo se reintenta volver al que ya andaba,
// en vez de quedar sin ninguno.
async function switchModel(modelPath, gpuLayers = 99) {
  if (_activeModelPath === modelPath && _status === 'ready') return;

  console.log(`[llama] Cambiando modelo: ${_activeModelPath} → ${modelPath}`);
  const previousPath = _activeModelPath;
  _status   = 'loading';
  _progress = 0;

  try {
    if (_model) {
      await _model.dispose();
      _model = null;
    }

    _model = await _llama.loadModel({
      modelPath,
      gpuLayers,
      onLoadProgress: (loadProgress) => { _progress = loadProgress; }
    });
    _activeModelPath = modelPath;
    _status   = 'ready';
    _progress = 1;
    console.log('[llama] Modelo listo ✅', modelPath);
  } catch (err) {
    _error = err.message;
    console.error('[llama] Error cambiando modelo:', err.message);

    if (previousPath && previousPath !== modelPath) {
      try {
        console.warn(`[llama] Intentando recuperar el modelo anterior para no dejar la app sin ninguno: ${previousPath}`);
        _model = await _llama.loadModel({
          modelPath: previousPath,
          gpuLayers,
          onLoadProgress: (loadProgress) => { _progress = loadProgress; }
        });
        _activeModelPath = previousPath;
        _status   = 'ready';
        _progress = 1;
        _error    = null; // limpio — el modelo activo volvió a andar bien
        console.log('[llama] Modelo anterior recuperado ✅', previousPath);
      } catch (recoveryErr) {
        // El modelo que ya andaba bien dejó de andar (caso raro) — ahí sí no
        // queda otra que reportar que no hay ningún modelo disponible.
        console.error('[llama] No se pudo recuperar el modelo anterior tampoco:', recoveryErr.message);
        _model = null;
        _activeModelPath = null;
        _status = 'error';
        _error  = recoveryErr.message;
      }
    } else {
      // No había un modelo anterior distinto al que falló (primer intento,
      // o mismo path) — no hay a qué volver.
      _model = null;
      _status = 'error';
    }

    throw err;
  }
}

// ─── CREAR CONTEXTO + SESSION ─────────────────────────────────────────────────
async function _createSession(messages, contextSize = 4096, maxHistoryTokens = null, extras = {}) {
  const {
    LlamaChatSession,
    ChatMLChatWrapper,
    Llama3ChatWrapper,
    QwenChatWrapper,
    GemmaChatWrapper,
    MistralChatWrapper,
    AlpacaChatWrapper
  } = await import('node-llama-cpp');

  if (_status !== 'ready') throw new Error(`Modelo no disponible (${_status})`);

  const contextOptions = { contextSize };
  if (typeof extras.flashAttention === 'boolean') contextOptions.flashAttention = extras.flashAttention;
  if (extras.kvCacheType && extras.kvCacheType !== 'F16') {
    contextOptions.experimentalKvCacheKeyType = extras.kvCacheType;
    contextOptions.experimentalKvCacheValueType = extras.kvCacheType;
    // node-llama-cpp rechaza de más el KV cuantizado después de haber usado otro
    // contexto. Si el mismo tamaño en F16 (que ocupa más) cabe, se omite su chequeo.
    const { gpuVram } = _model.fileInsights.estimateContextResourceRequirements({ contextSize, modelGpuLayers: _model.gpuLayers });
    contextOptions.ignoreMemorySafetyChecks = gpuVram < (await _llama.getVramState()).free;
  }
  if (_model.fileInfo?.metadata?.general?.architecture === 'gemma3') contextOptions.swaFullCache = true;
  const context  = await _model.createContext(contextOptions);
  const sequence = context.getSequence();

  const wrapperName = getChatWrapperName(_activeModelPath || '');
  const wrapperMap  = {
    chatml:  ChatMLChatWrapper,
    llama3:  Llama3ChatWrapper,
    qwen:    QwenChatWrapper,
    gemma:   GemmaChatWrapper,
    mistral: MistralChatWrapper,
    alpaca:  AlpacaChatWrapper
  };
  const WrapperClass = wrapperMap[wrapperName] || ChatMLChatWrapper;

  const systemPrompt = messages.find(m => m.role === 'system')?.content || '';
  const sessionOptions = { contextSequence: sequence, systemPrompt };
  if (isCatalogModelFile(_activeModelPath)) sessionOptions.chatWrapper = new WrapperClass();
  else console.log(`[llama] Modelo fuera del catálogo: wrapper automático por la plantilla del GGUF (${_activeModelPath})`);
  const session = new LlamaChatSession(sessionOptions);

  const history  = messages.filter(m => m.role !== 'system');
  const lastUser = history.findLast(m => m.role === 'user')?.content || '';

  // Turnos previos = todo `history` MENOS el último mensaje de usuario
  // (lastUser, la pregunta actual — no es historial, se promptea aparte más
  // abajo). ANTES: este bloque llamaba a session.prompt(userMsg.content) por
  // cada par — eso NO inyecta historial real: vuelve a correr inferencia
  // completa por cada turno viejo (costo lineal en el largo del historial)
  // Y descarta la respuesta real del modelo — assistantMsg.content nunca se
  // leía, quedaba en el contexto lo que el modelo "regeneraba" como si fuera
  // su propia respuesta anterior, no lo que realmente dijo.
  // session.setChatHistory() inyecta los ChatHistoryItem directo al estado
  // de la sesión, sin generar nada. Ver DECISIONS.md.
  const pastTurns = history.slice(0, -1);

  // Empareja por contenido (user seguido de assistant), no por índice fijo:
  // si algún mensaje intermedio faltara (ej. isUsefulMessage filtrando un
  // assistant genérico en medio del historial), un par desalineado se
  // descarta en vez de mezclar el texto de un turno con la respuesta de otro.
  //
  // Fase B — ventana dinámica: si viene maxHistoryTokens, en vez de inyectar
  // TODOS los pares de pastTurns se recorre de más reciente a más antiguo,
  // acumulando tokens reales (countTokens) por par hasta agotar el
  // presupuesto (ya descontado el system prompt y la respuesta reservada en
  // localai.service.js). Sin maxHistoryTokens (null/0) se mantiene el
  // comportamiento legacy: todos los pares emparejados, sin recorte por
  // tokens — usado por callers que no pasan presupuesto explícito.
  const pastHistoryItems = [];
  if (maxHistoryTokens) {
    const pairs = [];
    for (let i = 0; i < pastTurns.length; i++) {
      const userMsg      = pastTurns[i];
      const assistantMsg = pastTurns[i + 1];
      if (userMsg?.role === 'user' && assistantMsg?.role === 'assistant') {
        pairs.push([userMsg, assistantMsg]);
        i++; // ya consumido el assistant de este par
      }
    }

    let accumulated = 0;
    const selectedPairs = [];
    for (let i = pairs.length - 1; i >= 0; i--) {
      const [userMsg, assistantMsg] = pairs[i];
      const pairTokens = countTokens(userMsg.content) + countTokens(assistantMsg.content);
      if (accumulated + pairTokens > maxHistoryTokens) break;
      selectedPairs.unshift([userMsg, assistantMsg]);
      accumulated += pairTokens;
    }

    for (const [userMsg, assistantMsg] of selectedPairs) {
      pastHistoryItems.push({ type: 'user', text: userMsg.content });
      pastHistoryItems.push({ type: 'model', response: [assistantMsg.content] });
    }
  } else {
    for (let i = 0; i < pastTurns.length; i++) {
      const userMsg      = pastTurns[i];
      const assistantMsg = pastTurns[i + 1];
      if (userMsg?.role === 'user' && assistantMsg?.role === 'assistant') {
        pastHistoryItems.push({ type: 'user', text: userMsg.content });
        pastHistoryItems.push({ type: 'model', response: [assistantMsg.content] });
        i++; // ya consumido el assistant de este par
      }
    }
  }

  if (pastHistoryItems.length > 0) {
    session.setChatHistory([...session.getChatHistory(), ...pastHistoryItems]);
  }

  return { session, context, lastUser };
}

// ─── INFERENCIA SIMPLE ────────────────────────────────────────────────────────
async function generate(messages, options = {}) {
  let waited = 0;
  while (_status === 'loading' && waited < 30000) {
    await new Promise(resolve => setTimeout(resolve, 300));
    waited += 300;
  }

  if (_status !== 'ready') throw new Error(`Modelo no disponible (${_status})`);

  const { session, context, lastUser } = await _createSession(
    messages, options.contextSize, options.maxHistoryTokens, options
  );
  try {
    const reply = await session.prompt(lastUser, {
      temperature:   options.temperature   ?? 0.35,
      topP:          options.topP          ?? 0.9,
      repeatPenalty: { penalty: options.repeatPenalty ?? 1.18 },
      maxTokens:     options.maxTokens     ?? 1024
    });
    return reply;
  } finally {
    await context.dispose();
  }
}

// ─── STREAMING TOKEN A TOKEN ──────────────────────────────────────────────────
async function* stream(messages, options = {}) {
  let waited = 0;
  while (_status === 'loading' && waited < 30000) {
    await new Promise(resolve => setTimeout(resolve, 300));
    waited += 300;
  }

  if (_status !== 'ready') throw new Error(`Modelo no disponible (${_status})`);

  const { session, context, lastUser } = await _createSession(
    messages, options.contextSize, options.maxHistoryTokens, options
  );

  const queue   = [];
  let resolveFn = null;
  let done      = false;
  let error     = null;

  function enqueue(token) {
    queue.push(token);
    if (resolveFn) { resolveFn(); resolveFn = null; }
  }

  function waitForToken() {
    return new Promise(resolve => { resolveFn = resolve; });
  }

  const inferencePromise = session.promptWithMeta(lastUser, {
    temperature:   options.temperature   ?? 0.35,
    topP:          options.topP          ?? 0.9,
    repeatPenalty: { penalty: options.repeatPenalty ?? 1.18 },
    maxTokens:     options.maxTokens     ?? 1024,
    onTextChunk:   (token) => { enqueue(token); },
    // Cancelación real del botón "Detener respuesta" — ver chat.controller.js.
    // stopOnAbortSignal:true es la parte clave: sin esto, abortar tiraría un
    // error (signal.reason) que el .catch() de abajo trataría como una falla
    // real de generación. Con esto, node-llama-cpp corta la generación y
    // resuelve la promesa normal con el texto parcial ya emitido — mismo
    // camino que un final exitoso, sin manejo especial necesario acá.
    signal:            options.signal,
    stopOnAbortSignal: true
  }).then(({ stopReason }) => {
    options.onFinish?.({ reason: stopReason === 'maxTokens' ? 'length' : stopReason === 'abort' ? 'aborted' : 'stop' });
    done = true;
    if (resolveFn) { resolveFn(); resolveFn = null; }
  }).catch((err) => {
    // `stopOnAbortSignal: true` solo evita el error cuando la respuesta "ya
    // empezó a generarse" antes del abort (así lo documenta node-llama-cpp).
    // Si el Stop llega ANTES de eso — típicamente mientras todavía se está
    // cambiando de modelo (switchModel(), varios segundos de carga desde
    // disco antes de que session.prompt() arranque) — el signal ya está
    // abortado cuando prompt() recién se llama, y rechaza directo con el
    // AbortError crudo sin aplicar ese manejo silencioso. Confirmado en
    // pruebas: log mostraba el abort disparándose durante "Cambiando
    // modelo", con "Error interno del servidor" como resultado (ver
    // DECISIONS.md). Un abort temprano es tan válido como uno tardío — se
    // trata igual: no se guarda como `error`, así el generator termina
    // limpio (sin tokens, como una respuesta vacía) en vez de propagar la
    // excepción hasta chat.controller.js.
    const isAbort = err?.name === 'AbortError' || options.signal?.aborted;
    if (isAbort) {
      console.log('[llama.provider] Generación abortada (Stop) — sin propagar error');
    } else {
      error = err;
    }
    done = true;
    if (resolveFn) { resolveFn(); resolveFn = null; }
  });

  try {
    while (true) {
      while (queue.length > 0) yield queue.shift();
      if (done && queue.length === 0) break;
      await waitForToken();
    }
    await inferencePromise;
    if (error) throw error;
  } finally {
    await context.dispose();
  }
}

// ─── DESCARGA, INSTANCIA Y DATOS DEL MODELO CARGADO ───────────────────────────
function getLlama() { return _llama; }

async function ensureLlama() {
  if (_llama) return _llama;
  const { getLlama: createLlama, LlamaLogLevel } = await import('node-llama-cpp');
  _llama = await createLlama({ gpu: 'auto', logLevel: LlamaLogLevel.warn });
  return _llama;
}

function getLoadedModelInfo() {
  if (!_model || _model.disposed || _status !== 'ready') return null;
  return { path: _activeModelPath, sizeBytes: _model.size, gpuLayers: _model.gpuLayers };
}

async function unload() {
  if (_model) {
    try { await _model.dispose(); } catch (err) { console.error('[llama] Error liberando el modelo:', err.message); }
  }
  _model = null;
  _activeModelPath = null;
  _progress = 0;
  _status = 'error';
  _error = 'Sin modelo cargado';
}

module.exports = { init, switchModel, unload, generate, stream, getStatus, getActiveModel, getLlama, ensureLlama, getLoadedModelInfo, countTokens };