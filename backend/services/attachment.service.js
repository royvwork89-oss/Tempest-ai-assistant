const fs = require('fs');
const path = require('path');
const { extractPptx } = require('./attachment/extractors/pptx.extractor');
const { readPdfText } = require('./attachment/extractors/pdf.text');
const { sheetRows, sheetRowNumbers } = require('./attachment/extractors/xlsx.rows');
const { isOn } = require('../utils/experiments');
const { extractImage } = require('./attachment/extractors/image.extractor');
const { extractPdfOCR } = require('./attachment/extractors/pdf.ocr.extractor');
const { extractDocxImagesOCR } = require('./attachment/extractors/docx.ocr.extractor');
const { checkPoppler, isScannedPdf } = require('./attachment/ocr/rasterizers/pdf.rasterizer');

// Verificar Poppler al arrancar
checkPoppler().then(available => {
  console.log(`[attachment.service] Poppler disponible: ${available}`);
});

// ─── Configuración ────────────────────────────────────────────────────────────

const MAX_CHARS = 7500;

const ALLOWED_MIMETYPES = new Set([
  'text/plain',
  'text/markdown',
  'text/html',
  'text/css',
  'text/javascript',
  'application/javascript',
  'application/typescript',
  'application/json',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-powerpoint',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp'
]);

const ALLOWED_EXTENSIONS = new Set([
  '.txt', '.md', '.html', '.css', '.js', '.ts', '.jsx', '.tsx',
  '.json', '.yaml', '.yml', '.xml', '.csv', '.py', '.java',
  '.c', '.cpp', '.h', '.cs', '.php', '.rb', '.go', '.rs',
  '.sh', '.bash', '.env', '.ini', '.toml', '.sql',
  '.pdf', '.docx', '.xlsx', '.pptx',
  '.png', '.jpg', '.jpeg', '.gif', '.webp'
]);

const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.html', '.css', '.js', '.ts', '.jsx', '.tsx',
  '.json', '.yaml', '.yml', '.xml', '.csv', '.py', '.java',
  '.c', '.cpp', '.h', '.cs', '.php', '.rb', '.go', '.rs',
  '.sh', '.bash', '.env', '.ini', '.toml', '.sql'
]);

const CODE_EXTENSIONS = new Set([
  '.js', '.ts', '.jsx', '.tsx', '.py', '.java', '.c', '.cpp',
  '.h', '.cs', '.php', '.rb', '.go', '.rs', '.sh', '.bash', '.sql'
]);

const IMAGE_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp'
]);

// ─── Validación ───────────────────────────────────────────────────────────────

function isAllowedFile(file) {
  const ext = path.extname(file.originalname).toLowerCase();

  if (!ALLOWED_EXTENSIONS.has(ext)) return false;
  if (!ALLOWED_MIMETYPES.has(file.mimetype)) {
    // Algunos sistemas reportan mimetypes genéricos para texto
    // aceptar si la extensión está en lista blanca de texto
    if (!TEXT_EXTENSIONS.has(ext)) return false;
  }

  // Magic bytes básicos para PDF
  if (ext === '.pdf') {
    try {
      const buf = Buffer.alloc(4);
      const fd = fs.openSync(file.path, 'r');
      fs.readSync(fd, buf, 0, 4, 0);
      fs.closeSync(fd);
      if (buf.toString('ascii') !== '%PDF') return false;
    } catch {
      return false;
    }
  }

  return true;
}

// ─── Truncado inteligente ─────────────────────────────────────────────────────

function truncateCode(text, maxChars) {
  if (text.length <= maxChars) return { text, truncated: false };

  const lines = text.split('\n');
  const total = text.length;
  const headLines = [];
  const tailLines = [];
  let headChars = 0;
  let tailChars = 0;
  const budget = Math.floor(maxChars * 0.6); // 60% cabecera
  const tailBudget = Math.floor(maxChars * 0.3); // 30% final

  // Cabecera: imports + primeras firmas
  for (const line of lines) {
    if (headChars + line.length > budget) break;
    headLines.push(line);
    headChars += line.length + 1;
  }

  // Final: últimas líneas (donde suelen vivir los bugs)
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (tailChars + line.length > tailBudget) break;
    tailLines.unshift(line);
    tailChars += line.length + 1;
  }

  const result = [
    ...headLines,
    `\n[... TRUNCADO: se enviaron ~${maxChars} de ${total} caracteres. ` +
    `Di "continuar con el archivo" si necesitas más. ...]\n`,
    ...tailLines
  ].join('\n');

  return { text: result, truncated: true, original: total };
}

