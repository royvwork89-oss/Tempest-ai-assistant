'use strict';

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

function isSafeSegment(value) {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= 255
    && !/[\\/:\x00-\x1f]/.test(value)
    && !/^[. ]+$/.test(value);
}

function isValidNewName(value) {
  return isSafeSegment(value)
    && value.length <= 120
    && !/[*?"<>|]/.test(value)
    && !/[. ]$/.test(value)
    && !RESERVED.test(value);
}

function isNetworkPath(value) {
  return typeof value === 'string' && /^\s*[\\/]{2}/.test(value);
}

function isReservedProject(value) {
  return /^general[. ]*$/i.test(String(value || ''));
}

module.exports = { isSafeSegment, isValidNewName, isNetworkPath, isReservedProject };
