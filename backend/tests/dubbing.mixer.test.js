'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const mixer = require('../services/dubbing/mixer');
const wav = require('../services/dubbing/wav.util');

const HAS_FFMPEG = fs.existsSync(mixer.FFMPEG_BIN);
const FFPROBE = path.join(path.dirname(mixer.FFMPEG_BIN), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');

test('planFit: cabe, se acelera o hay que acortar', () => {
  assert.deepStrictEqual(mixer.planFit(2, 3), { action: 'keep', tempo: 1, needsReview: false });
  assert.deepStrictEqual(mixer.planFit(3.3, 3), { action: 'speed', tempo: 1.1, needsReview: false });
  const tight = mixer.planFit(3.6, 3);
  assert.strictEqual(tight.action, 'speed');
  assert.strictEqual(tight.tempo, 1.2);
  assert.strictEqual(tight.needsReview, true);
  const long = mixer.planFit(5, 3);
  assert.strictEqual(long.action, 'shorten');
  assert.strictEqual(long.tempo, 1.3);
  assert.strictEqual(mixer.planFit(3.8, 3, { maxTempo: 1.5 }).action, 'speed');
});

test('containerFor respeta la extensión y cae a mp4 o wav si no la soporta', () => {
  assert.strictEqual(mixer.containerFor('.MKV', true).muxer, 'matroska');
  assert.strictEqual(mixer.containerFor('.avi', true).ext, 'mp4');
  assert.strictEqual(mixer.containerFor('.mp3', false).ext, 'mp3');
  assert.strictEqual(mixer.containerFor('.xyz', false).ext, 'wav');
  assert.strictEqual(mixer.containerFor('.mp4', false).ext, 'wav');
});

test('duckIntervals cubre toda la frase original aunque el doblaje sea más corto', () => {
  const spans = mixer.duckIntervals([{ start: 1, duration: 1, until: 4 }]);
  assert.ok(spans[0][1] >= 4);
});

test('duckIntervals une frases cercanas y deja margen', () => {
  const spans = mixer.duckIntervals([{ start: 1, duration: 2 }, { start: 3.2, duration: 1 }, { start: 10, duration: 1 }]);
  assert.strictEqual(spans.length, 2);
  assert.ok(Math.abs(spans[0][0] - 0.85) < 1e-9);
  assert.ok(Math.abs(spans[0][1] - 4.45) < 1e-9);
});

test('el guion de filtros baja el original solo mientras habla la voz y evita saturar', () => {
  const script = mixer.buildFilterScript({ segments: [{ path: 'a', start: 1.5, duration: 2 }, { path: 'b', start: 6, duration: 1 }], backgroundDb: -18 });
  assert.match(script, /\[0:a\].*volume=-18dB:enable='between\(t,1\.35,3\.75\)\+between\(t,5\.85,7\.25\)'\[bg\]/);
  assert.match(script, /\[1:a\].*apad\[voice\]/);
  assert.match(script, /amix=inputs=2:duration=first/);
  assert.ok(!script.includes('normalize'));
  assert.match(script, /volume=2,alimiter/);
  const voiceOnly = mixer.buildFilterScript({ segments: [{ path: 'a', start: 0, duration: 1 }], hasOriginalAudio: false });
  assert.ok(!voiceOnly.includes('[0:a]'));
  assert.throws(() => mixer.buildFilterScript({ segments: [] }), /No hay frases/);
});

test('los argumentos copian el video y quitan el video si la salida es solo audio', () => {
  const base = { inputPath: 'in.mp4', voicePath: 'v.wav', outputPath: 'o.part', scriptPath: 's.txt', hasVideo: true };
  const video = mixer.buildMixArgs({ ...base, container: mixer.containerFor('.mp4', true) });
  assert.ok(video.join(' ').includes('-map 0:v:0 -c:v copy'));
  assert.ok(video.join(' ').includes('-c:a aac'));
  const audio = mixer.buildMixArgs({ ...base, container: mixer.containerFor('.wav', false) });
  assert.ok(audio.includes('-vn'));
  assert.ok(!audio.includes('copy'));
});

test('la línea de tiempo coloca cada voz en su instante y suma sin pasarse', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-wav-'));
  try {
    const one = path.join(dir, 'a.wav');
    const two = path.join(dir, 'b.wav');
    wav.writeWavMono16(one, new Float32Array(100).fill(0.5), 1000);
    wav.writeWavMono16(two, new Float32Array(100).fill(0.25), 500);
    const timeline = wav.buildTimeline([{ path: one, start: 1 }, { path: two, start: 1.05 }], { totalSeconds: 3, sampleRate: 1000 });
    assert.strictEqual(timeline.length, 3000);
    assert.ok(Math.abs(timeline[500]) < 1e-6);
    assert.ok(Math.abs(timeline[1010] - 0.5) < 1e-3);
    assert.ok(Math.abs(timeline[1060] - 0.75) < 1e-3);
    assert.ok(Math.abs(timeline[2500]) < 1e-6);
    const back = wav.readWavMono(one);
    assert.strictEqual(back.sampleRate, 1000);
    assert.strictEqual(back.samples.length, 100);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('mixDub usa el ejecutor, reporta avance y deja solo el archivo final', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-mix-'));
  try {
    const voice = path.join(dir, 'v.wav');
    wav.writeWavMono16(voice, new Float32Array(2400).fill(0.1), 24000);
    const output = path.join(dir, 'salida.wav');
    const seen = [];
    let args = null;
    const result = await mixer.mixDub({
      inputPath: 'in.wav', outputPath: output, hasVideo: false, totalSeconds: 10, workDir: dir,
      segments: [{ path: voice, start: 0, duration: 0.1 }],
      onProgress: (p) => seen.push(p),
      run: async (bin, a, options) => { args = a; options.onSeconds(5); fs.writeFileSync(a[a.length - 1], 'x'); }
    });
    assert.strictEqual(result.outputPath, output);
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['salida.wav', 'v.wav']);
    assert.deepStrictEqual(seen, [0.5, 1]);
    assert.strictEqual(args[args.length - 1], `${output}.part`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('mixDub con ffmpeg real: mezcla dos voces sobre un audio y conserva la duración', { skip: !HAS_FFMPEG }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-mix-real-'));
  try {
    const tone = (name, freq, seconds) => {
      const file = path.join(dir, name);
      execFileSync(mixer.FFMPEG_BIN, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=${seconds}`, '-ar', '24000', '-ac', '1', file]);
      return file;
    };
    const original = tone('original.wav', 220, 6);
    const v1 = tone('v1.wav', 440, 1.5);
    const v2 = tone('v2.wav', 660, 1.5);
    const fitted = path.join(dir, 'v2-rapido.wav');
    await mixer.fitSegmentFile({ input: v2, output: fitted, tempo: 1.2 });
    const output = path.join(dir, 'doblado.mp3');
    const progress = [];
    await mixer.mixDub({
      inputPath: original, outputPath: output, hasVideo: false, totalSeconds: 6, workDir: dir,
      segments: [{ path: v1, start: 0.5, duration: 1.5 }, { path: fitted, start: 3, duration: 1.25 }],
      onProgress: (p) => progress.push(p)
    });
    const seconds = Number(execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', output]).toString().trim());
    assert.ok(seconds > 5.8 && seconds < 6.4, `duración ${seconds}`);
    assert.strictEqual(progress[progress.length - 1], 1);
    assert.ok(!fs.existsSync(`${output}.part`));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('con ffmpeg real el original baja 18 dB solo mientras habla la voz y vuelve después', { skip: !HAS_FFMPEG }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-duck-'));
  try {
    const original = path.join(dir, 'in.wav');
    execFileSync(mixer.FFMPEG_BIN, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=8', original]);
    const silence = path.join(dir, 'v.wav');
    wav.writeWavMono16(silence, new Float32Array(48000), 24000);
    const output = path.join(dir, 'out.wav');
    await mixer.mixDub({ inputPath: original, outputPath: output, hasVideo: false, totalSeconds: 8, workDir: dir, backgroundDb: -18, segments: [{ path: silence, start: 3, duration: 2 }] });
    const level = (start) => {
      const out = require('child_process').spawnSync(mixer.FFMPEG_BIN, ['-ss', String(start), '-t', '1', '-i', output, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
      return Number(/mean_volume: (-?[\d.]+)/.exec(out)[1]);
    };
    const before = level(1);
    const during = level(3.5);
    const after = level(6.5);
    assert.ok(Math.abs((before - during) - 18) < 1.5, `bajó ${before - during} dB`);
    assert.ok(Math.abs(after - before) < 1, `volvió a ${after} dB`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
