const fs = require('fs');
const path = require('path');
const { DATA_DIR, OUTPUTS_DIR } = require('../config/appPaths');
const { isSafeSegment, isReservedProject } = require('../utils/pathSegment');
const fileOwner = require('./fileOwner.service');

const DEFAULT_USER_ID = 'local-user';
const DEFAULT_PROJECT_ID = 'tempest';
const DEFAULT_CHAT_ID = 'default';

const MAX_WORKING_MEMORY = 12;

const dataPath = DATA_DIR;
const usersPath = path.join(dataPath, 'users');

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function readJson(filePath, fallback, onUnreadable) {
  if (!fs.existsSync(filePath)) {
    writeJson(filePath, fallback);
    return fallback;
  }

  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
    throw new SyntaxError('estructura no válida');
  } catch (error) {
    console.error(`Error al leer JSON: ${filePath}`, error.code || error.name);
    return onUnreadable(filePath, fallback, error);
  }
}

function setAside(filePath, fallback, error) {
  if (error.code) throw error;
  fs.renameSync(filePath, `${filePath}.danado-${Date.now()}`);
  return fallback;
}

function rejectDamagedChat() {
  throw Object.assign(
    new Error('El archivo de este chat está dañado o no se puede leer. No se modificó.'),
    { code: 'CHAT_DAMAGED' }
  );
}

function writeJson(filePath, data) {
  const temp = `${filePath}.tmp`;
  try {
    ensureDir(path.dirname(filePath));
    fs.writeFileSync(temp, JSON.stringify(data, null, 2), 'utf-8');
    try {
      fs.renameSync(temp, filePath);
    } catch {
      fs.copyFileSync(temp, filePath);
      fs.unlinkSync(temp);
    }
  } catch (error) {
    console.error(`Error al guardar JSON: ${filePath}`, error);
  }
}

function getPaths(options = {}) {
  const userId = options.userId || DEFAULT_USER_ID;
  const projectId = options.projectId || DEFAULT_PROJECT_ID;
  const chatId = options.chatId || DEFAULT_CHAT_ID;

  if (!isSafeSegment(projectId) || !isSafeSegment(chatId)) {
    throw new Error('Identificador no válido');
  }

  const userPath = path.join(usersPath, userId);
  const projectPath = path.join(userPath, 'projects', projectId);
  const chatsPath = path.join(projectPath, 'chats');

  return {
    userId,
    projectId,
    chatId,
    userPath,
    projectPath,
    projectDir: projectPath,
    projectsDir: path.join(userPath, 'projects'),
    chatsPath,
    chatsDir: chatsPath,
    profileFile: path.join(userPath, 'profile.json'),
    projectMemoryFile: path.join(projectPath, 'projectMemory.json'),
    chatFile: path.join(chatsPath, `${chatId}.json`)
  };
}

function getInitialProfile() {
  return {
    name: '',
    previousNames: [],
    birthPlace: '',
    nationality: '',
    likes: [],
    goals: [],
    preferences: [],
    currentProject: ''
  };
}

function getInitialProjectMemory() {
  return {
    projectId: DEFAULT_PROJECT_ID,
    name: 'Tempest',
    facts: [],
    goals: [],
    currentTasks: [],
    decisions: [],
    summary: ''
  };
}

function getInitialChatMemory() {
  return {
    chatId: DEFAULT_CHAT_ID,
    title: 'Nuevo chat',
    chatHistory: [],
    workingMemory: []
  };
}

