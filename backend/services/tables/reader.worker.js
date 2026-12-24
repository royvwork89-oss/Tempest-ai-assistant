'use strict';

const { parentPort, workerData } = require('worker_threads');
const { readSheets } = require('./table.reader');
const { buildTable } = require('./table.types');

try {
  const tables = readSheets(workerData.filePath, workerData.ext).map(buildTable).filter(Boolean);
  parentPort.postMessage({ tables });
} catch (err) {
  parentPort.postMessage({ error: err.message, code: err.code || null });
}
