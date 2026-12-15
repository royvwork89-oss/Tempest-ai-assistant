const fs = require('fs');
const childProcess = require('child_process');
const { promisify } = require('util');
const settings = require('../settings.service');

const LANGUAGE_CODES = { es: 'es-ES', en: 'en-US', auto: 'auto' };
const OUT_OF_MEMORY = /out of memory|cuda[^\n]*memory|cudamalloc|\boom\b|insufficient[^\n]*memory|memoria/i;
const DEVICE_PATTERN = /^(cpu|cuda(:\d+)?)$/;

function getDefaultDevice() {
  return settings.getHardwareProfile() === 'laptop' ? 'cpu' : 'cuda:0';
}

function resolveDevice(device) {
  return DEVICE_PATTERN.test(device || '') ? device : getDefaultDevice();
}

function mapLanguage(language) {
  const key = String(language || 'auto').toLowerCase();
  return LANGUAGE_CODES[key] || language;
}

function getMissingComponents() {
  const missing = [];
  const exe = settings.getNemoSpeechExePath();
  const model = settings.getNemoSpeechModelPath();
  if (!exe || !fs.existsSync(exe)) missing.push('nemo-speech');
  if (!model || !fs.existsSync(model)) missing.push('nemo-asr-model');
  return missing;
}

async function buildPromptArgs() {
  return [];
}

function describeShape(value) {
  if (Array.isArray(value)) return 'array';
  if (value && typeof value === 'object') return Object.keys(value).join(', ') || 'objeto vacío';
  return typeof value;
}

function parseJsonOutput(stdout) {
  const raw = String(stdout || '').trim();
  const candidates = [raw];
  const lastLine = raw.split(/\r?\n/).filter(Boolean).pop();
  if (lastLine) candidates.push(lastLine);
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  if (first !== -1 && last > first) candidates.push(raw.slice(first, last + 1));

  let parsed;
  for (const candidate of candidates) {
    try {
      parsed = JSON.parse(candidate);
      break;
    } catch {}
  }
  if (parsed === undefined) {
    throw new Error('La salida de nemo-speech no es JSON válido');
  }

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    if (typeof parsed.text === 'string') return parsed.text.trim();
    if (Array.isArray(parsed.segments) && parsed.segments.every(s => s && typeof s.text === 'string')) {
      return parsed.segments.map(s => s.text.trim()).filter(Boolean).join(' ');
    }
  }
  throw new Error(`Formato de salida de nemo-speech no reconocido (claves: ${describeShape(parsed)})`);
}

function buildEnv() {
  const env = { ...process.env };
  if (process.env.MODELS_DIR) env.NEMO_SPEECH_MODEL_DIR = process.env.MODELS_DIR;
  return env;
}

async function runOnce(wavPath, language, device, signal) {
  const args = [
    'transcribe', wavPath,
    '--model', settings.getNemoSpeechModelPath(),
    '--language', mapLanguage(language),
    '--json',
    '--device', device
  ];
  const { stdout } = await promisify(childProcess.execFile)(settings.getNemoSpeechExePath(), args, {
    maxBuffer: 10 * 1024 * 1024,
    signal,
    env: buildEnv(),
    windowsHide: true
  });
  return parseJsonOutput(stdout);
}

function translateError(error) {
  if (error.code === 3) {
    const err = new Error('El modelo ASR de nemo-speech no está descargado');
    err.code = 'MODEL_NOT_DOWNLOADED';
    err.modelId = 'nemo-asr-model';
    return err;
  }
  if (error.code === 4) {
    const err = new Error('nemo-speech no soporta este modelo o su arquitectura. Revisá el archivo GGUF configurado');
    err.code = 'NEMO_UNSUPPORTED_MODEL';
    return err;
  }
  return error;
}

async function transcribeChunk(wavPath, { language = 'auto', signal, device } = {}) {
  const filePath = typeof wavPath === 'object' ? wavPath.path : wavPath;
  let currentDevice = resolveDevice(device);

  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await runOnce(filePath, language, currentDevice, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      const outputText = `${error.stderr || ''}\n${error.stdout || ''}`;
      if (error.code === 1 && attempt === 0 && currentDevice !== 'cpu' && OUT_OF_MEMORY.test(outputText)) {
        currentDevice = 'cpu';
        continue;
      }
      throw translateError(error);
    }
  }
}

module.exports = {
  id: 'nemo',
  getMissingComponents,
  buildPromptArgs,
  transcribeChunk,
  parseJsonOutput,
  mapLanguage
};
