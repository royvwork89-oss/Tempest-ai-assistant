'use strict';

const REFERS_BACK_RE = /\b(?:hazlo|hazmelo|ponlo|ponmelo|pasalo|pasamelo|guardalo|exportalo|conviertelo|imprimelo|generalo|creamelo|resumelo|entregamelo|eso|esto|lo anterior|tu respuesta|la respuesta|lo de arriba|lo que (?:me )?(?:dijiste|escribiste|diste))\b/;
const TRANSFORM_RE = /\b(?:resum|traduc|traduz|corrig|corrij|amplia|mejora|reescrib|acorta|ordena)/;
const OWN_CONTENT_RE = /[:\n]|\bexplica/;
const OWN_TOPIC_RE = /\b(?:sobre|acerca de) (?!(?:eso|esto|lo anterior|lo de arriba|tu respuesta|la respuesta|lo que)\b)/;
const DOCUMENT_CARD = '📄 Documento generado';

const fold = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

function previousReply(history = []) {
  const found = [...history].reverse().find(m => m.role === 'assistant'
    && String(m.content || '').trim() && !String(m.content).startsWith(DOCUMENT_CARD));
  return found ? String(found.content).trim() : '';
}

const plainText = (text) => text
  .replace(/^```.*$/gm, '')
  .replace(/^#{1,6}\s+/gm, '')
  .replace(/\*\*(.+?)\*\*/g, '$1')
  .trim();

// Si el pedido apunta a lo ya conversado, el documento sale de la última respuesta.
function documentSource(prompt, history) {
  const text = fold(prompt);
  if (OWN_CONTENT_RE.test(text) || OWN_TOPIC_RE.test(text) || !REFERS_BACK_RE.test(text)) return null;
  const reply = previousReply(history);
  if (!reply) return null;
  return { text: plainText(reply), transform: TRANSFORM_RE.test(text) };
}

module.exports = { documentSource };
