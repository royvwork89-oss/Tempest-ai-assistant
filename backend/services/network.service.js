'use strict';

const http = require('http');
const https = require('https');
const os = require('os');

const LOCAL_HOSTS = ['127.0.0.1', '::1'];
const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

let _serving = false;
let _requested = false;
let _tlsRequested = false;
let _tlsError = null;

// Solo la interfaz propia: la app de escritorio (file://), el mismo equipo y la
// página que sirve este mismo servidor.
function isAllowedOrigin(origin, host) {
  if (!origin || origin === 'null' || origin === 'file://') return true;
  try {
    const url = new URL(origin);
    return LOCAL_NAMES.has(url.hostname) || url.host === host;
  } catch {
    return false;
  }
}

function lanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((net) => net && net.family === 'IPv4' && !net.internal)
    .map((net) => net.address);
}

const UPLOAD_TIMEOUT_MS = 2 * 60 * 60 * 1000;

function open(server, port, host) {
  allowLongUploads(server);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(host ? { port, host } : { port }, () => {
      server.removeListener('error', reject);
      server.on('error', (err) => console.error('[network]', err.message));
      resolve(server);
    });
  });
}

// Con cifrado, HTTP queda solo en este equipo y la red entra por HTTPS en el mismo
// puerto. Si HTTPS no puede abrirse, la red no se abre.
async function listenSecure(app, port, onReady, tls) {
  const servers = [];
  const [main, extra] = LOCAL_HOSTS;
  try {
    servers.push(await open(http.createServer(app), port, main));
    await open(http.createServer(app), port, extra).then((server) => servers.push(server), () => {});
    if (tls.error) throw new Error(tls.error);
    servers.push(await open(https.createServer({ key: tls.key, cert: tls.cert }, app), servers[0].address().port));
    _serving = true;
  } catch (err) {
    _tlsError = err.message;
    console.error('[network] No se pudo abrir la conexión cifrada:', err.message);
  }
  onReady();
  return servers;
}

function listen(app, port, serverMode, onReady, tls) {
  _requested = serverMode;
  _tlsRequested = !!(serverMode && tls);
  _tlsError = null;
  if (_tlsRequested) {
    _serving = false;
    return listenSecure(app, port, onReady, tls);
  }
  _serving = serverMode;
  if (serverMode) return allowLongUploads(app.listen(port, onReady));
  const [main, extra] = LOCAL_HOSTS;
  allowLongUploads(app.listen(port, extra).on('error', () => {}));
  return allowLongUploads(app.listen(port, main, onReady));
}

function allowLongUploads(server) {
  server.requestTimeout = UPLOAD_TIMEOUT_MS;
  return server;
}

function isServing() {
  return _serving;
}

function state() {
  return {
    requested: _requested,
    active: _serving,
    tlsRequested: _tlsRequested,
    tlsActive: _tlsRequested && _serving,
    tlsError: _tlsError
  };
}

module.exports = { isAllowedOrigin, lanAddresses, listen, isServing, state };