function normalizeText(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function capitalizeText(value) {
  const clean = normalizeText(value).toLowerCase();

  return clean.replace(/(^|[^\p{L}\p{N}_])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase());
}

function profileKey(value) {
  const plain = String(value ?? '').toLowerCase().normalize('NFD')
    .replace(/(n)\u0303|[\u0300-\u036f]/g, (_, n) => (n ? 'ñ' : ''))
    .replace(/\s+/g, ' ').trim();
  const bare = plain
    .replace(/^["'«“¡¿\s]+|["'»”.,;:!?\s]+$/g, '')
    .replace(/^(?:el|la|los|las) (?=\S)/, '');
  return bare || plain;
}

function addUnique(array, value) {
  const cleanValue = normalizeText(value);

  if (!cleanValue) return array;

  const key = profileKey(cleanValue);
  const exists = array.some(item => profileKey(item) === key);

  if (!exists) {
    array.push(cleanValue);
  }

  return array;
}

function loadProfile(options = {}) {
  const paths = getPaths(options);
  return readJson(paths.profileFile, getInitialProfile(), setAside);
}

function saveProfile(profile, options = {}) {
  const paths = getPaths(options);
  writeJson(paths.profileFile, profile);
  return profile;
}

function loadProjectMemory(options = {}) {
  const paths = getPaths(options);
  if (options.mustExist && !fs.existsSync(paths.projectDir)) return getInitialProjectMemory();
  return readJson(paths.projectMemoryFile, getInitialProjectMemory(), setAside);
}

function saveProjectMemory(projectMemory, options = {}) {
  const paths = getPaths(options);
  if (options.mustExist && !fs.existsSync(paths.projectDir)) return projectMemory;
  writeJson(paths.projectMemoryFile, projectMemory);
  return projectMemory;
}

function loadChatMemory(options = {}) {
  const paths = getPaths(options);
  const initial = { ...getInitialChatMemory(), chatId: paths.chatId };
  if (options.mustExist && !fs.existsSync(paths.chatFile)) return initial;
  return readJson(paths.chatFile, initial, rejectDamagedChat);
}

function saveChatMemory(chatMemory, options = {}) {
  const paths = getPaths(options);
  if (options.mustExist && !fs.existsSync(paths.chatFile)) return chatMemory;
  writeJson(paths.chatFile, chatMemory);
  return chatMemory;
}

function addChatHistoryMessage(role, content, options = {}, extra = {}) {
  const chatMemory = loadChatMemory(options);

  chatMemory.chatHistory = Array.isArray(chatMemory.chatHistory)
    ? chatMemory.chatHistory
    : [];

  chatMemory.chatHistory.push({
    ...extra,
    role,
    content,
    timestamp: extra.timestamp || new Date().toISOString()
  });

  saveChatMemory(chatMemory, options);
}

function setMessageUsage(options, role, timestamp, usage) {
  const chatMemory = loadChatMemory(options);
  const history = Array.isArray(chatMemory.chatHistory) ? chatMemory.chatHistory : [];
  const message = [...history].reverse().find((m) => m.role === role && m.timestamp === timestamp);
  if (!message) return;
  message.usage = usage;
  saveChatMemory(chatMemory, options);
}

function getChatHistory(options = {}) {
  const chatMemory = loadChatMemory(options);

  return Array.isArray(chatMemory.chatHistory)
    ? chatMemory.chatHistory
    : [];
}

function clearChatHistory(options = {}) {
  const chatMemory = loadChatMemory(options);

  chatMemory.chatHistory = [];
  saveChatMemory(chatMemory, options);
}

function loadMemory(options = {}) {
  return {
    profile: loadProfile(options),
    projectMemory: loadProjectMemory(options),
    chatMemory: loadChatMemory(options)
  };
}

function saveMemory(memory, options = {}) {
  if (memory.profile) saveProfile(memory.profile, options);
  if (memory.projectMemory) saveProjectMemory(memory.projectMemory, options);
  if (memory.chatMemory) saveChatMemory(memory.chatMemory, options);

  return loadMemory(options);
}

function isImportantMessage(content) {
  const text = content.toLowerCase();

  // No guardar preguntas como memoria
  if (text.includes('?') || text.includes('¿')) return false;

  return (
    text.includes('me llamo') ||
    text.includes('mi nombre') ||
    text.includes('soy de') ||
    text.includes('nací en') ||
    text.includes('naci en') ||
    text.includes('mi nacionalidad es') ||
    (text.includes('tengo') && text.includes('años')) ||
    text.includes('me gusta') ||
    text.includes('quiero aprender') ||
    text.includes('quiero') ||
    text.includes('estoy trabajando en') ||
    text.includes('trabajo en') ||
    text.includes('prefiero')
  );
}

function isGarbage(text) {
  const cleanText = text.toLowerCase();

  return (
    cleanText.includes('://') ||
    cleanText.length < 5 ||
    cleanText.trim() === '//' ||
    cleanText.includes('<|')
  );
}

function addMessage(role, content, options = {}) {
  const chatMemory = loadChatMemory(options);

  // 🧠 SOLO guardar mensajes importantes del usuario
  if (role === 'user') {
    if (!isImportantMessage(content)) return;

    chatMemory.workingMemory.push({
      role,
      content,
      timestamp: new Date().toISOString()
    });
  }

  // ❌ NO guardar respuestas del assistant
  // Evita que el modelo contamine la memoria con cosas inventadas.

  if (chatMemory.workingMemory.length > MAX_WORKING_MEMORY) {
    chatMemory.workingMemory =
      chatMemory.workingMemory.slice(-MAX_WORKING_MEMORY);
  }

  saveChatMemory(chatMemory, options);
}

function getWorkingMemory(options = {}) {
  return loadChatMemory(options).workingMemory;
}

function clearWorkingMemory(options = {}) {
  const chatMemory = loadChatMemory(options);
  chatMemory.workingMemory = [];
  saveChatMemory(chatMemory, options);
}

function updateProfile(newData, options = {}) {
  const profile = loadProfile(options);

  const updatedProfile = {
    ...profile,
    ...newData
  };

  return saveProfile(updatedProfile, options);
}

function updateProjectMemory(newData, options = {}) {
  const projectMemory = loadProjectMemory(options);

  const updatedProjectMemory = {
    ...projectMemory,
    ...newData
  };

  return saveProjectMemory(updatedProjectMemory, options);
}

function updateSummary(newSummary, options = {}) {
  const projectMemory = loadProjectMemory(options);
  projectMemory.summary = newSummary;
  saveProjectMemory(projectMemory, options);
  return projectMemory.summary;
}

function getFullMemory(options = {}) {
  const memory = loadMemory(options);

  return {
    profile: memory.profile,
    projectMemory: memory.projectMemory,
    chatMemory: memory.chatMemory,

    // Compatibilidad temporal con tu localai.service.js actual
    workingMemory: memory.chatMemory.workingMemory,
    summary: memory.projectMemory.summary || ''
  };
}

function getUserData(options = {}) {
  return loadProfile(options);
}

function getHistory(options = {}) {
  const chatMemory = loadChatMemory(options);

  return chatMemory.workingMemory.map(msg => ({
    role: msg.role,
    content: msg.content
  }));
}

function isTestOrExampleMessage(text) {
  const lowerText = text.toLowerCase();

  return (
    lowerText.includes('ejemplo') ||
    lowerText.includes('por ejemplo') ||
    lowerText.includes('supongamos') ||
    lowerText.includes('imagina que') ||
    lowerText.includes('para pruebas') ||
    lowerText.includes('de prueba') ||
    lowerText.includes('usa el nombre') ||
    lowerText.includes('ponle el nombre')
  );
}

function detectUserData(message, options = {}) {
  const text = normalizeText(message);

  if (!text || isTestOrExampleMessage(text)) {
    return;
  }

  const profile = loadProfile(options);
  const projectMemory = loadProjectMemory(options);

  const dislikePatterns = [
    /no me gustan?\s+(.+)/i,
    /ya no me gustan?\s+(.+)/i,
    /no es cierto que me gustan?\s+(.+)/i
  ];

  for (const pattern of dislikePatterns) {
    const match = text.match(pattern);

    if (match && match[1]) {
      const key = profileKey(match[1]);

      profile.likes = Array.isArray(profile.likes) ? profile.likes : [];

      profile.likes = profile.likes.filter(item => profileKey(item) !== key);

      saveProfile(profile, options);
      return;
    }
  }

  const namePatterns = [
    /me llamo\s+([a-záéíóúñ]+)/i,
    /mi nombre es\s+([a-záéíóúñ]+)/i
  ];

  const birthPlacePatterns = [
    /nac[ií]\s+en\s+([a-záéíóúñ\s]+)/i,
    /soy\s+de\s+([a-záéíóúñ\s]+)/i
  ];

  const nationalityPatterns = [
    /mi nacionalidad es\s+([a-záéíóúñ\s]+)/i,
    /soy\s+(mexicano|mexicana|español|española|argentino|argentina|colombiano|colombiana|chileno|chilena|peruano|peruana)/i
  ];

  const likePatterns = [
    /me gusta\s+(?!que respondas\b)(.+)/i,
    /me gustan\s+(.+)/i
  ];

  const goalPatterns = [
    /quiero aprender\s+(.+)/i,
    /quiero\s+(.+)/i,
    /mi objetivo es\s+(.+)/i
  ];

  const preferencePatterns = [
    /prefiero\s+(.+)/i,
    /me gusta que respondas\s+(.+)/i
  ];

  const currentProjectPatterns = [
    /estoy trabajando en\s+(.+)/i,
    /trabajo en\s+(.+)/i,
    /mi proyecto actual es\s+(.+)/i
  ];

  for (const pattern of namePatterns) {
    const match = text.match(pattern);

    if (match && match[1]) {
      const extractedName = capitalizeText(match[1]);

      if (profile.name && profileKey(profile.name) !== profileKey(extractedName)) {
        profile.previousNames = Array.isArray(profile.previousNames)
          ? profile.previousNames
          : [];

        addUnique(profile.previousNames, profile.name);
      }

      profile.name = extractedName;
      break;
    }
  }

  for (const pattern of birthPlacePatterns) {
    const match = text.match(pattern);

    if (match && match[1]) {
      profile.birthPlace = capitalizeText(match[1]);
      break;
    }
  }

  for (const pattern of nationalityPatterns) {
    const match = text.match(pattern);

    if (match && match[1]) {
      profile.nationality = capitalizeText(match[1]);
      break;
    }
  }

  for (const pattern of likePatterns) {
    const match = text.match(pattern);

    if (match && match[1]) {
      profile.likes = Array.isArray(profile.likes) ? profile.likes : [];
      addUnique(profile.likes, match[1]);
      break;
    }
  }

  for (const pattern of goalPatterns) {
    const match = text.match(pattern);

    if (match && match[1]) {
      profile.goals = Array.isArray(profile.goals) ? profile.goals : [];
      addUnique(profile.goals, match[1]);
      break;
    }
  }

  for (const pattern of preferencePatterns) {
    const match = text.match(pattern);

    if (match && match[1]) {
      profile.preferences = Array.isArray(profile.preferences)
        ? profile.preferences
        : [];

      addUnique(profile.preferences, match[1]);
      break;
    }
  }

  for (const pattern of currentProjectPatterns) {
    const match = text.match(pattern);

    if (match && match[1]) {
      profile.currentProject = normalizeText(match[1]);

      projectMemory.currentTasks = Array.isArray(projectMemory.currentTasks)
        ? projectMemory.currentTasks
        : [];

      addUnique(projectMemory.currentTasks, match[1]);
      break;
    }
  }

  saveProfile(profile, options);
  saveProjectMemory(projectMemory, options);
}

function chatActivityDate(chatMemory, options) {
  const history = Array.isArray(chatMemory?.chatHistory) ? chatMemory.chatHistory : [];
  const stamp = Date.parse(history[history.length - 1]?.timestamp);
  if (!Number.isNaN(stamp)) return stamp;
  try {
    return fs.statSync(getPaths(options).chatFile).mtimeMs;
  } catch {
    return 0;
  }
}

function listChats(options = {}) {
  const paths = getPaths(options);
  const fs = require('fs');

  if (!fs.existsSync(paths.chatsDir)) return [];

  return fs.readdirSync(paths.chatsDir)
    .filter(file => file.endsWith('.json'))
    .map(file => {
      const chatId = file.replace('.json', '');
      try {
        const chatMemory = loadChatMemory({ ...options, chatId });
        return { chatId, title: chatMemory.title || chatId, lastMessageAt: chatActivityDate(chatMemory, { ...options, chatId }) };
      } catch (error) {
        if (error.code !== 'CHAT_DAMAGED') throw error;
        return { chatId, title: `${chatId} (archivo dañado)`, damaged: true, lastMessageAt: chatActivityDate(null, { ...options, chatId }) };
      }
    });
}

function nameTaken(message) {
  return Object.assign(new Error(message), { code: 'NAME_TAKEN' });
}

function assertNotReserved(...projectIds) {
  if (projectIds.some(isReservedProject)) {
    throw nameTaken('«General» es el espacio de los chats sin proyecto. Usa otro nombre.');
  }
}

function createChat(chatId, options = {}) {
  const newOptions = { ...options, chatId };
  if (chatExists(newOptions)) throw nameTaken('Ya existe un chat con ese nombre');
  const chatMemory = getInitialChatMemory();

  chatMemory.chatId = chatId;
  chatMemory.title = chatId; // título inicial = chatId hasta que autoRename lo actualice

  saveChatMemory(chatMemory, newOptions);

  return chatId;
}

/**
 * Extrae URLs de archivos generados (transcripciones, documentos) del historial
 * de un chat, para poder borrarlos físicamente cuando el chat se elimina.
 * Detecta el patrón guardado por transcription.js: [Ver documento](url)
 */
function extractGeneratedFileUrls(chatHistory) {
  const urls = [];
  const urlRegex = /\[Ver documento\]\((https?:\/\/[^\s)]+)\)/g;

  for (const msg of chatHistory) {
    if (msg.role !== 'assistant') continue;
    let match;
    while ((match = urlRegex.exec(msg.content || '')) !== null) {
      urls.push(match[1]);
    }
  }

  return urls;
}

/**
 * Convierte una URL pública (http://localhost:3005/outputs/...) a ruta de disco real.
 */
function publicUrlToFilePath(url, userId) {
  const marker = '/outputs/';
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  let served;
  try {
    served = decodeURIComponent(url.slice(idx).split('?')[0]);
  } catch {
    return null;
  }
  const key = fileOwner.resolveServed(served);
  if (!key || !key.startsWith('transcriptions/') || fileOwner.ownerOf(key) !== userId) return null;
  return path.join(OUTPUTS_DIR, served.slice(marker.length));
}

// ¿Existe el archivo del chat? readJson() lo CREA si falta, así que un
// guardado tardío (la respuesta de una generación en curso cuando el usuario
// borró el chat) lo recreaba. Quien guarda después de un await lo consulta
// antes. Ver DECISIONS.md → documentos del chat.
function chatExists(options = {}) {
  return fs.existsSync(getPaths(options).chatFile);
}

// Ubicación de los documentos persistentes de un chat (chat-docs.store.js).
function getChatDocsDirInfo(options = {}) {
  const paths = getPaths(options);
  return { projectDir: paths.projectDir, chatId: paths.chatId };
}

function deleteChat(chatId, options = {}) {
  const paths = getPaths({ ...options, chatId });
  const fs = require('fs');

  // Los documentos del chat se borran SIEMPRE, aunque el JSON del chat ya no
  // exista (borrado doble, o chat que nunca llegó a guardarse).
  try {
    require('./chatdocs/chat-docs.store').removeAllForChat({ projectDir: paths.projectDir, chatId: paths.chatId });
  } catch (err) {
    console.error('[deleteChat] Error al borrar los documentos del chat:', err.message);
  }

  // Antes de borrar el JSON del chat, borrar los archivos generados que referencia
  if (fs.existsSync(paths.chatFile)) {
    try {
      const chatMemory = loadChatMemory({ ...options, chatId });
      const history = Array.isArray(chatMemory.chatHistory) ? chatMemory.chatHistory : [];
      const fileUrls = extractGeneratedFileUrls(history);

      for (const url of fileUrls) {
        const filePath = publicUrlToFilePath(url, paths.userId);
        if (filePath && fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      }
    } catch (err) {
      console.error('[deleteChat] Error al limpiar archivos generados:', err.message);
      // No bloquea el borrado del chat aunque falle la limpieza de archivos
    }

    fs.unlinkSync(paths.chatFile);
  }
}

function listProjects(options = {}) {
  const paths = getPaths(options);
  const fs = require('fs');

  const projectsDir = paths.projectsDir;

  if (!fs.existsSync(projectsDir)) return [];

  return fs.readdirSync(projectsDir);
}

function createProject(projectId, options = {}) {
  assertNotReserved(projectId);
  const paths = getPaths({ ...options, projectId });
  const fs = require('fs');

  if (fs.existsSync(paths.projectDir)) throw nameTaken('Ya existe un proyecto con ese nombre');
  fs.mkdirSync(paths.projectDir, { recursive: true });

  // crear memoria del proyecto
  writeJson(paths.projectMemoryFile, {
    ...getInitialProjectMemory(),
    projectId,
    name: projectId
  });

  // crear primer chat automáticamente
  createChat('default', { ...options, projectId });

  return projectId;
}

function deleteProject(projectId, options = {}) {
  assertNotReserved(projectId);
  const paths = getPaths({ ...options, projectId });
  const fs = require('fs');

  if (fs.existsSync(paths.projectDir)) {
    fs.rmSync(paths.projectDir, { recursive: true, force: true });
  }
}

function renameChat(chatId, newTitle, options = {}) {
  const paths = getPaths({ ...options, chatId });

  if (!fs.existsSync(paths.chatFile)) {
    throw new Error('El chat no existe');
  }

  // chatId es inmutable — solo se actualiza el título visible dentro del JSON.
  // El archivo en disco sigue llamándose {chatId}.json para siempre.
  const chatMemory = loadChatMemory({ ...options, chatId });
  chatMemory.title = newTitle;
  saveChatMemory(chatMemory, { ...options, chatId });

  return chatId;
}

function renameProject(oldProjectId, newProjectId, options = {}) {
  assertNotReserved(oldProjectId, newProjectId);
  const oldPaths = getPaths({ ...options, projectId: oldProjectId });
  const newPaths = getPaths({ ...options, projectId: newProjectId });

  if (!fs.existsSync(oldPaths.projectDir)) {
    throw new Error('El proyecto no existe');
  }

  if (fs.existsSync(newPaths.projectDir)
    && fs.realpathSync.native(oldPaths.projectDir) !== fs.realpathSync.native(newPaths.projectDir)) {
    throw nameTaken('Ya existe un proyecto con ese nombre');
  }

  ensureDir(path.dirname(newPaths.projectDir));
  fs.renameSync(oldPaths.projectDir, newPaths.projectDir);

  const projectMemory = loadProjectMemory({ ...options, projectId: newProjectId });
  projectMemory.projectId = newProjectId;
  projectMemory.name = newProjectId;
  saveProjectMemory(projectMemory, { ...options, projectId: newProjectId });

  return newProjectId;
}

module.exports = {
  DEFAULT_USER_ID,
  DEFAULT_PROJECT_ID,
  DEFAULT_CHAT_ID,

  loadMemory,
  saveMemory,

  loadProfile,
  saveProfile,
  loadProjectMemory,
  saveProjectMemory,
  loadChatMemory,
  saveChatMemory,

  addMessage,
  getWorkingMemory,
  updateProfile,
  updateProjectMemory,
  updateSummary,
  clearWorkingMemory,
  getFullMemory,
  detectUserData,
  getUserData,
  getHistory,
  addChatHistoryMessage,
  setMessageUsage,
  getChatHistory,
  clearChatHistory,
  listChats,
  createChat,
  deleteChat,
  listProjects,
  createProject,
  deleteProject,
  renameChat,
  renameProject,

  // Exportado para exportProject()/importProject() en chat.controller.js, que
  // necesitan la ruta física de la carpeta de un proyecto para copiarla entera.
  // Es el único consumidor externo: el resto de la app usa las funciones de
  // arriba y no debería armar rutas a mano.
  getPaths,
  chatExists,
  getChatDocsDirInfo,
  profileKey

};