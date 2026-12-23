'use strict';

const fs = require('fs');

function readWavMono(file) {
  const buffer = fs.readFileSync(file);
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`No es un WAV válido: ${file}`);
  }
  let format = null;
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') {
      format = { tag: buffer.readUInt16LE(body), channels: buffer.readUInt16LE(body + 2), rate: buffer.readUInt32LE(body + 4), bits: buffer.readUInt16LE(body + 14) };
      if (format.tag === 0xfffe && size >= 26) format.tag = buffer.readUInt16LE(body + 24);
    } else if (id === 'data') {
      if (!format) throw new Error(`WAV sin cabecera fmt: ${file}`);
      const end = Math.min(buffer.length, body + size);
      return { sampleRate: format.rate, samples: _decode(buffer, body, end, format) };
    }
    offset = body + size + (size % 2);
  }
  throw new Error(`WAV sin datos: ${file}`);
}

function _decode(buffer, start, end, { tag, channels, bits }) {
  const bytes = bits / 8;
  const frames = Math.floor((end - start) / (bytes * channels));
  const out = new Float32Array(frames);
  const sample = (position) => {
    if (tag === 3 && bits === 32) return buffer.readFloatLE(position);
    if (tag === 1 && bits === 16) return buffer.readInt16LE(position) / 32768;
    if (tag === 1 && bits === 24) return buffer.readIntLE(position, 3) / 8388608;
    if (tag === 1 && bits === 32) return buffer.readInt32LE(position) / 2147483648;
    throw new Error(`Formato de WAV no admitido (${tag}, ${bits} bits)`);
  };
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += sample(start + (i * channels + c) * bytes);
    out[i] = sum / channels;
  }
  return out;
}

function writeWavMono16(file, samples, sampleRate) {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const clipped = Math.max(-1, Math.min(1, samples[i]));
    data.writeInt16LE(Math.round(clipped * 32767), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([header, data]));
}

function resampleLinear(samples, fromRate, toRate) {
  if (fromRate === toRate) return samples;
  const length = Math.max(1, Math.round(samples.length * toRate / fromRate));
  const out = new Float32Array(length);
  const ratio = fromRate / toRate;
  for (let i = 0; i < length; i++) {
    const position = i * ratio;
    const index = Math.floor(position);
    const next = Math.min(samples.length - 1, index + 1);
    const fraction = position - index;
    out[i] = samples[Math.min(samples.length - 1, index)] * (1 - fraction) + samples[next] * fraction;
  }
  return out;
}

function buildTimeline(segments, { totalSeconds, sampleRate }) {
  const loaded = segments.map((segment) => {
    const wav = readWavMono(segment.path);
    return { start: segment.start, samples: resampleLinear(wav.samples, wav.sampleRate, sampleRate) };
  });
  const lastEnd = loaded.reduce((max, s) => Math.max(max, s.start + s.samples.length / sampleRate), 0);
  const timeline = new Float32Array(Math.ceil(Math.max(totalSeconds || 0, lastEnd) * sampleRate));
  for (const { start, samples } of loaded) {
    const from = Math.max(0, Math.round(start * sampleRate));
    for (let i = 0; i < samples.length && from + i < timeline.length; i++) timeline[from + i] += samples[i];
  }
  return timeline;
}

module.exports = { readWavMono, writeWavMono16, resampleLinear, buildTimeline };
