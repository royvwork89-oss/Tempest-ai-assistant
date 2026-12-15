const MISSING_SPACE_RE = /([,;!?])(?=[\p{L}¿¡])|((?<=\p{L}{2})\.)(?=[\p{Lu}¿¡])/gu;
const PARAGRAPH_RE = /(?<!(?<!\p{L})(?:\p{L}|Sr|Sra|Dr|Dra|Lic|Ing|EE|UU|núm|pág|aprox)(?=\.))([.!?…])\s+(?=[\p{Lu}\p{N}¿¡"«(])/gu;

function cleanTranscriptText(text) {
  return text
    .replace(/\s+/g, ' ')
    .replace(MISSING_SPACE_RE, (match) => `${match} `)
    .replace(/([¿¡])\s+/g, '$1')
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(PARAGRAPH_RE, '$1\n\n')
    .trim();
}

module.exports = { cleanTranscriptText };
