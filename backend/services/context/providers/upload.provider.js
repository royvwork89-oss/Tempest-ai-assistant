// backend/services/context/providers/upload.provider.js
const fs = require('fs');
const path = require('path');

/**
 * Contrato de salida: { label, name, relPath, alwaysInclude, includeWhenMentioned, priority, content }
 */
async function provide({ items, projectDataPath }) {
  const results = [];

  for (const item of items) {
    if (item.source !== 'upload') continue;
    if (!item.enabled) continue;
    if (!item.contentRef) continue;

    const filePath = path.join(projectDataPath, 'context', item.contentRef);

    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      results.push({
        id: item.id,
        name: item.name,
        relPath: item.relPath,
        alwaysInclude: item.alwaysInclude,
        includeWhenMentioned: item.includeWhenMentioned,
        priority: item.priority,
        content: raw,
        source: 'upload',
        hash: item.hash,
        legacy: !item.charCount && raw.includes('[... TRUNCADO: se enviaron ~7500 de '),
      });
    } catch (err) {
      console.warn(`[UploadProvider] No se pudo leer ${filePath}:`, err.message);
    }
  }

  return results;
}

module.exports = { provide };