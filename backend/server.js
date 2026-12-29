// Asegurar que el PATH del sistema esté disponible (necesario para Poppler en Windows)
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

// Logging de errores a disco — antes de CUALQUIER otro require, para que
// ningún console.error()/console.warn() temprano (ej. el bloque de PATH de
// abajo) quede afuera de la captura. Ver DECISIONS.md → "Logger de errores
// centralizado — hallazgo de logs incompletos para diagnóstico post-release".
const { initErrorLogging, logError, cleanupOldLogs } = require('./utils/logger');
initErrorLogging();
try {
  require('./services/usage.service').summarizeClosedDays();
} catch (err) {
  console.warn('[usage] no se pudo resumir el uso:', err.message);
}
cleanupOldLogs(30);

// Errores que de otra forma tumbarían el proceso en silencio (sin terminal
// visible, en el .exe empaquetado, el usuario solo vería la app "colgada" o
// cerrada, sin ningún rastro de qué pasó). Se loguean pero NO se hace
// process.exit() — mismo criterio que Express ya usa en sus catch: preferir
// que seguir corriendo con un error registrado, a un crash total silencioso.
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});

const { migrateModelsDir, followModelsDir } = require('./utils/migrateModelsDir');
const { resolveModelsDir } = require('./utils/modelsDirSetting');
const { DATA_DIR: MODELS_DATA_DIR } = require('./config/appPaths');
const modelsChoice = resolveModelsDir({
  envDir: process.env.MODELS_DIR,
  defaultDir: process.env.MODELS_DIR_DEFAULT || require('path').join(__dirname, '../modelos'),
  dataDir: MODELS_DATA_DIR
});
process.env.MODELS_DIR_DEFAULT = modelsChoice.defaultDir;
process.env.MODELS_DIR_ORIGIN = modelsChoice.origin;
if (modelsChoice.envDir) process.env.MODELS_DIR_ENV = modelsChoice.envDir;
process.env.MODELS_DIR = modelsChoice.origin === 'user'
  ? modelsChoice.dir
  : migrateModelsDir({ modelsDir: modelsChoice.dir, dataDir: MODELS_DATA_DIR });
if (modelsChoice.previous && modelsChoice.available) {
  followModelsDir({ dataDir: MODELS_DATA_DIR, previousDir: modelsChoice.previous, newDir: process.env.MODELS_DIR });
  require('./services/settings.service').clearModelsDirPrevious();
}
console.log(`[env] MODELS_DIR: ${process.env.MODELS_DIR} (origen: ${modelsChoice.origin}${modelsChoice.available ? '' : ', NO DISPONIBLE'})`);

// Asegurar que el PATH del sistema esté disponible (necesario para Poppler en Windows)
if (process.platform === 'win32') {
  try {
    const syspath = require('child_process')
      .execSync('powershell -command "[System.Environment]::GetEnvironmentVariable(\'Path\', \'Machine\')"', { timeout: 5000 })
      .toString().trim();
    process.env.PATH = syspath + ';' + (process.env.PATH || '');
  } catch (e) {
    console.warn('[env] No se pudo leer PATH del sistema via PowerShell:', e.message);
  }
}

const express = require('express');
const cors    = require('cors');
const fs = require('fs');
const path    = require('path');
const { UPLOADS_DIR, OUTPUTS_DIR } = require('./config/appPaths');

const chatRoutes          = require('./routes/chat.routes');
const transcriptionRoutes = require('./routes/transcription.routes');
const documentRoutes      = require('./routes/document.routes');
const contextRoutes       = require('./routes/context.routes');
const { startCleanupJob } = require('./services/attachment.service');
const devRoutes = require('./routes/dev.routes');
const authRoutes = require('./routes/auth.routes');
const gpuRoutes = require('./routes/gpu.routes');
const metricsRoutes = require('./routes/metrics.routes');
const searchRoutes  = require('./routes/search.routes');
const modelsRoutes  = require('./routes/models.routes');
const modelProfilesRoutes = require('./routes/modelProfiles.routes');
const engineRoutes = require('./routes/engine.routes');
const transcriptionProviderRoutes = require('./routes/transcriptionProvider.routes');
const dubbingRoutes = require('./routes/dubbing.routes');
const { initDefaultAdmin } = require('./services/auth.service');
const llamaProvider = require('./services/localai/llama.provider');
const modelLifecycle = require('./services/engine/model.lifecycle');
const { resolveModelPath } = require('./services/localai.service');
const { checkModelsInventory } = require('./services/localai/models.inventory');
const { getCatalog } = require('./services/localai/models.catalog');
const { getAvailableModelIds } = require('./services/model.router/capability.matrix');
const { downloadModel, getDownloadState, markQueued } = require('./services/localai/model.downloader.service');
const { getHardwareProfile, shouldDownloadDefaultModel, skipsRecommendedProfile } = require('./services/settings.service');
const { resolve: resolveCapability } = require('./services/model.router/capability.matrix');

