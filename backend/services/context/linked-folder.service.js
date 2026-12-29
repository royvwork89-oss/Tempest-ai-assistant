// backend/services/context/linked-folder.service.js
//
// Escaneo pesado de la carpeta vinculada a un proyecto: crawl + extracción + manifest.
// Separado a propósito de snapshot.service.js — snapshot es la raíz de código para
// patch mode (apply.service.js depende de un único snapshotRoot), la carpeta vinculada
// es una fuente de documentos/contexto general, sin ese contrato. Ver DECISIONS.md
// ("Lectura de carpeta vinculada por proyecto") para la comparación completa.
//
// Solo se ejecuta bajo demanda (al agregar una ruta o pulsar "Actualizar"), nunca por mensaje.
// linked-folder.provider.js es la contraparte liviana: solo lee lo que este servicio ya
// generó, nunca toca el filesystem.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { extractText } = require('../attachment.service');
const { MAX_STORAGE_CHARS } = require('../chatdocs/chat-docs.store');
const { isPathSafe } = require('./providers/fs.provider');
const folderMap = require('./folder.map');

// ─── Configuración ────────────────────────────────────────────────────────────

// Carpetas que nunca se escanean — misma base que snapshot.service.js
const EXCLUDED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'coverage',
  'vendor', '.bin', '.next', '.cache', '__pycache__',
  '.nyc_output', '.turbo', 'out', '.svelte-kit',
  'uploads', 'outputs', 'backups',
]);

// Texto/código + binarios soportados por attachment.service (mismo pipeline que adjuntos,
// sin pipeline de extracción paralelo)
const LINKED_FOLDER_EXTENSIONS = new Set([
  '.txt', '.md', '.html', '.css', '.js', '.ts', '.jsx', '.tsx',
  '.json', '.yaml', '.yml', '.xml', '.csv', '.py', '.java',
  '.c', '.cpp', '.h', '.cs', '.php', '.rb', '.go', '.rs',
  '.sh', '.bash', '.env', '.ini', '.toml', '.sql',
  '.pdf', '.docx', '.xlsx', '.pptx',
  '.png', '.jpg', '.jpeg', '.gif', '.webp',
]);

const DEFAULTS = {
  maxDepth: 6,
  maxFiles: 500,
  // Parche rápido (v-actual): 5MB dejaba afuera libros/PDFs reales (ej. manuales
  // técnicos de 70-80MB). 100MB es más realista sin abrir la puerta a cualquier
  // cosa. Solución definitiva pendiente: chunking + selección por relevancia
  // (ver DECISIONS.md, sección de tool use) — eso elimina el límite por completo
  // en vez de solo subirlo. Esto es intencionalmente el parche corto, no el rediseño.
  maxFileSize: 100 * 1024 * 1024, // 100MB
  ignoreGlobs: [
    '**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**',
    '**/*.env', '**/.env*', '**/secrets*', '**/credentials*',
  ],
};

// Válvula de seguridad — tope duro de entradas visitadas, independiente de maxFiles.
// Evita que una carpeta con cientos de miles de archivos (fuera de EXCLUDED_DIRS)
// cuelgue el escaneo. maxFiles ya filtra el resultado final; esto protege el crawl en sí.
const HARD_VISIT_CEILING = 5000;

const PREVIOUS_MAX_FILES = 200;
const MAX_PROJECT_FILES = 2000;

// Al subirla se vuelven a extraer todos los archivos en el siguiente escaneo.
const EXTRACTOR_VERSION = 4;

const IMAGE_MODES = ['skip', 'text', 'full'];
const IMAGE_FILE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);

// ─── Utilidades de path ───────────────────────────────────────────────────────

