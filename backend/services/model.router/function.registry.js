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

const CHAT_ENGINES = ['node-llama-cpp', 'ollama', 'localai'];

const words = (regex) => regex.source.split('|').map((w) => w.replace('.{0,20}', ' … ').replace('patrones?', 'patrón'));

const FUNCTIONS = [
  { key: 'general', label: 'General', kind: 'chat', engines: CHAT_ENGINES, whenOff: null,
    taskProfiles: ['general'], aliases: ['general-fast', 'general-standard', 'fallback'],
    triggers: [], signals: ['Todo lo que no activa otra función'] },
  { key: 'codeFast', label: 'Código rápido', kind: 'chat', engines: CHAT_ENGINES, whenOff: 'general',
    taskProfiles: ['coder-fast'], aliases: ['coder-fast'],
    triggers: words(TRIGGERS.codeFast), signals: ['Modo código sin señales de complejidad'] },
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

module.exports = { FUNCTIONS, FUNCTION_KEYS, FORCEABLE_KEYS, TRIGGERS, functionForTask, normalizeFunctions };
