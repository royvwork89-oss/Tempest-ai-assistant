'use strict';

const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { FFMPEG_BIN } = require('./mixer');

const execFileAsync = promisify(execFile);
const FFPROBE_BIN = path.join(path.dirname(FFMPEG_BIN), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
const REFERENCE_RATE = 24000;

async function probe(file, { signal } = {}) {
  const { stdout } = await execFileAsync(FFPROBE_BIN, [
    '-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', file
  ], { signal, maxBuffer: 4 * 1024 * 1024 });
  const info = JSON.parse(stdout || '{}');
  const types = (info.streams || []).map((s) => s.codec_type);
  const duration = Number(info.format && info.format.duration);
  if (!(duration > 0)) throw new Error('No se pudo leer la duración del archivo');
  return { duration, hasVideo: types.includes('video'), hasAudio: types.includes('audio') };
}

async function extractSourceAudio(input, output, { signal } = {}) {
  await execFileAsync(FFMPEG_BIN, ['-y', '-loglevel', 'error', '-i', input, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', output], { signal });
  return output;
}

async function extractReference(input, output, { start = 0, seconds = 10, signal } = {}) {
  await execFileAsync(FFMPEG_BIN, [
    '-y', '-loglevel', 'error', '-ss', String(Math.max(0, start)), '-t', String(seconds), '-i', input,
    '-vn', '-ac', '1', '-ar', String(REFERENCE_RATE), '-c:a', 'pcm_s16le', output
  ], { signal });
  return output;
}

function pickReferenceWindow(segments, { seconds = 10 } = {}) {
  if (!segments.length) return { start: 0, seconds };
  const best = segments.reduce((top, s) => (s.end - s.start > top.end - top.start ? s : top), segments[0]);
  return { start: best.start, seconds: Math.max(3, Math.min(seconds, best.end - best.start)) };
}

module.exports = { FFPROBE_BIN, probe, extractSourceAudio, extractReference, pickReferenceWindow };