function truncateDocument(text, maxChars) {
  if (text.length <= maxChars) return { text, truncated: false };

  const total = text.length;
  const headBudget = Math.floor(maxChars * 0.65);
  const tailBudget = Math.floor(maxChars * 0.25);

  const head = text.slice(0, headBudget);
  const tail = text.slice(-tailBudget);

  const result =
    head +
    `\n\n[... TRUNCADO: se enviaron ~${maxChars} de ${total} caracteres. ` +
    `Di "continuar con el archivo" si necesitas más. ...]\n\n` +
    tail;

  return { text: result, truncated: true, original: total };
}

function smartTruncate(text, ext, maxChars = MAX_CHARS) {
  if (CODE_EXTENSIONS.has(ext)) return truncateCode(text, maxChars);
  return truncateDocument(text, maxChars);
}

// ─── Extracción de texto ──────────────────────────────────────────────────────

async function extractText(file, maxChars = MAX_CHARS, question = '', language = 'es', imageOptions) {
  const ext = path.extname(file.originalname).toLowerCase();
  const name = decodeFileName(file.originalname);
  file = { ...file, originalname: name };

  // Imagen — OCR con Tesseract
  if (IMAGE_EXTENSIONS.has(ext)) {
    return extractImage(file, question, language, imageOptions);
  }

// PDF
  if (ext === '.pdf') {
    let raw = isOn('pdfColumns') ? await readPdfText(file.path) : '';
    if (!raw) try {
      const PDFParser = require('pdf2json');

      raw = await new Promise((resolve, reject) => {
        const parser = new PDFParser(null, 1);
        parser.on('pdfParser_dataReady', () => resolve(parser.getRawTextContent()));
        parser.on('pdfParser_dataError', (err) => reject(new Error(err.parserError || 'Error al parsear PDF')));
        parser.loadPDF(file.path);
      });
    } catch (err) {
      console.warn(`[attachment.service] pdf2json falló en ${name}: ${err.message}`);
    }

    // Si el PDF es escaneado (poco o ningún texto), intentar OCR
    const legible = raw.replace(/-+Page \(\d+\) Break-+/g, '').trim();
    if (isScannedPdf(legible)) {
      const popplerOk = await checkPoppler();
      if (popplerOk) {
        console.log(`[attachment.service] PDF escaneado detectado — usando OCR: ${name}`);
        return extractPdfOCR(file, legible);
      }
      // Poppler no disponible — devolver lo que haya
      console.warn(`[attachment.service] PDF escaneado pero Poppler no disponible: ${name}`);
      return {
        name,
        type: 'pdf',
        content:
          `[PDF escaneado: ${name}]\n` +
          `[No se puede extraer texto — instala Poppler para habilitar OCR en PDFs escaneados.]`,
        truncated: false,
        error: 'es un PDF escaneado y no se puede leer en este equipo'
      };
    }

    // PDF con texto normal — flujo original
    const { text, truncated, original } = truncateDocument(raw, maxChars);
    return { name, type: 'pdf', content: text, truncated, original };
  }

  // DOCX
  if (ext === '.docx') {
    let raw = '';
    try {
      const mammoth = require('mammoth');
      const result = await mammoth.extractRawText({ path: file.path });
      raw = result.value || '';
    } catch (err) {
      console.warn(`[attachment.service] mammoth falló en ${name}: ${err.message}`);
    }

    // Intentar OCR en imágenes embebidas
    const docxOcrResult = await extractDocxImagesOCR(file, raw);
    if (docxOcrResult) return docxOcrResult;

    // Sin imágenes o OCR falló — flujo normal
    if (raw.trim().length === 0) {
      return {
        name,
        type: 'docx',
        content: `[Error al extraer texto del DOCX: ${name}]`,
        truncated: false,
        error: 'no se pudo extraer texto del Word'
      };
    }

    const { text, truncated, original } = truncateDocument(raw, maxChars);
    return { name, type: 'docx', content: text, truncated, original };
  }

  // XLSX
if (ext === '.xlsx') {
  try {
    const XLSX = require('xlsx');
    const workbook = XLSX.readFile(file.path);
    let raw = '';
    const rowNumbers = {};

    workbook.SheetNames.forEach(sheetName => {
      const sheet = workbook.Sheets[sheetName];
      const rows = imageOptions?.excelRows && isOn('excelRows') ? sheetRows(XLSX, sheet, sheetName) : '';
      if (rows) {
        rowNumbers[sheetName] = sheetRowNumbers(XLSX, sheet);
        raw += `${rows}\n\n`;
        return;
      }
      const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
      if (csv.trim()) {
        raw += `[Hoja: ${sheetName}]\n${csv}\n\n`;
      }
    });

    if (!raw.trim()) {
      return { name, type: 'xlsx', content: `[El Excel no tiene datos: ${name}]`, truncated: false, error: 'el Excel no tiene datos' };
    }

    const { text, truncated, original } = truncateDocument(raw, maxChars);
    return { name, type: 'xlsx', content: text, truncated, original, rowNumbers: truncated ? {} : rowNumbers };

  } catch (err) {
    return {
      name,
      type: 'xlsx',
      content: `[Error al extraer texto del Excel: ${name}. ${err.message}]`,
      truncated: false,
      error: err.message
    };
  }
}

// PPTX
  if (ext === '.pptx') {
    const slides = await extractPptx(file, { includeNotes: true }, (raw) =>
      truncateDocument(raw, maxChars)
    );
    if (!slides.meta.slides) return slides;
    const withImages = await extractDocxImagesOCR(file, slides.error ? '' : slides.content, { mediaDir: 'ppt/media/', type: 'pptx' });
    if (!withImages?.meta.imagesReadable) return slides;
    return { ...withImages, truncated: slides.truncated || withImages.truncated, meta: { ...slides.meta, ...withImages.meta } };
  }

  // Texto plano / código
  if (TEXT_EXTENSIONS.has(ext)) {
    try {
      const raw = fs.readFileSync(file.path, 'utf-8');
      const { text, truncated, original } = smartTruncate(raw, ext, maxChars);

      return { name, type: 'text', content: text, truncated, original };
    } catch (err) {
      return {
        name,
        type: 'text',
        content: `[Error al leer el archivo: ${name}. ${err.message}]`,
        truncated: false,
        error: err.message
      };
    }
  }

  // Tipo no soportado (no debería llegar aquí si isAllowedFile funciona)
  return {
    name,
    type: 'unsupported',
    content: `[Archivo no soportado: ${name}]`,
    truncated: false,
    error: 'tipo de archivo no soportado'
  };
}

