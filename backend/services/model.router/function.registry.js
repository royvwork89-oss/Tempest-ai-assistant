'use strict';

// Funciones de un perfil de modelo. Cada una se activa por separado; apagada,
// la atiende General (ver CLAUDE.md → "Funciones de modelo y disparadores").
const TRIGGERS = {
  codeHeavy: /arquitectura|refactor|rediseña|diseña|scaffold|migra|patrones?|system design|estructura del proyecto|múltiples archivos|varios archivos|genera.{0,20}archivos/i,
  codeFast: /función|funciones|método|métodos|snippet|implementa|endpoint|componente|clase|interface|helper|utilidad|script/i,
  explain: /explica|explicame|qué es|cómo funciona|por qué|diferencia|compara|ventajas|desventajas|analiza|describe|resumen|resume|qué significa/i
};

const IMAGE_VERBS = [
  'crea', 'créame', 'crear', 'genera', 'genérame', 'generar', 'realiza', 'realízame', 'realizar',
  'pinta', 'píntame', 'pintar', 'haz', 'hazme', 'hacer', 'produce', 'prodúceme'
];
const IMAGE_NOUNS = ['imagen', 'imágenes', 'imagenes', 'foto', 'fotos', 'fotografía', 'fotografías', 'ilustración', 'ilustraciones'];
const IMAGE_FIXED = ['dibuja', 'dibújame'];
const IMAGE_PHRASES = [
  `${IMAGE_VERBS.filter((v) => !/[áéíóú]|(ar|er)$/.test(v)).join(' / ')} + imagen, foto o ilustración`,
  ...IMAGE_FIXED
];
const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
TRIGGERS.imageGen = new RegExp(
  `(?<![\\p{L}])(?:(?:${IMAGE_VERBS.map(escapeRe).join('|')})(?:\\s+[^\\s]+){0,2}?\\s+(?:${IMAGE_NOUNS.map(escapeRe).join('|')})|${IMAGE_FIXED.map(escapeRe).join('|')})(?![\\p{L}])`,
  'iu'
);

const VIDEO_NOUNS = ['video', 'vídeo', 'videos', 'vídeos', 'clip', 'clips', 'animación', 'animacion'];
const VIDEO_FIXED = ['anímame', 'animame'];
const VIDEO_PHRASES = [
  `${IMAGE_VERBS.filter((v) => !/[áéíóú]|(ar|er)$/.test(v)).join(' / ')} + video, clip o animación`,
  'anímame'
];
TRIGGERS.videoGen = new RegExp(
  `(?<![\\p{L}])(?<!c[oó]mo\\s)(?:(?:${IMAGE_VERBS.map(escapeRe).join('|')})(?:\\s+[^\\s]+){0,2}?\\s+(?:${VIDEO_NOUNS.map(escapeRe).join('|')})|${VIDEO_FIXED.map(escapeRe).join('|')})(?![\\p{L}])`,
  'iu'
);

TRIGGERS.soundMute = /(?<![\p{L}])(?:sin\s+(?:sonido|audio)|(?<=(?:video|vídeo|clip)\s)mudo)(?![\p{L}])/iu;

