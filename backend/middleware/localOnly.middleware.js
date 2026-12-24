'use strict';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function isLocal(req) {
  return LOOPBACK.has(req.socket?.remoteAddress);
}

function reject(res, error = 'Solo desde el equipo donde corre Tempest. Desde otro equipo, sube los archivos.') {
  return res.status(403).json({
    ok: false,
    code: 'REMOTE',
    error
  });
}

function localOnly(req, res, next) {
  return isLocal(req) ? next() : reject(res);
}

function localLinkedFolder(req, res, next) {
  return req.body?.linkedFolder && !isLocal(req) ? reject(res) : next();
}

module.exports = { isLocal, reject, localOnly, localLinkedFolder };
