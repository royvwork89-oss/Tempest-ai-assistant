const test = require('node:test');
const assert = require('node:assert');
const { createProgressTracker, createPercentReader } = require('../services/transcription/progress');

test('pondera el avance por la duración de cada fragmento', () => {
  let time = 0;
  const tracker = createProgressTracker([30, 90], () => time);

  assert.strictEqual(tracker.startChunk(30).remainingSeconds, null);
  time = 10000;
  assert.deepStrictEqual(tracker.finishChunk(), {
    stage: 'transcribing', percent: 25, elapsedSeconds: 10, remainingSeconds: 30
  });

  tracker.startChunk(90);
  time = 25000;
  assert.strictEqual(tracker.update(50).percent, 62);
});

test('no llega a 100 antes de generar el archivo', () => {
  const tracker = createProgressTracker([10], () => 0);
  tracker.startChunk(10);
  assert.strictEqual(tracker.finishChunk().percent, 99);
});

test('lee el porcentaje aunque la línea llegue partida', () => {
  const values = [];
  const read = createPercentReader(value => values.push(value));

  read('whisper_print_progress_callback: progr');
  read('ess =  61%\r\nwhisper_print_progress_callback: progress = 100%\r\n');

  assert.deepStrictEqual(values, [61, 100]);
});