// El nombre del archivo llega desde el formulario decodificado como latin1
// (la especificación de multipart no fija codificación y el parser usa ese
// valor por defecto), así que un nombre con acentos aparece como "LLAMÃBAMOS"
// en vez de "LLAMÁBAMOS". Los bytes son correctos, solo están mal leídos.
//
// Solo se reinterpreta cuando es seguro: si el nombre ya trae algún carácter
// fuera de latin1, significa que llegó bien decodificado; y si el resultado
// contiene el carácter de reemplazo, la lectura como UTF-8 no era válida y se
// conserva el original.
function decodeFileName(raw) {
  if (typeof raw !== 'string' || raw === '') return raw;

  for (let i = 0; i < raw.length; i++) {
    if (raw.charCodeAt(i) > 255) return raw;
  }

  try {
    const decoded = Buffer.from(raw, 'latin1').toString('utf8');
    return decoded.includes('\uFFFD') ? raw : decoded;
  } catch {
    return raw;
  }
}

// ─── Construcción del bloque de contexto ─────────────────────────────────────

// Devuelve { context, meta } en vez de solo el string de contexto (cambio
// v3.0.0, ver DECISIONS.md → "Trace de ejecución por request") — `meta` trae
// un resumen por archivo (tipo, truncado, y para imágenes: confianza OCR,
// si cayó a análisis visual y con qué modelo) que antes se calculaba en
// extractText()/los extractors pero se descartaba acá mismo al armar el
// string final. chat.controller.js lo usa para dejar un rastro persistente
// de qué pasó con cada adjunto, sin tener que reproducir el request para
// saberlo. Único caller (chat.controller.js) ya actualizado a este contrato.
async function buildAttachmentContext(files, options = {}) {
  const maxChars = options.maxChars || MAX_CHARS;
  if (!Array.isArray(files) || files.length === 0) return { context: null, meta: [] };

  const validFiles = files.filter(isAllowedFile);

  if (validFiles.length === 0) return { context: null, meta: [] };

  const extractions = await Promise.all(validFiles.map((f) => extractText(f, maxChars, options.question, options.language)));

  const guard = options.guard || ((name, content) => content);
  const blocks = extractions.map((item, i) =>
    item.error
      ? `[Archivo ${i + 1}: ${item.name}]\nNo se pudo leer este archivo (${item.error}). No inventes su contenido; dile al usuario que no lo tienes.`
      : `[Archivo ${i + 1}: ${item.name}]\n${guard(item.name, item.content)}`
  );

  const context = (
    `--- ARCHIVOS ADJUNTOS ---\n\n` +
    blocks.join('\n\n') +
    `\n\n--- FIN DE ARCHIVOS ---\n` +
    `INSTRUCCION: Los bloques anteriores (incluyendo las etiquetas como "[Texto del documento]" ` +
    `o "[Texto extraído de imágenes embebidas]") son SOLO marcadores estructurales, no contenido ` +
    `a comentar. Respondé basándote en el contenido real de los archivos — nunca describas el ` +
    `proceso de extracción, OCR, ni qué herramienta se usó para leerlos.`
  );

  // sentChars/originalChars: cuánto texto recibió el modelo y cuánto tenía el
  // archivo. truncateDocument() y truncateCode() ya calculaban los dos valores
  // pero se perdían acá, así que la interfaz no tenía forma de avisar que la
  // respuesta se basaba en una parte del archivo. Ver chat.controller.js.
  const meta = extractions.map(item => ({
    name: item.name,
    type: item.type,
    truncated: !!item.truncated,
    sentChars: typeof item.content === 'string' ? item.content.length : null,
    originalChars: typeof item.original === 'number' ? item.original : null,
    ...(item.meta || {}),
    ...(item.error ? { error: item.error } : {})
  }));

  return { context, meta };
}

