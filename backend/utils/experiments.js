'use strict';

const fs = require('fs');

const ON_BY_DEFAULT = new Set(['pdfColumns', 'excelRows', 'rowCheck', 'sources', 'quoteTopic', 'orderNotice', 'orderFence', 'orderLinks', 'quoteRescue']);

function isOn(name) {
  const fallback = ON_BY_DEFAULT.has(name);
  const file = process.env.TEMPEST_EXPERIMENTS;
  if (!file) return fallback;
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'))[name];
    return typeof value === 'boolean' ? value : fallback;
  } catch {
    return fallback;
  }
}

module.exports = { isOn };
