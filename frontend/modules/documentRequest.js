const ORDERS = '(?:(?:genera|crea|haz|elabora|entrega|exporta|guarda|descarga|dame|pasa|pon|imprime|escribe|redacta|prepara|convierte)(?:me)?(?:lo|la)?)';
const VERBS = `(?:${ORDERS}|(?:generar|crear|hacer|elaborar|entregar|exportar|guardar|descargar|pasar|imprimir|convertir)(?:me)?(?:lo|la)?|(?:quiero|necesito)(?= (?:un|una) | (?:el|la) (?:documento|archivo) en )|(?<!\\bno )(?:quiero|necesito) que (?:me )?(?:lo |la )?(?:hagas|generes|crees|prepares|elabores|exportes))`;
const TARGETS = '\\.?(?:documento|archivo|fichero|pdf|docx|word|txt)\\b';
const INTRO = '(?<!\\b(?:de|sobre) )(?:un|una|en|como|formato|otro|nuevo)';
const REQUEST_RE = new RegExp(
  `\\b${VERBS}\\b(?:(?:\\s+\\S+){0,5}?\\s+${INTRO}\\s+|\\s+(?:el\\s+)?)${TARGETS}` +
  `|\\bresume(?:me)?(?:lo|la)?\\b(?:\\s+\\S+){0,5}?\\s+(?:en|como)\\s+(?:(?:un|formato)\\s+)?${TARGETS}`);
const CODE_REQUEST_RE = /\b(?:funcion|script|programa|codigo|clase|metodo|app|aplicacion|endpoint|componente)\b.*\b(?:que|para)\b/;
const QUESTION_RE = /^(?:(?:hola|oye)\W+)?(?:que (?:es|son|significa)|como|cual(?:es)?|para que|por que|explica(?:me)? (?:como|que))\b/;
const CHAINED_ORDER_RE = new RegExp(`\\b(?:y|luego|despues|ademas)\\s+${ORDERS}\\b`);

export function detectDocumentRequest(message) {
  const text = String(message || '')
    .split('\n')
    .filter(line => !line.startsWith('>'))
    .join('\n')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^[\s¿¡]+/, '');

  const request = REQUEST_RE.exec(text);
  if (!request || CODE_REQUEST_RE.test(request[0])) return null;
  if (QUESTION_RE.test(text) && !CHAINED_ORDER_RE.test(text)) return null;
  if (!/\b(?:pdf|docx|word|txt)\b/.test(text)) return null;

  let format = 'pdf';
  if (/\b(?:docx|word)\b/.test(text)) format = 'docx';
  if (/\btxt\b/.test(text)) format = 'txt';

  return { format };
}
