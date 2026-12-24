'use strict';

const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const tls = require('tls');

const hostOf = (value) => String(value).toLowerCase().replace(/^\[|\]$/g, '');
const fingerprintOf = (certificate) => new crypto.X509Certificate(certificate).fingerprint256;

function readPeerCertificate(serverUrl, { timeoutMs = 3000 } = {}) {
  const url = new URL(serverUrl);
  const host = hostOf(url.hostname);
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host,
      port: Number(url.port) || 443,
      rejectUnauthorized: false,
      ...(net.isIP(host) ? {} : { servername: host })
    }, () => {
      const { raw } = socket.getPeerCertificate();
      const authorized = socket.authorized;
      socket.destroy();
      if (raw) resolve({ fingerprint: fingerprintOf(raw), authorized });
      else reject(new Error('El servidor no envió certificado'));
    });
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error('El servidor no respondió')));
    socket.on('error', reject);
  });
}

function loadPins(file) {
  try {
    const pins = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!pins || typeof pins !== 'object' || Array.isArray(pins)) return { pins: {}, damaged: true };
    return { pins, damaged: false };
  } catch (err) {
    return { pins: {}, damaged: err.code !== 'ENOENT' };
  }
}

function savePin(file, origin, fingerprint) {
  const { pins } = loadPins(file);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ ...pins, [origin]: fingerprint }, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

// system: certificado que ya valida el equipo, no se fija. match: es el guardado.
// changed: este servidor presenta otro. unknown: nunca se había aceptado.
function judge({ pins, origin, peer }) {
  const stored = pins[origin];
  if (stored) return stored === peer.fingerprint ? 'match' : 'changed';
  if (peer.authorized) return 'system';
  return Object.values(pins).includes(peer.fingerprint) ? 'match' : 'unknown';
}

function verifyResult(request, { host, fingerprint }) {
  if (hostOf(request.hostname) !== hostOf(host)) return -3;
  try {
    return fingerprintOf(request.certificate.data) === fingerprint ? 0 : -2;
  } catch {
    return -2;
  }
}

module.exports = { readPeerCertificate, loadPins, savePin, judge, verifyResult };