// Perfil de hardware activo — se lee una sola vez al arrancar (viene de
// app-settings.json, con fallback a .env y luego 'desktop', ver
// settings.service.js). Determina qué modelo de chat es "requerido" en el
// primer arranque y cuál se carga por default: antes esto era hermes-q4 fijo
// sin importar la máquina, lo cual hacía que una laptop con 6GB de VRAM
// bajara y tratara de cargar un modelo de 8B pensado para desktop. Ver
// DECISIONS.md → "Perfil de hardware: laptop no debe bajar hermes-q4".
const profileService = require('./services/profiles/profile.service');
profileService.init();
let HARDWARE_PROFILE = getHardwareProfile();
console.log(`[server] Perfil de hardware activo: ${HARDWARE_PROFILE}`);

let _modelsInventory = null; // cache — se calcula una vez al arrancar, /health lo reutiliza

// Estado de la descarga automática de modelos requeridos en el primer
// arranque (hermes-q4 + whisper-large-v3 hoy). El progreso de bytes en sí
// vive en model.downloader.service (_state) — acá solo se trackea qué
// modelo toca y cuántos van, /health mezcla ambos.
let _requiredDownload = { inProgress: false, current: null, index: 0, total: 0, error: null };

let _setup = { state: 'starting', error: null };

function _currentSetup() {
  if (modelLifecycle.getState().state === 'ready') _setup = { state: 'ok', error: null };
  return _setup;
}

// ─── Descarga secuencial de los modelos requeridos que falten. Se llama una
// sola vez al arrancar, antes de intentar cargar el modelo de chat en VRAM
// — si el .gguf default no existe todavía, llamaProvider.init() fallaría de
// entrada. Secuencial (no en paralelo) a propósito: dos descargas grandes
// simultáneas saturan el ancho de banda del usuario sin bajar más rápido en
// total, y complica el progreso que ve el splash.
async function ensureRequiredModels(missingRequired) {
  if (!missingRequired || missingRequired.length === 0) return;

  // Marcar todos como "en cola" de entrada — así el panel/splash puede
  // distinguir "todavía no le tocó el turno" de "no hay nada pendiente",
  // en vez de mostrar el segundo modelo como si no existiera hasta que
  // termine el primero.
  missingRequired.forEach(({ modelId }) => markQueued(modelId));

  _requiredDownload = { inProgress: true, current: null, index: 0, total: missingRequired.length, error: null };

  for (let i = 0; i < missingRequired.length; i++) {
    const { modelId } = missingRequired[i];
    _requiredDownload = { ..._requiredDownload, current: modelId, index: i + 1 };
    console.log(`[model.downloader] Descargando modelo requerido (${i + 1}/${missingRequired.length}): ${modelId}...`);
    try {
      await downloadModel(modelId);
      console.log(`[model.downloader] "${modelId}" descargado ✅`);
    } catch (err) {
      console.error(`[model.downloader] Falló la descarga de "${modelId}":`, err.message);
      _requiredDownload = { ..._requiredDownload, inProgress: false, error: `${modelId}: ${err.message}` };
      throw err; // sin este modelo no tiene sentido seguir con el resto
    }
  }

  _requiredDownload = { ..._requiredDownload, inProgress: false, current: null };
}

const app  = express();
const PORT = 3005;

const network = require('./services/network.service');
const { isLocal } = require('./middleware/localOnly.middleware');

app.use(cors((req, callback) => callback(null, {
  origin: network.isAllowedOrigin(req.headers.origin, req.headers.host),
  credentials: true
})));
// limit: el default de express.json() es 1mb y se queda corto para los
// endpoints de importación, que mandan el archivo entero como string en el
// body — /chat/import el .md de un chat, /project/import el .tempestproj con
// TODO el árbol del proyecto (chats + contexto + embeddings, que solos pueden
// ser varios MB). Sin esto fallarían con un 413 sin explicación en cuanto el
// respaldo es mediano. Al ser una app local, con el body llegando del propio
// frontend, no hay riesgo de abuso.
app.use(express.json({ limit: '100mb' }));