function globToRegExp(glob) {
  const pattern = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    // "**/" y "/**" se resuelven ANTES que "**" suelto — así "**/secrets*" también
    // matchea "secrets.txt" en la raíz (sin directorio antes), igual que .gitignore.
    // Con el reemplazo ingenuo de "**"→".*" quedaba un "/" literal pegado que exigía
    // sí o sí un directorio previo (bug real: dejaba pasar secrets.txt sin excluir).
    .replace(/\*\*\//g, '(?:.*/)?')
    .replace(/\/\*\*/g, '(?:/.*)?')
    .replace(/\*\*/g, '.*')
    .replace(/\*/g, '[^/]*');
  return new RegExp('^' + pattern + '$');
}

function matchesIgnoreGlobs(relPath, globs) {
  return globs.some(g => globToRegExp(g).test(relPath));
}

// ─── Crawl recursivo ──────────────────────────────────────────────────────────

/**
 * Recorre rootPath respetando ignoreGlobs, EXCLUDED_DIRS, maxDepth y extensiones
 * soportadas. No aplica maxFiles acá — eso se decide después, ordenando por mtime
 * (igual que snapshot.service.js), para no sesgar por orden de directorio.
 * Devuelve { entries, truncated } — truncated=true si se pegó contra HARD_VISIT_CEILING.
 */
function crawl(rootPath, realRootPath, currentPath, depth, ignoreGlobs, maxDepth, results, visited) {
  if (maxDepth != null && depth > maxDepth) { visited.deep = true; return; }
  if (visited.count >= HARD_VISIT_CEILING) { visited.truncated = true; return; }

  let entries;
  try {
    entries = fs.readdirSync(currentPath, { withFileTypes: true });
  } catch (err) {
    console.warn(`[linked-folder] No se pudo leer ${currentPath}: ${err.message}`);
    return;
  }

  for (const entry of entries) {
    if (visited.count >= HARD_VISIT_CEILING) { visited.truncated = true; return; }
    visited.count++;

    const name = entry.name;
    if (name.startsWith('.') && name !== '.env') continue;
    // Archivos de bloqueo temporal de Office (~$doc.docx) — se crean solos al abrir
    // el archivo real en Word/Excel/PowerPoint, no son contenido, solo ruido.
    if (name.startsWith('~$')) continue;
    if (EXCLUDED_DIRS.has(name)) continue;

    const absPath = path.join(currentPath, name);
    const relPath = path.relative(rootPath, absPath).replace(/\\/g, '/');
    const relPathForDirMatch = entry.isDirectory() ? relPath + '/' : relPath;

    if (matchesIgnoreGlobs(relPathForDirMatch, ignoreGlobs) || matchesIgnoreGlobs(relPath, ignoreGlobs)) continue;

    // Symlinks: containment check antes de seguirlos — bloquea escape fuera de rootPath.
    // Comparamos realpath contra realpath (no contra rootPath sin resolver): si la
    // carpeta vinculada en sí vive detrás de un symlink/junction (frecuente en Windows,
    // y en mounts tipo FUSE), comparar un path resuelto contra uno sin resolver da falsos
    // positivos/negativos. Bug real encontrado en pruebas — no era solo teórico.
    if (entry.isSymbolicLink()) {
      let real;
      try { real = fs.realpathSync(absPath); } catch (_) { continue; }
      if (!isPathSafe(real, realRootPath)) {
        console.warn(`[linked-folder] symlink fuera de la carpeta vinculada, ignorado: ${relPath}`);
        continue;
      }
    }

    if (entry.isDirectory()) {
      crawl(rootPath, realRootPath, absPath, depth + 1, ignoreGlobs, maxDepth, results, visited);
    } else if (entry.isFile()) {
      const ext = path.extname(name).toLowerCase();
      if (!LINKED_FOLDER_EXTENSIONS.has(ext)) continue;

      let stat;
      try { stat = fs.statSync(absPath); } catch (_) { continue; }

      results.push({
        absolutePath: absPath,
        relativePath: relPath,
        ext,
        mtimeMs: stat.mtimeMs,
        sizeBytes: stat.size,
      });
    }
  }
}

// ─── Extracción (reusa attachment.service — mismo pipeline que adjuntos) ──────

async function extractFileContent(absolutePath, relPath, imageMode = 'full') {
  const fakeFile = { originalname: path.basename(relPath), path: absolutePath };
  try {
    const result = await extractText(fakeFile, MAX_STORAGE_CHARS, '', 'es', { noVision: imageMode === 'text', excelRows: true });
    if (result?.error) return { content: '', error: result.error };
    return { content: result?.content || '', error: null, undescribed: !!result?.meta?.undescribed, rowNumbers: result?.rowNumbers };
  } catch (err) {
    console.warn(`[linked-folder] Error extrayendo ${relPath}: ${err.message}`);
    return { content: '', error: err.message };
  }
}

// ─── Paths de persistencia ─────────────────────────────────────────────────────

function getManifestPath(projectDataPath) {
  return path.join(projectDataPath, 'context', 'linkedFolder.json');
}

function getContentDir(projectDataPath) {
  return path.join(projectDataPath, 'context', 'linked-folder-files');
}

function contentIdFor(relPath) {
  return crypto.createHash('md5').update(relPath).digest('hex');
}

function rowsPath(projectDataPath, contentId) {
  return path.join(getContentDir(projectDataPath), `${contentId}.rows.json`);
}

function saveRowNumbers(projectDataPath, contentId, rowNumbers) {
  fs.writeFileSync(rowsPath(projectDataPath, contentId), JSON.stringify(rowNumbers || {}));
}

/** Fila de Excel de una línea ya extraída. Null si no se sabe con seguridad. */
function readRowNumber(projectDataPath, relPath, sheet, line) {
  const entry = loadLinkedFolderManifest(projectDataPath)?.files?.[relPath];
  if (!entry) return null;
  let numbers;
  try { numbers = JSON.parse(fs.readFileSync(rowsPath(projectDataPath, entry.contentId), 'utf-8'))[sheet]; } catch (_) { return null; }
  const lines = (readLinkedFolderFileContent(projectDataPath, entry.contentId) || '')
    .split('\n').map((l) => l.trim()).filter((l) => l.startsWith(`[Hoja ${sheet}] `));
  const at = lines.indexOf(line);
  if (!numbers || numbers.length !== lines.length || at < 0 || lines.lastIndexOf(line) !== at) return null;
  return numbers[at];
}

function saveManifest(projectDataPath, manifest) {
  const folders = Object.values(manifest.folders);
  const files = Object.values(manifest.files);
  manifest.version = 2;
  manifest.generatedAt = new Date().toISOString();
  manifest.truncated = folders.some((f) => f.truncated);
  manifest.totalFiles = files.length;
  manifest.totalSizeBytes = files.reduce((sum, f) => sum + (f.sizeBytes || 0), 0);
  manifest.contentHash = hashOfList(files.map((f) => f.hash));
  const p = getManifestPath(projectDataPath);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(manifest, null, 2));
}