// ─── Referencia limpia para chatHistory ──────────────────────────────────────
// Devuelve solo nombres, sin el contenido, para guardar en chatHistory

function getAttachmentNames(files) {
  if (!Array.isArray(files) || files.length === 0) return [];
  return files.filter(isAllowedFile).map(f => decodeFileName(f.originalname));
}

// ─── Limpieza de archivos temporales ─────────────────────────────────────────

function cleanupFiles(files) {
  if (!Array.isArray(files)) return;

  files.forEach(file => {
    try {
      if (file.path && fs.existsSync(file.path)) {
        fs.unlinkSync(file.path);
      }
    } catch (err) {
      console.warn(`[attachment.service] No se pudo borrar: ${file.path}`, err.message);
    }
  });
}

// ─── Job escoba (Capa B) ──────────────────────────────────────────────────────
// Llama esto desde server.js con setInterval

function startCleanupJob(attachmentsDir, maxAgeHours = 24) {
  const maxAgeMs = maxAgeHours * 60 * 60 * 1000;

  return () => {
    try {
      if (!fs.existsSync(attachmentsDir)) return;

      const files = fs.readdirSync(attachmentsDir);
      const now = Date.now();
      let count = 0;

      files.forEach(filename => {
        const filePath = path.join(attachmentsDir, filename);
        try {
          const stat = fs.statSync(filePath);
          if (now - stat.mtimeMs > maxAgeMs) {
            fs.unlinkSync(filePath);
            count++;
          }
        } catch {
          // archivo ya borrado o sin permisos, ignorar
        }
      });

      if (count > 0) {
        console.log(`[attachment.service] Escoba: ${count} archivo(s) eliminado(s) de uploads/attachments/`);
      }
    } catch (err) {
      console.warn('[attachment.service] Error en job escoba:', err.message);
    }
  };
}

// ─── Exports ──────────────────────────────────────────────────────────────────

function isImageFile(file) {
  return IMAGE_EXTENSIONS.has(path.extname(file?.originalname || '').toLowerCase());
}

module.exports = {
  MAX_CHARS,
  isImageFile,
  isAllowedFile,
  extractText,
  decodeFileName,
  buildAttachmentContext,
  getAttachmentNames,
  cleanupFiles,
  startCleanupJob
};