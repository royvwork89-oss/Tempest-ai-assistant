'use strict';

function trimHistory(messages, maxHistoryTokens, countTokens) {
  if (!maxHistoryTokens) return messages;
  const system = messages.filter((m) => m.role === 'system');
  const history = messages.filter((m) => m.role !== 'system');
  const lastIndex = history.map((m) => m.role).lastIndexOf('user');
  if (lastIndex === -1) return messages;
  const past = history.slice(0, lastIndex);
  const pairs = [];
  for (let i = 0; i < past.length; i++) {
    if (past[i].role === 'user' && past[i + 1] && past[i + 1].role === 'assistant') {
      pairs.push([past[i], past[i + 1]]);
      i++;
    }
  }
  const kept = [];
  let used = 0;
  for (let i = pairs.length - 1; i >= 0; i--) {
    const cost = countTokens(pairs[i][0].content) + countTokens(pairs[i][1].content);
    if (used + cost > maxHistoryTokens) break;
    kept.unshift(...pairs[i]);
    used += cost;
  }
  return [...system, ...kept, history[lastIndex]];
}

module.exports = { trimHistory };
