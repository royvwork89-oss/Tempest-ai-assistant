'use strict';

const count = (value) => (Number.isInteger(value) && value > 0 ? value : null);

function readTokens(input, output) {
  return { input: count(input), output: count(output) };
}

function sumVisionTokens(attachments) {
  const seen = (attachments || []).filter((a) => a?.visionUsed);
  const sum = (key) => seen.reduce((total, a) => {
    const value = count(a.visionTokens?.[key]);
    return total === null || value === null ? null : total + value;
  }, 0);
  return { input: sum('input'), output: sum('output') };
}

module.exports = { readTokens, sumVisionTokens };
