'use strict';

const { isLocal, reject } = require('./localOnly.middleware');
const { loadIndex } = require('../services/context/context.service');

const HOST_SOURCES = new Set(['snapshot', 'linked-folder']);

function localItemEnable(req, res, next) {
  const enables = ['enabled', 'alwaysInclude'].some((key) => key in (req.body || {}) && req.body[key] !== false);
  if (isLocal(req) || !enables) return next();
  const items = loadIndex(req.params.projectId, req.user?.id || 'local-user').items;
  const item = items.find((entry) => entry.id === req.params.id);
  return HOST_SOURCES.has(item?.source) ? reject(res) : next();
}

module.exports = { localItemEnable };
