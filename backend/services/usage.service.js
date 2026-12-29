'use strict';

const fs = require('fs');
const path = require('path');
const { StringDecoder } = require('string_decoder');
const { DATA_DIR, LOGS_DIR } = require('../config/appPaths');
const { localStamp } = require('../utils/logger');

const USAGE_DIR = path.join(DATA_DIR, 'usage');
const LOG_NAME = /^requests-(\d{4}-\d{2}-\d{2})\.jsonl$/;
const USAGE_NAME = /^(\d{4}-\d{2}-\d{2})\.json$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 366;

const today = () => localStamp().slice(0, 10);
const amount = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);

function forEachLine(file, onLine) {
  const fd = fs.openSync(file, 'r');
  try {
    const chunk = Buffer.alloc(64 * 1024);
    const decoder = new StringDecoder('utf8');
    let pending = '';
    let read;
    while ((read = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) {
      const lines = (pending + decoder.write(chunk.subarray(0, read))).split('\n');
      pending = lines.pop();
      lines.forEach(onLine);
    }
    pending += decoder.end();
    if (pending) onLine(pending);
  } finally {
    fs.closeSync(fd);
  }
}

function functionOf(entry) {
  if (entry.videoGen) return 'videoGen';
  if (entry.imageGen) return 'imageGen';
  if (entry.skippedGeneration) return 'direct';
  if (typeof entry.routerFunction?.fn === 'string') return entry.routerFunction.fn;
  return entry.mode === 'visual' ? 'vision' : 'other';
}

function timeOf(entry) {
  const total = amount(entry.totalMs);
  if (total !== null) return Math.max(0, total - (amount(entry.queueWaitMs) || 0));
  return amount(entry.durationMs) ?? amount(entry.videoGen?.elapsedMs) ?? amount(entry.imageGen?.timings?.generate_ms);
}

function rowsFromLog(file) {
  const rows = new Map();
  forEachLine(file, (line) => {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      return;
    }
    if (!entry || typeof entry.userId !== 'string' || !entry.userId) return;
    const fn = functionOf(entry);
    const key = JSON.stringify([entry.userId, fn]);
    if (!rows.has(key)) {
      rows.set(key, { userId: entry.userId, fn, questions: 0, errors: 0, noModel: 0, tokensIn: 0, tokensOut: 0, noTokens: 0, ms: 0, noTime: 0 });
    }
    const row = rows.get(key);
    const tokensIn = amount(entry.tokensIn);
    const tokensOut = amount(entry.tokensOut);
    const ms = timeOf(entry);
    row.questions += 1;
    if (entry.ok === false) row.errors += 1;
    if (fn === 'direct') row.noModel += 1;
    else if (tokensIn === null || tokensOut === null) row.noTokens += 1;
    row.tokensIn += tokensIn || 0;
    row.tokensOut += tokensOut || 0;
    if (ms === null) row.noTime += 1;
    else row.ms += Math.round(ms);
  });
  return [...rows.values()];
}

function writeDay(day, rows) {
  fs.mkdirSync(USAGE_DIR, { recursive: true });
  const file = path.join(USAGE_DIR, `${day}.json`);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ version: 1, day, rows }), 'utf8');
  fs.renameSync(`${file}.tmp`, file);
}

function summarizeClosedDays() {
  if (!fs.existsSync(LOGS_DIR)) return;
  const current = today();
  for (const name of fs.readdirSync(LOGS_DIR)) {
    const day = LOG_NAME.exec(name)?.[1];
    if (!day || day >= current || fs.existsSync(path.join(USAGE_DIR, `${day}.json`))) continue;
    try {
      writeDay(day, rowsFromLog(path.join(LOGS_DIR, name)));
    } catch (err) {
      console.warn(`[usage] no se pudo resumir ${day}:`, err.message);
    }
  }
}

function savedRows(day) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(USAGE_DIR, `${day}.json`), 'utf8'));
    return data.version === 1 && Array.isArray(data.rows) ? data.rows : [];
  } catch (err) {
    console.warn(`[usage] resumen ilegible de ${day}:`, err.message);
    return [];
  }
}

function dayNumber(value) {
  if (typeof value !== 'string' || !DAY.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) return null;
  return time / 86400000;
}

function isValidRange(from, to) {
  const first = dayNumber(from);
  const last = dayNumber(to);
  return first !== null && last !== null && first <= last && last - first < MAX_RANGE_DAYS;
}

function getUsage(from, to) {
  summarizeClosedDays();
  const current = today();
  const rows = [];
  const add = (day, list) => list.forEach((row) => rows.push({ day, ...row }));
  if (fs.existsSync(USAGE_DIR)) {
    for (const name of fs.readdirSync(USAGE_DIR).sort()) {
      const day = USAGE_NAME.exec(name)?.[1];
      if (day && day >= from && day <= to && day < current) add(day, savedRows(day));
    }
  }
  const log = path.join(LOGS_DIR, `requests-${current}.jsonl`);
  if (current >= from && current <= to && fs.existsSync(log)) add(current, rowsFromLog(log));
  return { rows, today: current };
}

module.exports = { summarizeClosedDays, getUsage, isValidRange };
