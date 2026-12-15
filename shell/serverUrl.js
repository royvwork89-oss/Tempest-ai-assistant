'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_URL = 'http://localhost:3005';

function normalize(value) {
  try {
    let text = String(value).trim();
    if (!text.includes('://')) text = `http://${text}`;
    const url = new URL(text);
    if (!/:\/\/[^/]*:\d+/.test(text)) url.port = '3005';
    return ['http:', 'https:'].includes(url.protocol) ? url.origin : null;
  } catch {
    return null;
  }
}

// Orden: variable de entorno → client.json del usuario → este mismo equipo.
function resolveServerUrl(userDataDir, env = process.env) {
  let configured = env.TEMPEST_SERVER_URL;
  if (!configured) {
    try {
      configured = JSON.parse(fs.readFileSync(path.join(userDataDir, 'client.json'), 'utf8')).serverUrl;
    } catch {
      configured = null;
    }
  }
  if (!configured) return DEFAULT_URL;
  const url = normalize(configured);
  if (!url) console.warn(`[client] Dirección de servidor no válida, se usa este equipo: ${configured}`);
  return url || DEFAULT_URL;
}

module.exports = { resolveServerUrl, DEFAULT_URL };
