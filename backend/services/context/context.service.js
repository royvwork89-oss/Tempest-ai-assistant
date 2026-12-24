// backend/services/context/context.service.js
const fs = require('fs');
const path = require('path');
const { assemble } = require('./assembler');
const { DATA_DIR } = require('../../config/appPaths');
const { DEFAULTS: LINKED_FOLDER_DEFAULTS } = require('./linked-folder.service');
const { MAX_FRAGMENTS_PER_FILE, matchesFiles } = require('./file.selector');
const uploadProvider = require('./providers/upload.provider');
const linkedFolderProvider = require('./providers/linked-folder.provider');
const { TARGET_CHUNK_CHARS } = require('../chatdocs/chat-docs.retriever');
const { tokensToProvisionalChars } = require('../chatdocs/chat-docs.service');
const { getDocFragmentTokens } = require('../localai/token.profiles');
const { getHardwareProfile } = require('../settings.service');

const LEGACY_MAX_FILE_SIZE = 5242880;

function getProjectDataPath(projectId, userId = 'local-user') {
  return path.join(DATA_DIR, 'users', userId, 'projects', projectId);
}

function getIndexPath(projectId, userId = 'local-user') {
  return path.join(getProjectDataPath(projectId, userId), 'context', 'index.json');
}

function getSettingsPath(projectId, userId = 'local-user') {
  return path.join(getProjectDataPath(projectId, userId), 'projectSettings.json');
}

function loadIndex(projectId, userId = 'local-user') {
  const p = getIndexPath(projectId, userId);
  if (!fs.existsSync(p)) return { version: 1, items: [] };
  return JSON.parse(fs.readFileSync(p, 'utf-8'));
}

function saveIndex(projectId, index, userId = 'local-user') {
  if (!fs.existsSync(getProjectDataPath(projectId, userId))) return;
  const p = getIndexPath(projectId, userId);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(index, null, 2));
}

function loadSettings(projectId, userId = 'local-user') {
  const p = getSettingsPath(projectId, userId);
  if (!fs.existsSync(p)) return getDefaultSettings();
  const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
  // Proyectos creados antes de agregar linkedFolder no lo tienen en disco — fallback in-memory,
  // no se persiste hasta el primer refresh/update real.
  if (!parsed.linkedFolder) parsed.linkedFolder = getDefaultSettings().linkedFolder;
  if (parsed.linkedFolder.maxFileSize === LEGACY_MAX_FILE_SIZE) parsed.linkedFolder.maxFileSize = LINKED_FOLDER_DEFAULTS.maxFileSize;
  return parsed;
}

function getDefaultSettings() {
  return {
    version: 1,
    prompts: { projectPromptText: '' },
    preferences: {
      defaultModel: 'auto',
      defaultMode: 'auto'
    },
    contextRules: {
      maxFilesPerRequest: 6,
      maxCharsTotal: 18000,
      defaultPolicy: 'always+mentioned',
      mentionMatch: 'name+relPath',
      ignoreGlobs: [
        '**/node_modules/**',
        '**/.git/**',
        '**/dist/**',
        '**/build/**',
        '**/search-config.json',
        '**/*.env',
        '**/.env*',
        '**/secrets*',
        '**/credentials*',
      ],
      maxFileSizeBytes: 10485760,
      maxTotalFilesIndexed: 200,
    },
    fs: { enabled: false, roots: [] },
    linkedFolder: {
      path: '',
      enabled: false,
      scanMode: 'deep',        // 'shallow' (maxDepth=1) | 'deep' (maxDepth=6) — solo preset de UI
      maxDepth: 6,
      maxFiles: 200,
      maxFileSize: LINKED_FOLDER_DEFAULTS.maxFileSize,
      ignoreGlobs: [
        '**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**',
        '**/*.env', '**/.env*', '**/secrets*', '**/credentials*',
      ],
      lastIndexed: null,
      contentHash: null,
      totalFiles: 0,
      totalSizeBytes: 0,
      status: 'idle',          // 'idle' | 'ok' | 'error'
      lastError: null,
    },
  };
}

function getFilesMaxChars() {
  const tokens = getDocFragmentTokens(getHardwareProfile());
  return tokens ? tokensToProvisionalChars(tokens) : null;
}

function isProjectFile(item) {
  return item.enabled !== false && (item.source === 'upload' || item.source === 'linked-folder');
}

function estimateFilesChars(items) {
  const perFile = MAX_FRAGMENTS_PER_FILE * TARGET_CHUNK_CHARS;
  const total = items.filter(isProjectFile).reduce((sum, i) => sum + Math.min(i.charCount || i.sizeBytes || 0, perFile), 0);
  return Math.min(total, getFilesMaxChars() ?? total);
}

async function projectFilesMatch(projectId, userId, question) {
  const { items } = loadIndex(projectId, userId);
  const projectDataPath = getProjectDataPath(projectId, userId);
  const blocks = [
    ...await uploadProvider.provide({ items, projectDataPath }),
    ...await linkedFolderProvider.provide({ items, projectDataPath }),
  ];
  return matchesFiles(blocks, question);
}

/** Llamado desde buildSystemPrompt — devuelve string con el bloque de contexto */
async function getProjectContext({ projectId, userMessage, question = userMessage, userId = 'local-user', dynamicMaxChars = null, meta = null }) {
  if (!projectId || projectId === 'general') return '';

  console.log('[getProjectContext] inicio — projectId:', projectId, '| dynamicMaxChars:', dynamicMaxChars);
  const settings = loadSettings(projectId, userId);
  const index = loadIndex(projectId, userId);
  const projectDataPath = getProjectDataPath(projectId, userId);
  console.log('[getProjectContext] items en index:', index.items.length);

  const { text: result, report } = await assemble({
    items: index.items,
    projectDataPath,
    settings,
    userMessage,
    question,
    dynamicMaxChars,
    filesMaxChars: getFilesMaxChars(),
  });
  if (meta) meta.contextFiles = report;
  console.log('[getProjectContext] assemble completado, chars:', result.length);
  return result;
}

/** Inicializa archivos del proyecto al crearlo */
function initProject(projectId, userId = 'local-user') {
  const projectDataPath = getProjectDataPath(projectId, userId);
  const contextDir = path.join(projectDataPath, 'context', 'files');
  fs.mkdirSync(contextDir, { recursive: true });

  const settingsPath = getSettingsPath(projectId, userId);
  if (!fs.existsSync(settingsPath)) {
    fs.writeFileSync(settingsPath, JSON.stringify(getDefaultSettings(), null, 2));
  }

  const indexPath = getIndexPath(projectId, userId);
  if (!fs.existsSync(indexPath)) {
    fs.writeFileSync(indexPath, JSON.stringify({ version: 1, items: [] }, null, 2));
  }
}

module.exports = { getProjectContext, isProjectFile, estimateFilesChars, projectFilesMatch, loadIndex, saveIndex, loadSettings, initProject, getProjectDataPath };