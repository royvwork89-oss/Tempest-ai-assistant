// backend/services/context/context.service.js
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { assemble } = require('./assembler');
const { DATA_DIR } = require('../../config/appPaths');
const linkedFolderService = require('./linked-folder.service');
const { DEFAULTS: LINKED_FOLDER_DEFAULTS } = linkedFolderService;
const { MAX_FRAGMENTS_PER_FILE, matchesFiles, SMALL_PROJECT_CHARS } = require('./file.selector');
const folderMap = require('./folder.map');
const folderIndex = require('./folder.index');
const folderIndexer = require('./folder.indexer');
const notFound = require('./not.found');
const { isOn } = require('../../utils/experiments');
const { dropQuietVerbs } = require('../../utils/quiet.verbs');
const { loadLinkedFolderManifest } = require('./linked-folder.service');
const MAX_USER_LIST_CHARS = 20000;
const uploadProvider = require('./providers/upload.provider');
const linkedFolderProvider = require('./providers/linked-folder.provider');
const { wantsWhole } = require('./outline');
const { TARGET_CHUNK_CHARS, withPreviousQuestion } = require('../chatdocs/chat-docs.retriever');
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
  if (!parsed.linkedFolders) {
    parsed.linkedFolders = [];
    if (parsed.linkedFolder?.path) migrateLinkedFolder(projectId, userId, parsed);
  }
  delete parsed.linkedFolder;
  return parsed;
}

