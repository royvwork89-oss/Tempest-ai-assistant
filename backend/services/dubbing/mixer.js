'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { tempoFor } = require('./segments');
const { writeWavMono16, buildTimeline } = require('./wav.util');

const FFMPEG_BIN = path.join(__dirname, '../../../ffmpeg-bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
const SAMPLE_RATE = 48000;
const TIMELINE_RATE = 24000;
const DUCK_LEAD_SECONDS = 0.15;
const DUCK_TAIL_SECONDS = 0.25;

const VIDEO_CONTAINERS = {
  mp4: { muxer: 'mp4', audio: ['-c:a', 'aac', '-b:a', '192k'], extra: ['-movflags', '+faststart'] },
  m4v: { muxer: 'mp4', audio: ['-c:a', 'aac', '-b:a', '192k'], extra: ['-movflags', '+faststart'] },
  mov: { muxer: 'mov', audio: ['-c:a', 'aac', '-b:a', '192k'], extra: [] },
  mkv: { muxer: 'matroska', audio: ['-c:a', 'aac', '-b:a', '192k'], extra: [] }
};
const AUDIO_CONTAINERS = {
  wav: { muxer: 'wav', audio: ['-c:a', 'pcm_s16le'], extra: [] },
  mp3: { muxer: 'mp3', audio: ['-c:a', 'libmp3lame', '-b:a', '192k'], extra: [] },
  m4a: { muxer: 'ipod', audio: ['-c:a', 'aac', '-b:a', '192k'], extra: [] },
  flac: { muxer: 'flac', audio: ['-c:a', 'flac'], extra: [] },
  ogg: { muxer: 'ogg', audio: ['-c:a', 'libvorbis', '-q:a', '5'], extra: [] }
};

function containerFor(extension, hasVideo) {
  const wanted = String(extension || '').replace(/^\./, '').toLowerCase();
  if (hasVideo) {
    const found = VIDEO_CONTAINERS[wanted];
    return { ext: found ? wanted : 'mp4', video: true, ...(found || VIDEO_CONTAINERS.mp4) };
  }
  const found = AUDIO_CONTAINERS[wanted];
  return { ext: found ? wanted : 'wav', video: false, ...(found || AUDIO_CONTAINERS.wav) };
}

function planFit(realSeconds, slotSeconds, options = {}) {
  const fit = tempoFor(realSeconds, slotSeconds, options);
  if (fit.tempo === 1 && fit.fits) return { action: 'keep', tempo: 1, needsReview: false };
  if (!fit.fits) return { action: 'shorten', tempo: fit.tempo, needsReview: true };
  return { action: 'speed', tempo: fit.tempo, needsReview: fit.needsReview };
}

function fitArgs(input, output, tempo) {
  return ['-y', '-loglevel', 'error', '-i', input, '-filter:a', `atempo=${tempo}`, '-c:a', 'pcm_s16le', output];
}

function duckIntervals(segments, { lead = DUCK_LEAD_SECONDS, tail = DUCK_TAIL_SECONDS } = {}) {
  const spans = segments
    .map((s) => [Math.max(0, s.start - lead), Math.max(s.start + s.duration, s.until || 0) + tail])
    .sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([...span]);
  }
  return merged;
}

const sec = (value) => (Math.round(value * 1000) / 1000).toString();

function buildFilterScript({ segments, backgroundDb = -18, hasOriginalAudio = true }) {
  if (!segments.length) throw new Error('No hay frases para mezclar');
  const stereo = `aresample=${SAMPLE_RATE},aformat=channel_layouts=stereo`;
  if (!hasOriginalAudio) return `[1:a]${stereo},alimiter=limit=0.95[out]`;
  const spans = duckIntervals(segments);
  const enable = spans.map(([from, to]) => `between(t,${sec(from)},${sec(to)})`).join('+');
  return [
    `[0:a]${stereo},volume=${backgroundDb}dB:enable='${enable}'[bg]`,
    `[1:a]${stereo},apad[voice]`,
    '[bg][voice]amix=inputs=2:duration=first[mix]',
    '[mix]volume=2,alimiter=limit=0.95[out]'
  ].join(';\n');
}

