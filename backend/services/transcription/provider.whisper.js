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

module.exports = {
  id: 'whisper',
  WHISPER_BIN,
  getWhisperModelPath,
  getMissingComponents,
  buildPromptArgs,
  transcribeChunk
};
