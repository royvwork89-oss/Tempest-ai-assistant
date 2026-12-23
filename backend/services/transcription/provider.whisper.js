const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const childProcess = require('child_process');
const { promisify } = require('util');
const { createPercentReader } = require('./progress');
const { toWhisperArgument } = require('./whisper.argument');

const WHISPER_BIN = path.join(__dirname, '../../../whisper-bin/whisper-cli.exe');
const { getWhisperModelPath } = require('../localai/models.catalog');

function getMissingComponents() {
  const missing = [];
  if (!fs.existsSync(WHISPER_BIN)) missing.push('whisper-cli');
  if (!fs.existsSync(getWhisperModelPath())) missing.push('whisper-large-v3');
  return missing;
}

async function buildPromptArgs(prompt) {
  if (!prompt) return [];
  return ['--prompt', await toWhisperArgument(WHISPER_BIN, prompt), '--carry-initial-prompt'];
}

async function transcribeChunk(wavPath, { language = 'es', signal, onPercent, promptArgs = [] } = {}) {
  const filePath = typeof wavPath === 'object' ? wavPath.path : wavPath;
  const outputBase = filePath.replace(/\.wav$/i, '');

  const running = promisify(childProcess.execFile)(WHISPER_BIN, [
    '-m', getWhisperModelPath(),
    '-f', filePath,
    '-l', language,
    '--no-prints',
    '--print-progress',
    ...promptArgs,
    '-otxt',
    '-of', outputBase
  ], { maxBuffer: 10 * 1024 * 1024, signal });

  if (onPercent) running.child.stderr.on('data', createPercentReader(onPercent));
  await running;

  const txtPath = outputBase + '.txt';
  const text = await fsp.readFile(txtPath, 'utf8');
  await fsp.rm(txtPath, { force: true }).catch(() => {});

  return text.trim();
}

function parseSegmentsJson(jsonText, offsetSeconds = 0) {
  const data = JSON.parse(jsonText);
  const segments = (data.transcription || [])
    .map(item => ({
      start: Math.round(((item.offsets?.from || 0) / 1000 + offsetSeconds) * 1000) / 1000,
      end: Math.round(((item.offsets?.to || 0) / 1000 + offsetSeconds) * 1000) / 1000,
      text: String(item.text || '').trim()
    }))
    .filter(segment => segment.text);

  return { language: data.result?.language || null, segments };
}

async function transcribeSegments(wavPath, { language = 'auto', offsetSeconds = 0, signal, onPercent, promptArgs = [] } = {}) {
  const filePath = typeof wavPath === 'object' ? wavPath.path : wavPath;
  const outputBase = filePath.replace(/\.wav$/i, '') + '.segments';

  const running = promisify(childProcess.execFile)(WHISPER_BIN, [
    '-m', getWhisperModelPath(),
    '-f', filePath,
    '-l', language,
    '--no-prints',
    '--print-progress',
    ...promptArgs,
    '-oj',
    '-of', outputBase
  ], { maxBuffer: 10 * 1024 * 1024, signal });

  if (onPercent) running.child.stderr.on('data', createPercentReader(onPercent));
  await running;

  const jsonPath = outputBase + '.json';
  const text = await fsp.readFile(jsonPath, 'utf8');
  await fsp.rm(jsonPath, { force: true }).catch(() => {});

  return parseSegmentsJson(text, offsetSeconds);
}

module.exports = {
  id: 'whisper',
  WHISPER_BIN,
  getWhisperModelPath,
  getMissingComponents,
  buildPromptArgs,
  transcribeChunk,
  transcribeSegments,
  parseSegmentsJson
};