app.use(require('./routes/server.routes'));
app.use('/outputs', require('./middleware/fileAccess.middleware').fileAccess, express.static(OUTPUTS_DIR));
app.use(express.static(path.join(__dirname, '../frontend')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

app.use('/', chatRoutes);
app.use('/', transcriptionRoutes);
app.use('/', documentRoutes);
app.use('/', contextRoutes);
app.use('/', devRoutes);
app.use('/', authRoutes);
app.use('/', gpuRoutes);
app.use('/', metricsRoutes);
app.use('/', searchRoutes);
app.use('/', modelsRoutes);
app.use('/', modelProfilesRoutes);
app.use('/', engineRoutes);
app.use('/', transcriptionProviderRoutes);
app.use('/', dubbingRoutes);
app.get('/health', (req, res) => {
  const local = isLocal(req);
  const detail = (error) => (error && !local ? 'Error en el equipo de Tempest' : error);
  const life = modelLifecycle.getState();
  const ai = life.engine.id === 'node-llama-cpp' ? llamaProvider.getStatus() : {
    status: ['ready', 'error'].includes(life.state) ? life.state : 'loading',
    error: life.error,
    progress: life.progress
  };

  // Progreso en vivo del modelo que se está bajando ahora (si hay uno) —
  // model.downloader.service es la única fuente de verdad de bytes, acá
  // solo se combina con el índice/total que lleva ensureRequiredModels().
  let modelsDownload = null;
  if (_requiredDownload.total > 0) {
    const live = _requiredDownload.current ? getDownloadState(_requiredDownload.current) : null;
    modelsDownload = {
      inProgress: _requiredDownload.inProgress,
      current: _requiredDownload.current,
      index: _requiredDownload.index,
      total: _requiredDownload.total,
      error: detail(_requiredDownload.error),
      downloadedBytes: live?.downloadedBytes ?? null,
      totalBytes: live?.totalBytes ?? null,
      progress: live?.totalBytes ? live.downloadedBytes / live.totalBytes : null
    };
  }

  const setup = _currentSetup();

  res.status(200).json({
    status: 'ok',
    ai: ai.status,
    aiError: detail(ai.error) || undefined,
    aiProgress: ai.progress ?? 0,
    setup: setup.state,
    setupError: detail(setup.error) || undefined,
    setupModelId: setup.modelId,
    setupProfileId: setup.profileId,
    setupNoRecommended: setup.noRecommended,
    modelsDownload
  });
});

// Catch-all de errores de Express — red de seguridad para cualquier ruta que
// no tenga su propio try/catch (la mayoría sí lo tiene; esto cubre lo que se
// escape). Debe ir DESPUÉS de montar todas las rutas — Express solo lo trata
// como error handler por tener 4 parámetros (err, req, res, next).
app.use((err, req, res, next) => {
  console.error(`[express] Error no manejado en ${req.method} ${req.originalUrl}:`, err);
  if (res.headersSent) return next(err);
  res.status(500).json({ ok: false, error: 'Error interno del servidor' });
});

const attachmentsDir = path.join(UPLOADS_DIR, 'attachments');
const cleanupJob     = startCleanupJob(attachmentsDir, 24);
setInterval(cleanupJob, 6 * 60 * 60 * 1000);
cleanupJob();

initDefaultAdmin().then(async () => {
  const { getServerMode } = require('./services/settings.service');
  const { hasDefaultAdminPassword } = require('./services/auth.service');
  let serverMode = getServerMode();
  if (serverMode && await hasDefaultAdminPassword()) {
    console.warn('[server] Modo servidor desactivado en este arranque: hay un administrador con la contraseña "admin"');
    serverMode = false;
  }
  let tls = null;
  if (serverMode && require('./services/settings.service').getTlsMode()) {
    try {
      tls = require('./services/tls.service').loadOrCreate();
    } catch (err) {
      tls = { error: err.message };
    }
  }
  network.listen(app, PORT, serverMode, () => {
    const open = network.isServing();
    console.log(`Tempest activo en http://localhost:${PORT}${open ? ` · abierto a la red${tls ? ' con cifrado' : ''} (${network.lanAddresses().join(', ')})` : ''}`);
  }, tls);

  try {
    await profileService.refreshDetection();
    const detectedClass = getHardwareProfile();
    if (detectedClass !== HARDWARE_PROFILE) {
      console.log(`[server] Perfil de hardware ajustado por detección: ${HARDWARE_PROFILE} → ${detectedClass}`);
      HARDWARE_PROFILE = detectedClass;
    }
  } catch (err) {
    console.error('[profiles] Detección falló, se ignora y se continúa:', err.message);
  }

  // Chequeo de inventario — solo verifica que los .gguf/.bin existan en
  // disco, no carga ninguno. Envuelto en try/catch: si esto falla, NO debe
  // impedir que el modelo principal se cargue (bug real encontrado en
  // v2.16.2: un error acá tumbaba silenciosamente initDefaultAdmin().then()
  // completo y dejaba llamaProvider.init() sin ejecutar nunca).
  try {
    _modelsInventory = checkModelsInventory(HARDWARE_PROFILE);

    // El inventario recorre el catálogo entero, pero cada perfil de hardware
    // usa solo una parte: en Breeze faltan siempre los modelos de Storm, y
    // reportarlos como ausencias confunde — no se cargan ahí y descargarlos
    // sería contraproducente en 6 GB de VRAM. Se separa en tres grupos para
    // que la advertencia quede reservada a lo que de verdad puede fallar.
    const idsDelPerfil = new Set(getAvailableModelIds(HARDWARE_PROFILE));
    const faltanRequeridos = _modelsInventory.missingRequired;
    const faltanOpcionalesDelPerfil = _modelsInventory.missing.filter(
      (m) => !m.required && idsDelPerfil.has(m.modelId)
    );
    const faltanDeOtroPerfil = _modelsInventory.missing.length
      - faltanRequeridos.length - faltanOpcionalesDelPerfil.length;

    if (faltanRequeridos.length > 0) {
      console.warn(`[models.inventory] Faltan ${faltanRequeridos.length} modelo(s) requerido(s) del perfil ${HARDWARE_PROFILE}:`);
      faltanRequeridos.forEach(m => console.warn(`  - ${m.modelId} → ${m.path}`));
    }
    if (faltanOpcionalesDelPerfil.length > 0) {
      console.log(`[models.inventory] Sin descargar, del perfil ${HARDWARE_PROFILE}: ${faltanOpcionalesDelPerfil.map(m => m.modelId).join(', ')}`);
    }
    if (faltanRequeridos.length === 0 && faltanOpcionalesDelPerfil.length === 0) {
      const extra = faltanDeOtroPerfil > 0
        ? ` (${faltanDeOtroPerfil} del catálogo no se usan en este perfil)`
        : '';
      console.log(`[models.inventory] Perfil ${HARDWARE_PROFILE}: modelos completos ✅${extra}`);
    }
  } catch (err) {
    console.error('[models.inventory] Chequeo falló, se ignora y se continúa:', err.message);
  }

  require('./services/engine/python.sidecar').reapOrphan().catch((err) => {
    console.warn('[python] No se pudo revisar un sidecar huérfano:', err.message);
  });

  // Estado de los 4 requisitos de visión (Ollama, .gguf, complemento,
  // registro), solo para diagnóstico — un vistazo al log basta para saber si
  // el análisis de imágenes va a funcionar, sin tener que adjuntar una imagen
  // de prueba. NO se cachea ni se usa para decidir nada durante el chat: la
  // detección real sigue siendo en vivo en cada request (ver vision.service.js
  // → getMissingVisionRequirement()), a propósito, para que instalar Ollama o
  // apretar "Registrar en Ollama" en el panel de Modelos funcione en la
  // imagen siguiente sin tener que reiniciar la app — que es justo lo que
  // promete la pantalla del instalador. Ver DECISIONS.md.
  try {
    const { getMissingVisionRequirement } = require('./services/attachment/vision.service');
    const missing = await getMissingVisionRequirement();
    if (missing === 'none') {
      console.log('[vision] El perfil activo no tiene modelo de imagen: solo se lee el texto');
    } else if (missing) {
      console.warn(`[vision] Análisis de imágenes no disponible todavía — falta: ${missing}`);
    } else {
      console.log('[vision] Análisis de imágenes listo ✅');
    }
  } catch (err) {
    console.error('[vision] Chequeo de arranque falló, se ignora y se continúa:', err.message);
  }

  // Si falta algún modelo REQUERIDO (chat default + Whisper), descargarlo
  // antes de seguir — sin esto, llamaProvider.init() fallaría de entrada
  // porque el .gguf no existe. Los modelos opcionales (missing pero no
  // required) no bloquean nada acá: quedan para el panel de descarga manual.
  const defaultChatModelId = resolveCapability('general-fast', HARDWARE_PROFILE).modelId;

  try {
    if (modelsChoice.origin === 'user') {
      if (_modelsInventory && !_modelsInventory.okRequired) {
        console.warn('[model.downloader] Carpeta de modelos personalizada: no se descarga nada sin permiso');
      }
    } else if (_modelsInventory && !_modelsInventory.okRequired) {
      const chatIds = new Set(getCatalog(HARDWARE_PROFILE).filter((m) => m.group === 'general').map((m) => m.modelId));
      const toDownload = _modelsInventory.missingRequired.filter(
        (m) => !chatIds.has(m.modelId) || (m.modelId === defaultChatModelId && shouldDownloadDefaultModel())
      );
      await ensureRequiredModels(toDownload);
      _modelsInventory = checkModelsInventory(HARDWARE_PROFILE); // refrescar tras descargar
    }
  } catch (err) {
    // No cortamos el proceso: llamaProvider.init() va a fallar de forma
    // visible (ai.status = 'error') igual, y modelsDownload.error en /health
    // ya le da al splash el motivo específico (falló la descarga, no la carga).
    console.error('[model.downloader] No se pudieron completar las descargas requeridas:', err.message);
  }

  // Cargar modelo en segundo plano — no bloquea el arranque del servidor.
  // Antes: resolveModelPath('hermes-q4') fijo, sin importar el perfil. Ahora
  // usa el mismo alias 'general-fast' que ya resuelve capability.matrix.js
  // para el resto del router — hermes-q4 en desktop, qwen2.5-3b-q4 en
  // laptop — así nunca diverge de lo que el router elegiría en modo 'auto'.
  let defaultChatModelPath = null;
  try {
    defaultChatModelPath = resolveModelPath(defaultChatModelId);
  } catch (err) {
    console.warn(`[server] ${err.message}`);
  }
  const defaultChatName = path.basename(defaultChatModelId);
  const autoId = profileService.AUTO_IDS[HARDWARE_PROFILE];
  const setupTarget = { modelId: profileService.defaultModelIdFor(profileService.getProfile(autoId)), profileId: autoId };
  const noRecommended = skipsRecommendedProfile()
    && profileService.getActiveProfile()?.origin === 'auto'
    && profileService.getState().hardwareChoice !== 'user';
  if (noRecommended) {
    _setup = { state: 'needs-model', error: null, noRecommended: true, ...setupTarget };
    console.log('[server] Sin perfil elegido al instalar: se abre sin cargar modelo');
    return;
  }
  if (!defaultChatModelPath || !fs.existsSync(defaultChatModelPath)) {
    _setup = { state: 'needs-model', error: `No se encontró el modelo ${defaultChatName}`, ...setupTarget };
    console.warn(`[server] Sin modelo General (${defaultChatName}): se abre sin cargar modelo`);
    return;
  }
  console.log(`[server] Cargando modelo de chat por defecto: ${defaultChatModelId} (perfil ${HARDWARE_PROFILE})`);
  Promise.resolve().then(() => modelLifecycle.ensureModel(defaultChatModelPath, { gpuLayers: require('./services/profiles/profile.params').getEffectiveGpuLayers(defaultChatModelId), engineId: profileService.generalEngineId() })).catch((err) => {
    console.error('[engine] No se pudo cargar el modelo por defecto:', err.message);
    _setup = { state: 'needs-model', error: err.message, ...setupTarget };
  }).then(async () => {
    const lifecycle = modelLifecycle.getState();
    if (lifecycle.state !== 'ready' && _setup.state === 'starting') {
      _setup = { state: 'needs-model', error: llamaProvider.getStatus().error || 'El modelo no quedó cargado', ...setupTarget };
    }
    await require('./services/engine/gpu.residency').evaluateParallel(profileService.getActiveProfile());
    if (modelLifecycle.getState().state === 'ready') {
      const activeProfile = profileService.getActiveProfile();
      if (activeProfile) profileService.markLastGood(activeProfile.id);
    }
    try {
      const engine = require('./services/engine/nodeLlamaCpp.engine');
      const hw = await engine.detectHardware();
      const gib = (b) => (b == null ? 'n/d' : (b / 1024 ** 3).toFixed(1) + ' GiB');
      console.log(`[engine] ${engine.describe().id} · gpu=${hw.backend || 'ninguna'} · ${hw.deviceNames.join(', ') || 'sin GPU'} · VRAM total ${gib(hw.vramTotal)} / libre ${gib(hw.vramFree)}`);
    } catch (err) {
      console.warn('[engine] No se pudo leer el hardware:', err.message);
    }
  });
});