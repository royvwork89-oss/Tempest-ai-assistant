'use strict';

const { isLocal } = require('./localOnly.middleware');

const SHORT_NAME = /^[^.]{1,8}~\d+(\.[^.]{0,3})?$/;
const CONTENT_REF = /^files\/[\w-]+(\.meta)?(\.txt|\.json)$/;
const CONTENT_ID = /^[\w-]+$/;

function isCanonical(rel) {
  return rel.split('/').every((part) =>
    part !== '' && part !== '.' && part !== '..'
    && !/[\\:\x00-\x1f]/.test(part)
    && !/[. ]$/.test(part)
    && !SHORT_NAME.test(part));
}

function decode(entry) {
  return Buffer.from(entry?.data || '', entry?.enc === 'base64' ? 'base64' : 'utf8').toString('utf8');
}

function encode(value) {
  return { enc: 'utf8', data: JSON.stringify(value, null, 2) };
}

function sanitizeProjectFiles(files, { remote }) {
  const out = {};
  const seen = new Set();

  for (const [rel, entry] of Object.entries(files)) {
    const key = rel.toLowerCase();
    if (!isCanonical(rel) || seen.has(key)) throw new Error('rutas');
    seen.add(key);

    if (remote && (key === 'projectcontext.json' || key.startsWith('context/linkedfolder') || key.startsWith('context/linked-folder-files/'))) continue;

    if (key === 'context/index.json') {
      const index = JSON.parse(decode(entry));
      const items = Array.isArray(index?.items) ? index.items : [];
      for (const item of items) {
        for (const ref of [item?.contentRef, item?.metaRef]) {
          if (ref && !CONTENT_REF.test(ref)) throw new Error('contenido');
        }
      }
      out[rel] = encode({ ...index, items: remote ? items.filter((i) => i?.source !== 'snapshot' && i?.source !== 'linked-folder') : items });
      continue;
    }

    if (key === 'context/linkedfolder.json') {
      const manifest = JSON.parse(decode(entry));
      for (const file of Object.values(manifest?.files || {})) {
        if (!CONTENT_ID.test(String(file?.contentId || ''))) throw new Error('contenido');
      }
    }

    if (remote && key === 'projectsettings.json') {
      const settings = JSON.parse(decode(entry));
      if (settings) {
        delete settings.linkedFolder;
        settings.linkedFolders = [];
      }
      out[rel] = encode(settings);
      continue;
    }

    out[rel] = entry;
  }

  return out;
}

function sanitizeProjectImport(req, res, next) {
  let payload;
  try {
    payload = JSON.parse(req.body?.data);
  } catch {
    return next();
  }
  if (!payload?.files || typeof payload.files !== 'object') return next();

  try {
    payload.files = sanitizeProjectFiles(payload.files, { remote: !isLocal(req) });
  } catch {
    return res.status(400).json({ ok: false, error: 'El respaldo contiene rutas o datos no válidos' });
  }

  req.body.data = JSON.stringify(payload);
  return next();
}

module.exports = { sanitizeProjectImport, sanitizeProjectFiles };
