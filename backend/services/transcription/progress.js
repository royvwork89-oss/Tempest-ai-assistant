const MIN_ELAPSED_MS = 5000;
const PERCENT_LINE_RE = /progress\s*=\s*(\d+)%/;

function createProgressTracker(durations, now = Date.now) {
  const total = durations.reduce((sum, value) => sum + value, 0);
  const startedAt = now();
  let done = 0;
  let current = 0;
  let fraction = 0;

  function snapshot() {
    const processed = done + current * fraction;
    const elapsed = now() - startedAt;
    const remainingSeconds = processed > 0 && elapsed >= MIN_ELAPSED_MS
      ? Math.round((elapsed / processed) * (total - processed) / 1000)
      : null;

    return {
      stage: 'transcribing',
      percent: total > 0 ? Math.min(99, Math.floor((processed / total) * 100)) : 0,
      elapsedSeconds: Math.round(elapsed / 1000),
      remainingSeconds
    };
  }

  return {
    startChunk(duration) {
      current = duration;
      fraction = 0;
      return snapshot();
    },
    update(percent) {
      fraction = Math.min(100, Math.max(0, percent)) / 100;
      return snapshot();
    },
    finishChunk() {
      done += current;
      current = 0;
      fraction = 0;
      return snapshot();
    }
  };
}

function createPercentReader(onPercent) {
  let pending = '';

  return data => {
    const lines = (pending + data).split('\n');
    pending = lines.pop();

    for (const line of lines) {
      const match = line.match(PERCENT_LINE_RE);
      if (match) onPercent(Number(match[1]));
    }
  };
}

module.exports = {
  createProgressTracker,
  createPercentReader
};