function buildMixArgs({ inputPath, voicePath, outputPath, scriptPath, container, hasVideo }) {
  const args = ['-y', '-loglevel', 'error', '-progress', 'pipe:1', '-nostats', '-i', inputPath, '-i', voicePath];
  args.push('-filter_complex_script', scriptPath, '-map', '[out]');
  if (hasVideo && container.video) args.push('-map', '0:v:0', '-c:v', 'copy');
  else args.push('-vn');
  args.push(...container.audio, '-ar', String(SAMPLE_RATE), ...container.extra, '-f', container.muxer, outputPath);
  return args;
}

function runFfmpeg(ffmpeg, args, { signal, onSeconds } = {}) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(Object.assign(new Error('Cancelado'), { name: 'AbortError' }));
    const proc = spawn(ffmpeg, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let errors = '';
    let buffer = '';
    proc.stderr.on('data', (chunk) => { errors = (errors + chunk).slice(-2000); });
    proc.stdout.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines) {
        const match = /^out_time_us=(\d+)/.exec(line);
        if (match && onSeconds) onSeconds(Number(match[1]) / 1e6);
      }
    });
    const abort = () => { proc.kill(); };
    if (signal) signal.addEventListener('abort', abort, { once: true });
    proc.once('error', (err) => { if (signal) signal.removeEventListener('abort', abort); reject(err); });
    proc.once('close', (code) => {
      if (signal) signal.removeEventListener('abort', abort);
      if (signal && signal.aborted) return reject(Object.assign(new Error('Cancelado'), { name: 'AbortError' }));
      if (code === 0) return resolve();
      reject(new Error(`ffmpeg terminó con código ${code}: ${errors.trim().slice(-400)}`));
    });
  });
}

async function fitSegmentFile({ ffmpeg = FFMPEG_BIN, input, output, tempo, run = runFfmpeg, signal }) {
  await run(ffmpeg, fitArgs(input, output, tempo), { signal });
  return output;
}

async function mixDub({
  ffmpeg = FFMPEG_BIN, inputPath, outputPath, segments, backgroundDb = -18, hasVideo, hasOriginalAudio = true,
  totalSeconds = 0, workDir, onProgress, signal, run = runFfmpeg
}) {
  const container = containerFor(path.extname(outputPath), hasVideo);
  fs.mkdirSync(workDir, { recursive: true });
  const stamp = `${process.pid}-${Date.now()}`;
  const scriptPath = path.join(workDir, `mix-${stamp}.txt`);
  const voicePath = path.join(workDir, `voice-${stamp}.wav`);
  writeWavMono16(voicePath, buildTimeline(segments, { totalSeconds, sampleRate: TIMELINE_RATE }), TIMELINE_RATE);
  fs.writeFileSync(scriptPath, buildFilterScript({ segments, backgroundDb, hasOriginalAudio }), 'utf8');
  const partial = `${outputPath}.part`;
  const args = buildMixArgs({ inputPath, voicePath, outputPath: partial, scriptPath, container, hasVideo });
  try {
    await run(ffmpeg, args, {
      signal,
      onSeconds: (seconds) => { if (onProgress && totalSeconds > 0) onProgress(Math.min(1, seconds / totalSeconds)); }
    });
    fs.renameSync(partial, outputPath);
    if (onProgress) onProgress(1);
    return { outputPath, ext: container.ext };
  } finally {
    fs.rmSync(scriptPath, { force: true });
    fs.rmSync(voicePath, { force: true });
    fs.rmSync(partial, { force: true });
  }
}

module.exports = {
  FFMPEG_BIN,
  SAMPLE_RATE,
  containerFor,
  planFit,
  fitArgs,
  duckIntervals,
  buildFilterScript,
  buildMixArgs,
  runFfmpeg,
  fitSegmentFile,
  mixDub
};
