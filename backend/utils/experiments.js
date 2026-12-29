'use strict';

const fs = require('fs');

function isOn(name) {
  const file = process.env.TEMPEST_EXPERIMENTS;
  if (!file) return false;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))[name] === true;
  } catch {
    return false;
  }
}

module.exports = { isOn };
