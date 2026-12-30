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

export function sumUsage(messages) {
  const total = { tokensIn: 0, tokensOut: 0, missing: 0 };
  let asked = null;
  for (const message of messages) {
    if (message?.role === 'user') {
      asked = amount(message.usage?.tokensIn);
      total.tokensIn += asked ?? 0;
    } else if (message?.role === 'assistant') {
      const answered = amount(message.usage?.tokensOut);
      total.tokensOut += answered ?? 0;
      if (asked === null || answered === null) total.missing += 1;
      asked = null;
    }
  }
  return total;
}

export function totalText({ tokensIn, tokensOut, missing }) {
  if (!tokensIn && !tokensOut) return '';
  const gap = missing === 1 ? '1 respuesta sin dato' : `${grouped(missing)} respuestas sin dato`;
  return `Tokens de este chat: ≈${grouped(tokensIn)} entrada · ≈${grouped(tokensOut)} salida${missing ? ` · incompleto: ${gap}` : ''}`;
}

const TOTAL_HINT = 'Suma aproximada de todas las consultas. La entrada incluye las instrucciones, el historial y los documentos que se reenvían en cada pregunta. '
  + 'No cuenta títulos automáticos ni resúmenes previos. «Sin dato»: mensajes o imágenes anteriores a esta función, análisis sin cifra del motor, documentos generados, respuestas detenidas o respuestas sin modelo.';

let turns = [];

function paintTotal() {
  const bar = document.getElementById('chatTokens');
  if (!bar) return;
  const text = totalText(sumUsage(turns));
  bar.textContent = text;
  bar.title = text ? TOTAL_HINT : '';
  bar.classList.toggle('hidden', !text);
}

export function setUsageTotal(messages) {
  turns = messages.map((message) => ({ role: message?.role, usage: message?.usage }));
  paintTotal();
}

export function addUsageTurn(usage) {
  turns.push({ role: 'user', usage }, { role: 'assistant', usage });
  paintTotal();
}
