'use strict';

const fs = require('fs');
const path = require('path');
const { isNetworkPath } = require('../utils/pathSegment');
const { DATA_DIR, relocateEnginePath } = require('../config/appPaths');
const profileStore = require('./profiles/profile.store');

// ─── Settings persistentes de la app (hoy solo hardwareProfile, pensado para
// sumar más claves acá si hace falta) — vive en DATA_DIR, la misma raíz que
// ya usan users.json/search-config.json, así que sigue el mismo patrón: en
// Electron empaquetado resuelve a app.getPath('userData') (vía APP_DATA_DIR
// en appPaths.js), sobrevive actualizaciones/reinstalaciones porque nunca
// está dentro de la carpeta de instalación. En desarrollo cae en backend/data.
//
// Por qué un archivo nuevo y no reusar search-config.json: ese archivo ya
// tiene su propio schema (providers, perfiles de búsqueda) documentado en
// DECISIONS.md — mezclar hardwareProfile ahí hubiera acoplado dos conceptos
// sin relación. Un archivo chico y de propósito único es más fácil de leer
// y de extender después.
const SETTINGS_PATH = path.join(DATA_DIR, 'app-settings.json');

const INSTALL_CHOICE_PATH = path.join(DATA_DIR, 'install-choice.json');

const VALID_PROFILES = ['laptop', 'desktop'];

function _readSettings() {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
  } catch {
    return {}; // no existe todavía (primer arranque) o está corrupto — no romper por esto
  }
}

function _writeSettings(patch) {
  const next = { ..._readSettings(), ...patch };
  fs.mkdirSync(path.dirname(SETTINGS_PATH), { recursive: true });
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(next, null, 2));
  return next;
}

function applyInstallChoice() {
  if (!fs.existsSync(INSTALL_CHOICE_PATH)) return false;
  let applied = false;
  try {
    const { hardwareProfile, downloadDefaultModel, noProfile } = JSON.parse(fs.readFileSync(INSTALL_CHOICE_PATH, 'utf8'));
    const patch = {};
    if (VALID_PROFILES.includes(hardwareProfile)) patch.hardwareProfile = hardwareProfile;
    if (typeof downloadDefaultModel === 'boolean') patch.downloadDefaultModel = downloadDefaultModel;
    if (typeof noProfile === 'boolean') patch.skipRecommended = noProfile;
    if (noProfile === true && profileStore.exists()) {
      profileStore.mutate((d) => { d.hardwareChoice = 'detected'; });
    }
    if (Object.keys(patch).length) {
      _writeSettings(patch);
      applied = true;
    }
  } catch (err) {
    console.warn(`[settings] install-choice.json ilegible: ${err.message}`);
  }
  try {
    fs.unlinkSync(INSTALL_CHOICE_PATH);
  } catch (err) {
    console.warn(`[settings] no se pudo borrar install-choice.json: ${err.message}`);
  }
  return applied;
}

applyInstallChoice();

// ─── Orden de resolución del perfil activo:
//   1. app-settings.json (lo que eligió el usuario en Configuración, o lo que
//      escribió el instalador en el primer setup)
//   2. process.env.HARDWARE_PROFILE (compatibilidad con el .env que ya usa
//      el desktop de Roy hoy — no se rompe nada en esa máquina con este cambio)
//   3. 'desktop' — default conservador si no hay nada configurado
function getLegacyHardwareProfile() {
  const saved = _readSettings().hardwareProfile;
  if (VALID_PROFILES.includes(saved)) return saved;

  const fromEnv = process.env.HARDWARE_PROFILE;
  if (VALID_PROFILES.includes(fromEnv)) return fromEnv;

  return 'desktop';
}

function getHardwareProfileSource() {
  if (VALID_PROFILES.includes(_readSettings().hardwareProfile)) return 'user';
  if (VALID_PROFILES.includes(process.env.HARDWARE_PROFILE)) return 'env';
  return 'default';
}

