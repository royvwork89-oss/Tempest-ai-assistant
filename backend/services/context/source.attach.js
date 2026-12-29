'use strict';

const path = require('path');
const { findSources } = require('../../utils/source.finder');
const { QUOTE_RE } = require('../../utils/answer.check');
const { readRowNumber, loadLinkedFolderManifest, readLinkedFolderFileContent } = require('./linked-folder.service');

// En modo mapa o resumen el modelo recibe una lista o muestras, no el dato preguntado.
const SENT_MODES = new Set(['query', 'named', 'meaning', 'located', 'small']);

// El trozo enviado puede acabar antes de la marca de su página; el texto completo no.
function readPage(projectDataPath, relPath, match) {
  const entry = loadLinkedFolderManifest(projectDataPath)?.files?.[relPath];
  const content = entry ? readLinkedFolderFileContent(projectDataPath, entry.contentId) : null;
  if (!content) return null;
  const pattern = match.split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  const found = [...content.matchAll(new RegExp(pattern, 'g'))];
  if (found.length !== 1) return null;
  const mark = content.slice(found[0].index + found[0][0].length).match(/-+Page \((\d+)\) Break-+/);
  return mark ? Number(mark[1]) + 1 : null;
}

function buildSources({ answer, question, files, mode, projectDataPath }) {
  try {
    if (!SENT_MODES.has(mode) || !files?.length) return [];
    const sent = files.map((f) => `--- ${f.relPath} (enviado) ---\n${f.content}`).join('\n');
    return findSources({ answer, question, sources: sent }).map(({ file, before, match, after, ...source }) => {
      const row = source.sheet ? readRowNumber(projectDataPath, file, source.sheet, match) : null;
      const page = source.kind === 'pdf' ? readPage(projectDataPath, file, match) : null;
      return { ...source, file: path.posix.basename(file), relPath: file, ...(page ? { page } : {}), ...(row ? { row } : {}), before, match, after };
    });
  } catch (err) {
    console.warn(`[sources] no se pudo buscar la frase: ${err.message}`);
    return [];
  }
}

// Quita la línea «Cita:» sin tocar el aviso que va debajo.
function withoutQuote(reply) {
  const [body, ...notices] = String(reply).split('\n\nAviso: ');
  const clean = body.replace(QUOTE_RE, '').trimEnd();
  return clean ? [clean, ...notices].join('\n\nAviso: ') : reply;
}

module.exports = { buildSources, withoutQuote };