function hashOfList(hashes) {
  return 'sha256:' + crypto.createHash('sha256').update(hashes.slice().sort().join('')).digest('hex');
}

function folderKey(folderPath) {
  let real = path.resolve(folderPath);
  try { real = fs.realpathSync(real); } catch (_) {}
  return process.platform === 'win32' ? real.toLowerCase() : real;
}

function findOverlap(folders, folderPath) {
  const target = folderKey(folderPath);
  const inside = (child, parent) => child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
  for (const folder of folders) {
    const other = folderKey(folder.path);
    if (other === target) return { folder, same: true };
    if (inside(target, other) || inside(other, target)) return { folder, same: false };
  }
  return null;
}

function uniqueLabel(folderPath, taken) {
  const used = new Set(taken.map((label) => label.toLowerCase()));
  const resolved = path.resolve(folderPath);
  const base = path.basename(resolved) || resolved.replace(/[\\/:]/g, '') || 'Carpeta';
  const parent = path.basename(path.dirname(resolved));
  const candidates = [base, ...(parent ? [`${base} (${parent})`] : [])];
  let label = candidates.find((c) => !used.has(c.toLowerCase()));
  for (let n = 2; !label; n++) if (!used.has(`${base} (${n})`.toLowerCase())) label = `${base} (${n})`;
  return label;
}