// Clase de hardware ('laptop' | 'desktop') del perfil de modelo activo; sin
// archivo de perfiles cae en la lógica anterior.
function getHardwareProfile() {
  return profileStore.peekActiveHardwareClass() || getLegacyHardwareProfile();
}

// true solo si el usuario (o el instalador) ya eligió explícitamente un
// perfil — útil si en el futuro se quiere mostrar un aviso de "primera vez"
// en la UI en vez de asumir 'desktop' en silencio.
function hasHardwareProfileSet() {
  return VALID_PROFILES.includes(_readSettings().hardwareProfile);
}

function setHardwareProfile(profile) {
  if (!VALID_PROFILES.includes(profile)) {
    throw new Error(`Perfil de hardware inválido: "${profile}" (válidos: ${VALID_PROFILES.join(', ')})`);
  }
  _writeSettings({ hardwareProfile: profile });
  if (profileStore.exists()) {
    const autoId = profile === 'laptop' ? 'auto-breeze' : 'auto-storm';
    profileStore.mutate((d) => {
      if (d.profiles.some((p) => p.id === autoId)) {
        d.activeProfileId = autoId;
        d.hardwareChoice = 'user';
      }
    });
  }
  return profile;
}

function skipsRecommendedProfile() {
  return _readSettings().skipRecommended === true;
}

function shouldDownloadDefaultModel() {
  return _readSettings().downloadDefaultModel === true;
}

const VALID_TRANSCRIPTION_PROVIDERS = ['whisper', 'nemo'];

function getTranscriptionProviderId() {
  const saved = _readSettings().transcriptionProvider;
  return VALID_TRANSCRIPTION_PROVIDERS.includes(saved) ? saved : 'whisper';
}

function setTranscriptionProviderId(provider) {
  if (!VALID_TRANSCRIPTION_PROVIDERS.includes(provider)) {
    throw new Error(`Proveedor de transcripción inválido: "${provider}" (válidos: ${VALID_TRANSCRIPTION_PROVIDERS.join(', ')})`);
  }
  _writeSettings({ transcriptionProvider: provider });
  return provider;
}

function _hasExtension(value, extension) {
  return typeof value === 'string' && value.trim() !== '' && value.trim().toLowerCase().endsWith(extension);
}

function getNemoSpeechExePath() {
  const saved = _readSettings().nemoSpeechExePath;
  return _hasExtension(saved, '.exe') && !isNetworkPath(saved) ? saved.trim() : null;
}

function setNemoSpeechExePath(exePath) {
  if (!_hasExtension(exePath, '.exe') || isNetworkPath(exePath)) {
    throw new Error('La ruta de nemo-speech debe ser un texto no vacío que termine en .exe');
  }
  _writeSettings({ nemoSpeechExePath: exePath.trim() });
  return exePath.trim();
}

function getNemoSpeechModelPath() {
  const saved = _readSettings().nemoSpeechModelPath;
  return _hasExtension(saved, '.gguf') && !isNetworkPath(saved) ? saved.trim() : null;
}

function setNemoSpeechModelPath(modelPath) {
  if (!_hasExtension(modelPath, '.gguf') || isNetworkPath(modelPath)) {
    throw new Error('La ruta del modelo ASR debe ser un texto no vacío que termine en .gguf');
  }
  _writeSettings({ nemoSpeechModelPath: modelPath.trim() });
  return modelPath.trim();
}

const DEFAULT_LOCALAI_PORT = 8081;

function _isValidPort(value) {
  return Number.isInteger(value) && value >= 1024 && value <= 65535;
}

const LOCALAI_BIN_DIR = path.join(__dirname, '../../localai-bin');

function _findBundledLocalAi() {
  try {
    const name = fs.readdirSync(LOCALAI_BIN_DIR).find((f) => /^local-ai.*\.exe$/i.test(f));
    return name ? path.join(LOCALAI_BIN_DIR, name) : null;
  } catch { return null; }
}

