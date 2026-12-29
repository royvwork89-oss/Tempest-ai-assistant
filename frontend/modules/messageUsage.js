const amount = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);

const grouped = (value) => String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');

function seconds(ms) {
  return ms < 1000 ? '<1 s' : `${grouped(ms / 1000)} s`;
}

export function usageText(usage, role) {
  if (!usage || typeof usage !== 'object') return '';
  if (role === 'user') {
    const tokensIn = amount(usage.tokensIn);
    return tokensIn === null ? '' : `≈${grouped(tokensIn)} entrada`;
  }
  const tokensOut = amount(usage.tokensOut);
  const ms = amount(usage.ms);
  return [
    tokensOut === null ? '' : `≈${grouped(tokensOut)} salida`,
    ms === null ? '' : seconds(ms)
  ].filter(Boolean).join(' · ');
}

export function showUsage(row, usage, role) {
  const actions = row?.querySelector('.message-actions');
  const text = usageText(usage, role);
  if (!actions || !text) return;

  let span = actions.querySelector('.message-usage');
  if (!span) {
    span = document.createElement('span');
    span.className = 'message-usage';
    actions.appendChild(span);
  }
  span.textContent = text;
}
