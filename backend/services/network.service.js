'use strict';

const os = require('os');

const LOCAL_HOSTS = ['127.0.0.1', '::1'];
const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

let _serving = false;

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

function listen(app, port, serverMode, onReady) {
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

module.exports = { isAllowedOrigin, lanAddresses, listen, isServing };