function migrateManifest(projectDataPath, folder) {
  const manifest = loadLinkedFolderManifest(projectDataPath);
  if (!manifest || manifest.version >= 2) return manifest;
  const files = {};
  for (const [relPath, meta] of Object.entries(manifest.files || {})) {
    const key = `${folder.label}/${relPath}`;
    files[key] = { ...meta, relativePath: key, folderId: folder.id };
  }
  const next = {
    folders: {
      [folder.id]: {
        folderRoot: manifest.folderRoot || folder.path,
        generatedAt: manifest.generatedAt,
        truncated: !!manifest.truncated,
      },
    },
    files,
  };
  saveManifest(projectDataPath, next);
  return next;
}

function deleteContent(projectDataPath, entries) {
  for (const entry of entries) {
    try {
      fs.unlinkSync(path.join(getContentDir(projectDataPath), `${entry.contentId}.txt`));
    } catch (err) {
      console.warn(`[linked-folder] No se pudo borrar contenido cacheado de ${entry.relativePath}: ${err.message}`);
    }
    fs.rmSync(rowsPath(projectDataPath, entry.contentId), { force: true });
  }
}

function removeLinkedFolder(projectDataPath, folderId) {
  const manifest = loadLinkedFolderManifest(projectDataPath);
  if (!manifest?.folders) return manifest;
  const gone = Object.entries(manifest.files).filter(([, meta]) => meta.folderId === folderId);
  for (const [key] of gone) delete manifest.files[key];
  delete manifest.folders[folderId];
  deleteContent(projectDataPath, gone.map(([, meta]) => meta));
  saveManifest(projectDataPath, manifest);

  const vectorsPath = path.join(projectDataPath, 'context', 'linkedFolder.vectors.json');
  try {
    const cache = JSON.parse(fs.readFileSync(vectorsPath, 'utf-8'));
    for (const [key] of gone) delete cache.files?.[key];
    fs.writeFileSync(vectorsPath, JSON.stringify(cache));
  } catch (_) {}
  return manifest;
}

function loadLinkedFolderManifest(projectDataPath) {
  const p = getManifestPath(projectDataPath);
  if (!fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, 'utf-8')); } catch (_) { return null; }
}

/** Lee el contenido ya extraído de un archivo de la carpeta vinculada. Null si no existe. */
function readLinkedFolderFileContent(projectDataPath, contentId) {
  const p = path.join(getContentDir(projectDataPath), `${contentId}.txt`);
  try { return fs.readFileSync(p, 'utf-8'); } catch (_) { return null; }
}

// ─── Generación / refresh del índice ───────────────────────────────────────────

/**
 * Escanea folderRoot, extrae contenido de archivos nuevos/modificados (reusando
 * attachment/extractors vía attachment.service.extractText), y persiste manifest +
 * contenido cacheado. Se llama solo bajo demanda (nunca automático por mensaje).
 *
 * Diffing por mtimeMs+sizeBytes — archivos sin cambios no se re-extraen (evita
 * repetir OCR/parseo de PDF costoso en cada refresh).
 *
 * @returns {{added:number, updated:number, removed:number, total:number,
 *            totalSizeBytes:number, contentHash:string, generatedAt:string,
 *            truncated:boolean}}
 */