function getLocalAiExePath() {
  const saved = _readSettings().localAiExePath;
  return _hasExtension(saved, '.exe') && !isNetworkPath(saved) ? relocateEnginePath(saved.trim(), 'localai') : _findBundledLocalAi();
}

function setLocalAiExePath(exePath) {
  if (!_hasExtension(exePath, '.exe') || !path.isAbsolute(exePath.trim()) || isNetworkPath(exePath)) {
    throw new Error('La ruta de LocalAI debe ser absoluta y terminar en .exe');
  }
  _writeSettings({ localAiExePath: exePath.trim() });
  return exePath.trim();
}

function clearLocalAiExePath() {
  _writeSettings({ localAiExePath: null });
}

function getLocalAiPort() {
  const saved = _readSettings().localAiPort;
  return _isValidPort(saved) ? saved : DEFAULT_LOCALAI_PORT;
}

function setLocalAiPort(port) {
  if (!_isValidPort(port)) {
    throw new Error('El puerto de LocalAI debe ser un entero entre 1024 y 65535');
  }
  _writeSettings({ localAiPort: port });
  return port;
}

// NOTA: getLogQuestionText/setLogQuestionText/getLogResponseText/
// setLogResponseText vivieron acá como switch GLOBAL — se eliminaron y se
// reemplazaron por consentimiento POR USUARIO: un único campo
// `allowPersonalDataLog` en users.json (ver auth.service.js's
// `getUserLogConsent`/`setUserLogConsent`), gestionado desde Servicios →
// Búsqueda web, junto al selector de usuario, en vez de Preferencias. Ver
// DECISIONS.md → "Trace de ejecución por request — consentimiento de log por
// usuario".

function setModelsDirSetting(dir, previous) {
  _writeSettings({ modelsDir: dir || undefined, modelsDirPrevious: previous });
}

function setModelLocation(modelId, dir) {
  const next = { ...(_readSettings().modelLocations || {}) };
  if (dir) next[modelId] = dir;
  else delete next[modelId];
  _writeSettings({ modelLocations: Object.keys(next).length ? next : undefined });
}

function clearModelsDirPrevious() {
  _writeSettings({ modelsDirPrevious: undefined });
}

function getServerMode() {
  return _readSettings().serverMode === true;
}

function setServerMode(enabled) {
  _writeSettings({ serverMode: enabled === true });
}

function getTlsMode() {
  return _readSettings().tlsMode === true;
}

function setTlsMode(enabled) {
  _writeSettings({ tlsMode: enabled === true });
}

const SESSION_HOURS_DEFAULT = 2;
const SESSION_HOURS_MAX = 720;

function getSessionHours() {
  const hours = _readSettings().sessionHours;
  return Number.isInteger(hours) && hours >= 0 && hours <= SESSION_HOURS_MAX ? hours : SESSION_HOURS_DEFAULT;
}

function setSessionHours(hours) {
  _writeSettings({ sessionHours: hours });
}

module.exports = {
  getTlsMode,
  setTlsMode,
  getSessionHours,
  setSessionHours,
  SESSION_HOURS_MAX,
  setModelsDirSetting,
  setModelLocation,
  clearModelsDirPrevious,
  getServerMode,
  setServerMode,
  VALID_PROFILES,
  applyInstallChoice,
  shouldDownloadDefaultModel,
  skipsRecommendedProfile,
  getHardwareProfile,
  getLegacyHardwareProfile,
  getHardwareProfileSource,
  setHardwareProfile,
  hasHardwareProfileSet,
  VALID_TRANSCRIPTION_PROVIDERS,
  getTranscriptionProviderId,
  setTranscriptionProviderId,
  getNemoSpeechExePath,
  setNemoSpeechExePath,
  getNemoSpeechModelPath,
  setNemoSpeechModelPath,
  DEFAULT_LOCALAI_PORT,
  getLocalAiExePath,
  setLocalAiExePath,
  clearLocalAiExePath,
  getLocalAiPort,
  setLocalAiPort
};