function migrateLinkedFolder(projectId, userId, settings) {
  const old = settings.linkedFolder;
  const folder = {
    id: crypto.createHash('md5').update(old.path).digest('hex').slice(0, 12),
    path: old.path,
    label: linkedFolderService.uniqueLabel(old.path, []),
    status: old.status || 'ok',
    lastError: old.lastError || null,
    lastIndexed: old.lastIndexed || null,
    totalFiles: old.totalFiles || 0,
    totalSizeBytes: old.totalSizeBytes || 0,
    truncated: !!old.truncated,
  };
  if (old.maxFileSize && old.maxFileSize !== LEGACY_MAX_FILE_SIZE && old.maxFileSize !== LINKED_FOLDER_DEFAULTS.maxFileSize) folder.maxFileSize = old.maxFileSize;
  if (old.maxDepth && old.maxDepth !== LINKED_FOLDER_DEFAULTS.maxDepth) folder.maxDepth = old.maxDepth;
  if (old.ignoreGlobs && JSON.stringify(old.ignoreGlobs) !== JSON.stringify(LINKED_FOLDER_DEFAULTS.ignoreGlobs)) folder.ignoreGlobs = old.ignoreGlobs;

  const manifest = linkedFolderService.migrateManifest(getProjectDataPath(projectId, userId), folder);
  const index = loadIndex(projectId, userId);
  for (const item of index.items.filter((i) => i.source === 'linked-folder')) {
    const key = `${folder.label}/${item.relPath}`;
    if (manifest?.files?.[key]) item.relPath = key;
    item.enabled = true;
    item.alwaysInclude = false;
  }
  saveIndex(projectId, index, userId);

  settings.linkedFolders = [folder];
  delete settings.linkedFolder;
  fs.writeFileSync(getSettingsPath(projectId, userId), JSON.stringify(settings, null, 2));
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
    linkedFolders: [],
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

async function projectFileList(projectId, userId, question) {
  if (!projectId || projectId === 'general') return null;
  const { items } = loadIndex(projectId, userId);
  const projectDataPath = getProjectDataPath(projectId, userId);
  const blocks = [
    ...await uploadProvider.provide({ items, projectDataPath }),
    ...await linkedFolderProvider.provide({ items, projectDataPath }),
  ];
  const entries = blocks.map((b) => ({
    relPath: b.relPath || b.name,
    description: b.description ?? folderMap.describe({ ext: path.extname(b.relPath || b.name), content: b.content }),
  }));
  const listed = entries.length > 0 ? folderMap.inventory(question, entries) : null;
  if (!listed) return null;
  const cut = loadLinkedFolderManifest(projectDataPath)?.truncated
    ? '\n\nLa carpeta tiene más de lo que leo: quedaron archivos fuera (límite de 500 archivos por carpeta y 2000 por proyecto, 6 niveles de subcarpetas o tamaño).'
    : '';
  return { count: listed.length, text: folderMap.render(listed, MAX_USER_LIST_CHARS, { forUser: true }) + cut };
}

async function projectNotFound(projectId, userId, question) {
  if (!projectId || projectId === 'general' || !notFound.isFactQuestion(question)) return null;
  const { items } = loadIndex(projectId, userId);
  if (items.some((i) => i.enabled !== false && !isProjectFile(i))) return null;
  const projectDataPath = getProjectDataPath(projectId, userId);
  const linkedBlocks = await linkedFolderProvider.provide({ items, projectDataPath });
  const blocks = [...await uploadProvider.provide({ items, projectDataPath }), ...linkedBlocks];
  if (blocks.length === 0 || blocks.some((b) => b.alwaysInclude)) return null;
  // Con pocos archivos o búsqueda por significado, el modelo recibe texto y puede relacionarlo.
  if (blocks.reduce((sum, b) => sum + b.content.length, 0) <= SMALL_PROJECT_CHARS) return null;
  if ((await folderIndex.rankFragments({ projectDataPath, blocks, question })).length > 0) return null;
  if (folderIndexer.isIndexing(projectDataPath)) return null;
  const words = notFound.factWords(question);
  if (!words || matchesFiles(blocks, words)) return null;
  if ((await folderIndex.preselect({ projectDataPath, blocks: linkedBlocks, question })).length > 0) return null;
  const truncated = !!loadLinkedFolderManifest(projectDataPath)?.truncated;
  return notFound.notice({ words: words.split(' '), truncated });
}

// Va pegado a la pregunta: el modelo chico hace más caso ahí que en el system prompt.
async function projectBlocks(projectId, userId, focus) {
  if (!projectId || projectId === 'general') return [];
  const items = scopeItems(loadIndex(projectId, userId).items, focus);
  if (items.some((i) => i.enabled !== false && !isProjectFile(i))) return [];
  const projectDataPath = getProjectDataPath(projectId, userId);
  return [
    ...await uploadProvider.provide({ items, projectDataPath }),
    ...await linkedFolderProvider.provide({ items, projectDataPath }),
  ];
}

async function projectQuestionHint(projectId, userId, question, focus = null) {
  const blocks = await projectBlocks(projectId, userId, focus);
  const sources = blocks.map((b) => `${b.relPath || b.name}\n${b.content}`).join('\n');
  const words = notFound.isFactQuestion(question) ? notFound.factWords(question) : null;
  if (blocks.length === 0 || !words) return { hint: '', absent: [], sources };
  const unmatched = words.split(' ').filter((word) => !matchesFiles(blocks, word));
  const absent = isOn('quietVerbs') ? dropQuietVerbs(unmatched, sources) : unmatched;
  // Si faltan casi todas, la pregunta usa otras palabras: ni aviso ni orden de rendirse.
  if (absent.length * 2 > words.split(' ').length) {
    return { hint: '(Contesta solo con lo que dicen los archivos del proyecto; pueden decirlo con otras palabras que las de la pregunta.)', absent: [], sources };
  }
  const missing = absent.length > 0 ? ` En los archivos no aparece: ${absent.map((w) => `"${w}"`).join(', ')}.` : '';
  const hint = `(Contesta solo con lo que dicen los archivos del proyecto.${missing} Si ahí no está el dato que pido, di que no lo encontraste; no lo deduzcas de otro dato.)`;
  return { hint, absent, sources };
}

const scopeItems = (items, focus) => (focus ? items.filter((i) => i.id === focus.itemId) : items);

const sinceChoice = (history, focus) => (focus ? history.filter((m) => m.focus === focus.token) : history);

/** Con qué texto se busca en los archivos del proyecto: una repregunta va siempre
 *  junto con la pregunta anterior. Solo para buscar; la pista y el modelo usan el mensaje. */
function projectSearchText({ question, history = [], focus = null }) {
  const previous = sinceChoice(history, focus).filter((m) => m.role === 'user').map((m) => m.content);
  const joined = withPreviousQuestion(question, previous);
  return wantsWhole(joined) || folderMap.inventory(joined, []) ? question : joined;
}

/** Devuelve el archivo elegido solo si sigue en el índice de ese usuario y proyecto y tiene texto. */
async function resolveFocus(projectId, userId, relPath, itemId) {
  if (!projectId || projectId === 'general' || typeof relPath !== 'string' || !relPath) return null;
  const matches = loadIndex(projectId, userId).items.filter((i) => isProjectFile(i) && (i.relPath || i.name) === relPath);
  const item = matches.find((i) => i.id === itemId) || (matches.length === 1 ? matches[0] : null);
  if (!item) return null;
  const projectDataPath = getProjectDataPath(projectId, userId);
  const blocks = [
    ...await uploadProvider.provide({ items: [item], projectDataPath }),
    ...await linkedFolderProvider.provide({ items: [item], projectDataPath }),
  ];
  return blocks.some((b) => b.content.trim()) ? { itemId: item.id, relPath } : null;
}

/** Llamado desde buildSystemPrompt — devuelve string con el bloque de contexto */
async function getProjectContext({ projectId, userMessage, question = userMessage, userId = 'local-user', dynamicMaxChars = null, meta = null, focus = null }) {
  if (!projectId || projectId === 'general') return '';

  console.log('[getProjectContext] inicio — projectId:', projectId, '| dynamicMaxChars:', dynamicMaxChars);
  const settings = loadSettings(projectId, userId);
  const index = loadIndex(projectId, userId);
  const projectDataPath = getProjectDataPath(projectId, userId);
  console.log('[getProjectContext] items en index:', index.items.length);

  const { text: result, report, sources = [], orders = [] } = await assemble({
    items: scopeItems(index.items, focus),
    projectDataPath,
    settings: focus ? { ...settings, fs: { enabled: false } } : settings,
    focused: !!focus,
    userMessage,
    question,
    dynamicMaxChars,
    filesMaxChars: getFilesMaxChars(),
  });
  if (meta) Object.assign(meta, { contextFiles: report, contextText: result, contextSources: sources, contextOrders: orders });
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

module.exports = { getProjectContext, isProjectFile, estimateFilesChars, projectFilesMatch, projectFileList, projectNotFound, projectQuestionHint, resolveFocus, scopeItems, sinceChoice, projectSearchText, loadIndex, saveIndex, loadSettings, initProject, getProjectDataPath };