async function generateLinkedFolderIndex(projectDataPath, folderRoot, options = {}) {
  const opts = {
    maxDepth:    options.maxDepth    ?? DEFAULTS.maxDepth,
    maxFiles:    !options.maxFiles || options.maxFiles === PREVIOUS_MAX_FILES ? DEFAULTS.maxFiles : options.maxFiles,
    maxFileSize: options.maxFileSize ?? DEFAULTS.maxFileSize,
    ignoreGlobs: options.ignoreGlobs || DEFAULTS.ignoreGlobs,
  };

  const resolvedRoot = path.resolve(folderRoot);
  if (!fs.existsSync(resolvedRoot) || !fs.statSync(resolvedRoot).isDirectory()) {
    throw new Error(`La carpeta vinculada no existe o no es un directorio: ${folderRoot}`);
  }
  // realpath de la raíz UNA sola vez — usado como referencia estable para el containment
  // check de symlinks internos, sin importar si la raíz misma vive detrás de un symlink.
  const realRoot = fs.realpathSync(resolvedRoot);
  fs.readdirSync(resolvedRoot);

  const folder = options.folder || { id: '', label: '' };
  const prefix = folder.label ? `${folder.label}/` : '';
  const belongs = (meta) => (meta.folderId || '') === folder.id;
  const before = loadLinkedFolderManifest(projectDataPath);
  const otherFiles = Object.values(before?.files || {}).filter((meta) => !belongs(meta)).length;
  opts.maxFiles = Math.max(0, Math.min(opts.maxFiles, MAX_PROJECT_FILES - otherFiles));
  const existing = before || { files: {} };

  const crawled = [];
  const visited = { count: 0, truncated: false };
  crawl(resolvedRoot, realRoot, resolvedRoot, 0, opts.ignoreGlobs, opts.maxDepth, crawled, visited);

  // Filtro de tamaño + selección final por recencia (igual criterio que snapshot.service.js)
  const oversizedCount = crawled.filter(f => f.sizeBytes > opts.maxFileSize).length;
  const imageMode = IMAGE_MODES.includes(folder.images) ? folder.images : 'full';
  const fitting = crawled.filter(f => f.sizeBytes <= opts.maxFileSize);
  const withinSize = imageMode === 'skip' ? fitting.filter(f => !IMAGE_FILE_EXTENSIONS.has(f.ext)) : fitting;
  const skippedImages = fitting.length - withinSize.length;
  withinSize.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const selected = withinSize.slice(0, opts.maxFiles);
  // Bug corregido: antes "truncated" solo se reportaba como "maxFiles alcanzado"
  // sin importar la causa real — si el corte fue por tamaño (oversizedCount>0) o
  // por cantidad (withinSize.length>opts.maxFiles), el log ahora distingue cuál fue.
  const truncatedByCount = withinSize.length > opts.maxFiles;
  const truncated = visited.truncated || !!visited.deep || truncatedByCount || oversizedCount > 0;

  const contentDir = getContentDir(projectDataPath);
  fs.mkdirSync(contentDir, { recursive: true });

  const newFiles = {};
  let added = 0, updated = 0, totalSize = 0;
  const failed = [];
  const hashes = [];

  for (const [position, file] of selected.entries()) {
    options.onProgress?.({ current: position + 1, total: selected.length, name: file.relativePath });
    const key = prefix + file.relativePath;
    const prev = existing.files?.[key];
    const isImage = IMAGE_FILE_EXTENSIONS.has(file.ext);
    const changed = !prev || prev.mtimeMs !== file.mtimeMs || prev.sizeBytes !== file.sizeBytes
      || !!prev.error || prev.extractor !== EXTRACTOR_VERSION
      || (isImage && (prev.imageMode || 'full') !== imageMode);
    const contentId = prev?.contentId || contentIdFor(folder.id ? `${folder.id}:${file.relativePath}` : file.relativePath);

    let content, hash, charCount, error = null;
    let description = prev?.description;
    let undescribed = !!prev?.undescribed;

    if (changed) {
      let rowNumbers;
      ({ content, error, undescribed = false, rowNumbers } = await extractFileContent(file.absolutePath, file.relativePath, imageMode));
      if (file.ext === '.xlsx') saveRowNumbers(projectDataPath, contentId, rowNumbers);
      if (error) failed.push({ name: key, error });
      hash = 'sha256:' + crypto.createHash('sha256').update(content).digest('hex');
      fs.writeFileSync(path.join(contentDir, `${contentId}.txt`), content, 'utf-8');
      charCount = content.length;
      description = folderMap.describe({ ext: file.ext, content });
      if (prev) updated++; else added++;
    } else {
      hash = prev.hash;
      charCount = prev.charCount;
      if (file.ext === '.xlsx' && !fs.existsSync(rowsPath(projectDataPath, contentId))) {
        const again = await extractFileContent(file.absolutePath, file.relativePath, imageMode);
        if (!again.error) {
          const same = again.content === readLinkedFolderFileContent(projectDataPath, contentId);
          saveRowNumbers(projectDataPath, contentId, same ? again.rowNumbers : {});
        }
      }
      if (description === undefined) {
        description = folderMap.describe({ ext: file.ext, content: readLinkedFolderFileContent(projectDataPath, contentId) || '' });
      }
    }

    newFiles[key] = {
      relativePath: key,
      folderId: folder.id,
      absolutePath: file.absolutePath,
      ext: file.ext,
      contentId,
      hash,
      mtimeMs: file.mtimeMs,
      sizeBytes: file.sizeBytes,
      charCount,
      extractor: EXTRACTOR_VERSION,
      description,
      ...(isImage ? { imageMode } : {}),
      ...(undescribed ? { undescribed } : {}),
      ...(error ? { error } : {}),
    };

    hashes.push(hash);
    totalSize += file.sizeBytes;
  }

  const current = loadLinkedFolderManifest(projectDataPath) || { files: {} };
  const staleEntries = Object.values(current.files || {}).filter((f) => belongs(f) && !newFiles[f.relativePath]);
  deleteContent(projectDataPath, staleEntries);

  const removed = staleEntries.length;
  const contentHash = hashOfList(hashes);
  const generatedAt = new Date().toISOString();
  const others = Object.entries(current.files || {}).filter(([, meta]) => !belongs(meta));

  saveManifest(projectDataPath, {
    folders: {
      ...(current.folders || {}),
      [folder.id]: { folderRoot: resolvedRoot, generatedAt, truncated, options: opts },
    },
    files: { ...Object.fromEntries(others), ...newFiles },
  });

  if (truncated) {
    // Antes este mensaje siempre decía "maxFiles alcanzado" sin importar la causa
    // real — con carpetas chicas pero con archivos grandes (ej. libros/PDFs), el
    // corte real era por maxFileSize y el log culpaba al límite equivocado.
    const causes = [];
    if (oversizedCount > 0) causes.push(`${oversizedCount} archivo(s) superan maxFileSize=${(opts.maxFileSize / (1024 * 1024)).toFixed(0)}MB`);
    if (truncatedByCount) causes.push(`más de maxFiles=${opts.maxFiles} candidatos dentro del límite de tamaño`);
    if (visited.deep) causes.push(`hay carpetas a más de ${opts.maxDepth} niveles que no se leyeron`);
    if (visited.truncated) causes.push(`HARD_VISIT_CEILING=${HARD_VISIT_CEILING} alcanzado durante el recorrido`);
    console.warn(`[linked-folder] Escaneo truncado — causa(s): ${causes.join('; ')}. ` +
      `Se indexaron los ${selected.length} archivos más recientes.`);
  }

  return {
    added, updated, removed, failed, skippedImages,
    undescribedImages: Object.values(newFiles).filter((f) => f.undescribed).length,
    total: Object.keys(newFiles).length,
    totalSizeBytes: totalSize,
    contentHash,
    generatedAt,
    truncated,
  };
}

module.exports = {
  generateLinkedFolderIndex,
  removeLinkedFolder,
  migrateManifest,
  findOverlap,
  uniqueLabel,
  IMAGE_MODES,
  MAX_PROJECT_FILES,
  loadLinkedFolderManifest,
  readLinkedFolderFileContent,
  readRowNumber,
  EXTRACTOR_VERSION,
  DEFAULTS,
};
