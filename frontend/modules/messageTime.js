const MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
];

export function parseStamp(value) {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatTime(date) {
  const hours = date.getHours();
  const pad = (n) => String(n).padStart(2, '0');
  return `${hours % 12 || 12}:${pad(date.getMinutes())}:${pad(date.getSeconds())} ${hours < 12 ? 'a. m.' : 'p. m.'}`;
}

export function formatDay(date) {
  return `${date.getDate()} de ${MONTHS[date.getMonth()]} de ${date.getFullYear()}`;
}

export function dayBarPositions(values) {
  const bars = [];
  let previous = '';
  values.forEach((value, index) => {
    const date = parseStamp(value);
    if (!date) return;
    const label = formatDay(date);
    if (label !== previous) bars.push({ index, label });
    previous = label;
  });
  return bars;
}

export function stampRow(row, value) {
  const date = parseStamp(value);
  const label = row?.querySelector('.message-label');
  if (!date || !label) return;

  let time = label.querySelector('.message-time');
  if (!time) {
    time = document.createElement('span');
    time.className = 'message-time';
    label.appendChild(time);
  }
  time.textContent = ` · ${formatTime(date)}`;
  row.dataset.sentAt = date.toISOString();
}

export function syncDayBars(chatBox) {
  chatBox.querySelectorAll(':scope > .day-separator').forEach((bar) => bar.remove());
  const rows = [...chatBox.querySelectorAll(':scope > .message-row')]
    .filter((row) => row.querySelector('.message'));

  for (const { index, label } of dayBarPositions(rows.map((row) => row.dataset.sentAt))) {
    const bar = document.createElement('div');
    bar.className = 'day-separator';
    const text = document.createElement('span');
    text.textContent = label;
    bar.appendChild(text);
    chatBox.insertBefore(bar, rows[index]);
  }
}