// Intención del mensaje, comparada sin tildes: 'code', 'prose' (pide un texto) o null.
const PASTED_CODE_RE = /```|=>|\)\s*\{|\(\s*\);|\b(?:type|reference|syntax|range)error\b|\bconsole\.log\b|\btraceback\b|\bdef \w+\s*\(|\bprint\s*\(|\bclass \w+\s*[:(]|\bfor\s*\(\s*(?:let|var|int|const)\b/;
const CODE_TERMS = [
  'codigo(?!\\s+(?:postal|civil|penal|qr|de\\s+(?:conducta|etica|vestimenta|barras|descuento)))',
  'refactor\\w*', 'implementa(?:r|me|lo|la)?', 'endpoints?', 'apis?', 'backend', 'frontend',
  'middlewares?', 'microservicios?', 'webhooks?', 'crud', 'jwt', 'login', 'bases? de datos',
  'servidor(?:es)?(?! de (?:restaurante|mesa))', 'localhost', 'scripts?', 'snippets?', 'scaffold\\w*',
  'algoritmos?', 'regex', 'bugs?', 'tests? (?:unitarios?|de (?:integracion|unidad))', 'tests?(?! de )',
  'javascript', 'typescript', 'python', 'java', 'php', 'node(?:\\.?js)?', 'react', 'vue', 'angular',
  'express', 'html', 'css', 'sql', 'json', 'yaml', 'bash', 'docker(?:file)?', 'git', 'github', 'npm',
  'mysql', 'postgres(?:ql)?', 'mongo(?:db)?', 'sqlite', 'golang', 'c\\+\\+', 'c#', 'lenguaje c', 'en c(?!\\s+(?:mayor|menor)|[\\w+#/.-])', 'helper', 'hooks?',
  'usestate', 'bucles?', 'arrays?', 'consulta (?:sql|que (?:traiga|devuelva|obtenga))',
  'system design', 'patrones de diseno',
  'arquitectura (?:de|del|para) (?:(?:mi|la|el|un|una) )?(?:software|sistema|proyecto|app|aplicacion)', 'estructura del proyecto',
  '[\\w-]+\\.(?:jsx?|tsx?|py|java|c|cpp|h|cs|php|rb|go|rs|sh|sql|json|ya?ml|toml|html|s?css|vue|svelte)'
];
const CODE_VERBS = 'crea|genera|haz|escrib[ei]|construye|desarrolla|programa|corrige|arregla|agrega|anade|modifica|actualiza|disena|redisena|crear|generar|hacer|escribir|construir|desarrollar|programar|corregir|arreglar|agregar|anadir|modificar|actualizar|disenar|redisenar|optimiza|optimizar|depura|depurar|simplifica|simplificar';
const CODE_PURPOSES = 'validar|calcular|ordenar|manejar|gestionar|obtener|guardar|leer|sumar|convertir|buscar|crear|eliminar|actualizar|conectar|enviar|filtrar|parsear';
const CODE_OBJECTS = `funcion(?:es)?(?! de teatro)|clases?(?! de)(?! para (?!(?:${CODE_PURPOSES})\\b))|metodos?(?! de)(?! para (?!(?:${CODE_PURPOSES})\\b))|juego (?:de (?:la )?)?(?:serpiente|snake|tetris|pong|ajedrez|memoria|ahorcado)|componentes?|app|aplicacion|(?:pagina|sitio) web|landing|calculadora|videojuego|bot|programa (?:que|en|para (?:${CODE_PURPOSES}))|ruta (?:get|post|put|patch|delete|/)`;
const PROSE_OBJECTS = 'correos?|e-?mails?|mails?|cartas?|poemas?|cuentos?|historias?|ensayos?|articulos?|discursos?|invitacion(?:es)?|guion(?:es)?|publicacion(?:es)?';

const VERB = `\\b(?:${CODE_VERBS})(?:me|nos|les?|l[oa]s?|mel[oa])?\\b`;
const CODE_VERB_RE = new RegExp(VERB);
const CODE_TERM_RE = new RegExp(`\\b(?:${CODE_TERMS.join('|')})(?!\\w)`);
const CODE_OBJECT_RE = new RegExp(
  `${VERB}(?:(?:\\s+(?!(?:sobre|de|del)\\b)\\S+){0,2}?\\s+(?:${CODE_OBJECTS})` +
  `|(?:\\s+(?!sobre\\b)\\S+){0,3}?\\s+(?:boton(?:es)?|formularios?))(?!\\w)` +
  `|\\b(?:dame|necesito|quiero)\\s+una?\\s+(?:funcion(?! de teatro)|componente|(?:clase|metodo) que)\\b`);
const PROSE_RE = new RegExp(
  `\\b(?:crea|genera|haz|escrib[ei]|redacta|prepara|crear|generar|hacer|escribir|redactar|preparar)(?:me|nos|les?)?` +
  `(?:\\s+(?:una?|el|la|los|las|unos|unas|mi|este|esta|otr[oa]))?(?:\\s+(?!(?:sobre|de|del|que|para)\\b)\\S+){0,2}?` +
  `\\s+(${PROSE_OBJECTS})\\b`);
const CODE_LANGUAGE_RE = /\b(?:en|con|usando) (?:html|css|react|javascript|python|java|php|vue|angular|sql|json)\b/;

const fold = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function codeIntent(message) {
  const t = fold(message);
  if (PASTED_CODE_RE.test(t)) return 'code';
  const starts = [CODE_TERM_RE.exec(t), CODE_OBJECT_RE.exec(t)].filter(Boolean).map((m) => m.index);
  const codeAt = starts.length ? Math.min(...starts) : Infinity;
  const prose = PROSE_RE.exec(t);
  if (prose) {
    const nounAt = prose.index + prose[0].length - prose[1].length;
    return codeAt < nounAt || CODE_LANGUAGE_RE.test(t) ? 'code' : 'prose';
  }
  return codeAt === Infinity ? null : 'code';
}

const hasCodeVerb = (message) => CODE_VERB_RE.test(fold(message));

const CHAT_ENGINES = ['node-llama-cpp', 'ollama', 'localai'];

const words = (regex) => regex.source.split('|').map((w) => w.replace('.{0,20}', ' … ').replace('patrones?', 'patrón'));

const FUNCTIONS = [
  { key: 'general', label: 'General', kind: 'chat', engines: CHAT_ENGINES, whenOff: null,
    taskProfiles: ['general'], aliases: ['general-fast', 'general-standard', 'fallback'],
    triggers: [], signals: ['Todo lo que no activa otra función'] },
  { key: 'codeFast', label: 'Código rápido', kind: 'chat', engines: CHAT_ENGINES, whenOff: 'general',
    taskProfiles: ['coder-fast'], aliases: ['coder-fast'],
    triggers: words(TRIGGERS.codeFast), signals: ['Modo código sin señales de complejidad', '«función», «clase», «método» o «componente» solo cuentan si el mensaje o el proyecto son de código'] },
  { key: 'codeHeavy', label: 'Código pesado', kind: 'chat', engines: CHAT_ENGINES, whenOff: 'general',
    taskProfiles: ['coder-heavy'], aliases: ['coder-heavy'],
    triggers: words(TRIGGERS.codeHeavy), signals: ['Modo código con mucho contexto'] },
  { key: 'patch', label: 'Parche', kind: 'chat', engines: CHAT_ENGINES, whenOff: 'general',
    taskProfiles: ['coder-patch'], aliases: ['coder-patch'],
    triggers: [], signals: ['Modo código en patch'] },
  { key: 'explain', label: 'Explicación', kind: 'chat', engines: CHAT_ENGINES, whenOff: 'general',
    taskProfiles: ['explain'], aliases: ['explain-deep'],
    triggers: words(TRIGGERS.explain), signals: ['Modo explicar', 'Pedido de código en un proyecto sobre todo documental'] },
  { key: 'documents', label: 'Documentos', kind: 'chat', engines: CHAT_ENGINES, whenOff: 'general',
    taskProfiles: ['doc-read', 'large-context'], aliases: ['doc-read', 'large-context'],
    triggers: [], signals: ['Documentos en el chat', 'Adjunto que no cabe en la ventana normal'] },
  { key: 'docSearch', label: 'Búsqueda en documentos', kind: 'embedding', engines: ['node-llama-cpp'], whenOff: 'lexical',
    taskProfiles: ['doc-search'], aliases: [],
    triggers: [], signals: ['Pregunta concreta sobre un documento largo del chat'] },
  { key: 'vision', label: 'Visión', kind: 'vision', engines: ['ollama', 'python'], whenOff: 'ocr',
    taskProfiles: ['visual'], aliases: ['visual'],
    triggers: [], signals: ['Imagen adjunta'] },
  { key: 'imageGen', label: 'Generar imagen', kind: 'image', engines: ['python'], whenOff: 'notice', forceable: true,
    taskProfiles: ['image-gen'], aliases: [],
    triggers: IMAGE_PHRASES, signals: ['Mensaje sin adjuntos que pide crear una imagen'] },
  { key: 'videoGen', label: 'Crear video', kind: 'video', engines: ['python'], whenOff: 'notice', forceable: true,
    taskProfiles: ['video-gen'], aliases: [],
    triggers: VIDEO_PHRASES, signals: ['Mensaje sin adjuntos que pide crear un video'] },
  { key: 'videoSound', label: 'Sonido para video', kind: 'audio', engines: ['python'], whenOff: 'notice',
    taskProfiles: ['video-sound'], aliases: [],
    triggers: [], signals: ['Todo video de «Crear video», salvo que el mensaje diga «sin sonido», «sin audio» o «video mudo»'] },
  { key: 'dubbing', label: 'Doblar audio', kind: 'voice', engines: ['python'], whenOff: 'notice',
    taskProfiles: ['dubbing'], aliases: [],
    triggers: [], signals: ['Entrada «Doblar audio» del menú «+»'] }
];

const FUNCTION_KEYS = FUNCTIONS.map((f) => f.key);
const FORCEABLE_KEYS = FUNCTIONS.filter((f) => f.forceable).map((f) => f.key);

function functionForTask(taskProfile) {
  return (FUNCTIONS.find((f) => f.taskProfiles.includes(taskProfile)) || FUNCTIONS[0]).key;
}

// Perfiles guardados con la función única "code" (esquema 1).
function normalizeFunctions(functions) {
  if (!functions || typeof functions !== 'object' || !functions.code) return functions;
  const { code, ...rest } = functions;
  for (const key of ['codeFast', 'codeHeavy', 'patch']) {
    if (!rest[key]) rest[key] = JSON.parse(JSON.stringify(code));
  }
  return rest;
}

module.exports = { FUNCTIONS, FUNCTION_KEYS, FORCEABLE_KEYS, TRIGGERS, functionForTask, normalizeFunctions, codeIntent, hasCodeVerb };
