// Analiza los inputs del request y determina el perfil de tarea.
// NO sabe qué modelos existen — solo clasifica la tarea.
//
// Perfiles de tarea posibles:
//   general       → conversación, preguntas generales
//   explain       → explicaciones, análisis, comparaciones
//   coder-fast    → código simple: funciones, snippets, correcciones
//   coder-heavy   → código complejo: arquitectura, múltiples archivos, refactor
//   coder-patch   → diff/patch quirúrgico, modelo especializado
//   visual        → análisis de imagen con modelo multimodal (LLaVA)

'use strict';

const { TRIGGERS, FORCEABLE_KEYS, codeIntent } = require('./function.registry');

const HEAVY_CODE_TRIGGERS = TRIGGERS.codeHeavy;
const LIGHT_CODE_TRIGGERS = TRIGGERS.codeFast;
const EXPLAIN_TRIGGERS = TRIGGERS.explain;
const IMAGE_GEN_TRIGGERS = TRIGGERS.imageGen;
const VIDEO_GEN_TRIGGERS = TRIGGERS.videoGen;

// Umbral de contexto pesado: más de 20,000 chars totales
const HEAVY_CONTEXT_THRESHOLD = 20000;

const DOC_EXTENSIONS = new Set(['pdf','docx','doc','xlsx','xls','pptx','ppt','txt','md','csv','odt','rtf']);
const CODE_EXTENSIONS = new Set(['js','ts','jsx','tsx','py','java','go','rs','c','cpp','h','cs','php','rb','sh','bash','sql','json','yaml','yml','toml','ini','env','html','css','vue','svelte']);

function isDocumentContext(contextFileTypes = []) {
  const docCount  = contextFileTypes.filter(e => DOC_EXTENSIONS.has(e)).length;
  const codeCount = contextFileTypes.filter(e => CODE_EXTENSIONS.has(e)).length;
  return docCount > codeCount;
}

function hasCodeTypes(contextFileTypes = []) {
  return contextFileTypes.some(e => CODE_EXTENSIONS.has(e));
}

// Palabras de uso cotidiano: solas no bastan para elegir un modelo de código.
const AMBIGUOUS_CODE_WORDS = /^(?:diseña|métodos?|clase|función|funciones|utilidad|componente|interface|arquitectura|migra|patr[oó]n(?:es)?)$/i;

function findCodeTrigger(regex, message, technical) {
  const found = message.replace(/migrañas?/gi, ' ').match(new RegExp(regex.source, 'gi')) || [];
  return found.find(word => technical || !AMBIGUOUS_CODE_WORDS.test(word)) || null;
}

/**
 * Detecta el perfil de tarea basándose en los inputs del request.
 *
 * @param {Object} params
 * @param {string}   params.rawMessage        - Mensaje limpio del usuario
 * @param {string}   params.mode              - Modo detectado por mode.router.js
 * @param {Array}    params.files             - Archivos adjuntos del request
 * @param {number}   [params.contextSize]     - Tamaño total del contexto en bytes
 * @param {string[]} [params.contextFileTypes] - Extensiones de los context files del proyecto
 * @param {boolean}  [params.needsLargeContext] - El adjunto no cabe en la ventana normal (documento largo)
 * @param {boolean}  [params.hasChatDocs] - El mensaje lleva documentos del chat (v3.1.0)
 * @returns {{ profile: string, isHeavyContext: boolean, reason: string }}
 */
function detect({ rawMessage = '', mode = 'general', files = [], contextSize = 0, contextFileTypes = [], needsLargeContext = false, hasChatDocs = false }) {
  const msg = rawMessage.trim();

  // Calcular tamaño total de inputs para detectar contexto pesado
  const totalSize = msg.length + contextSize + files.reduce((acc, f) => acc + (f.size || 0), 0);
  const isHeavyContext = totalSize > HEAVY_CONTEXT_THRESHOLD;

  const documentContext = isDocumentContext(contextFileTypes);

  // --- Clasificación por modo + mensaje ---

  // Modo visual: imagen sin texto OCR útil → modelo multimodal
  if (mode === 'visual') {
    return {
      profile: 'visual',
      isHeavyContext,
      reason: 'adjunto de imagen — análisis visual con modelo multimodal',
    };
  }

  // Modo coder: determinar si es heavy o fast
  if (mode === 'coder/patch') {
    return {
      profile: 'coder-patch',
      isHeavyContext,
      reason: 'modo patch — modelo especializado',
    };
  }

  if (mode === 'coder/strict' || mode === 'coder/hybrid' || mode === 'coder') {
    if (isHeavyContext || HEAVY_CODE_TRIGGERS.test(msg)) {
      return {
        profile: 'coder-heavy',
        isHeavyContext,
        reason: isHeavyContext
          ? 'modo coder con contexto pesado'
          : 'modo coder con triggers de arquitectura/refactor',
        matchedTrigger: msg.match(HEAVY_CODE_TRIGGERS)?.[0] || null,
      };
    }
    return {
      profile: 'coder-fast',
      isHeavyContext,
      reason: 'modo coder sin indicadores de complejidad alta',
    };
  }

  // Crear video va antes que imagen: «crea un video de una imagen» es video
  if (files.length === 0 && VIDEO_GEN_TRIGGERS.test(msg)) {
    return {
      profile: 'video-gen',
      isHeavyContext,
      reason: 'el mensaje pide crear un video',
      matchedTrigger: msg.match(VIDEO_GEN_TRIGGERS)[0],
    };
  }

  // Generar imagen: mensaje sin adjuntos que pide crear una imagen
  if (files.length === 0 && IMAGE_GEN_TRIGGERS.test(msg)) {
    return {
      profile: 'image-gen',
      isHeavyContext,
      reason: 'el mensaje pide crear una imagen',
      matchedTrigger: msg.match(IMAGE_GEN_TRIGGERS)[0],
    };
  }

  // Documento largo: el adjunto no cabe en la ventana normal
  if (needsLargeContext && (mode === 'explain' || mode === 'general')) {
    return {
      profile: 'large-context',
      isHeavyContext,
      reason: 'adjunto largo — modelo con ventana ampliada',
    };
  }

  // Documentos del chat en modo explain o general: etiqueta propia, para que el
  // modelo que lee documentos se pueda cambiar sin tocar el de explicaciones.
  // Las preguntas de seguimiento suelen caer en 'general'; si no entraran aquí,
  // el modelo cambiaría de un turno a otro con el mismo documento.
  if (hasChatDocs && (mode === 'explain' || mode === 'general')) {
    return {
      profile: 'doc-read',
      isHeavyContext,
      reason: 'documentos del chat — modelo de lectura de documentos',
    };
  }

  // Modo explain: siempre explain-deep
  if (mode === 'explain') {
    return {
      profile: 'explain',
      isHeavyContext,
      reason: 'modo explain detectado por mode.router',
    };
  }

  // Modo general: analizar el mensaje para afinar
  // Si el contexto del proyecto es documental, nunca elegir modelo de código
  const intent = codeIntent(msg);
  const technical = hasCodeTypes(contextFileTypes) || intent === 'code';
  const heavy = intent === 'prose' ? null : findCodeTrigger(HEAVY_CODE_TRIGGERS, msg, technical);
  const light = intent === 'prose' ? null : findCodeTrigger(LIGHT_CODE_TRIGGERS, msg, technical);

  if (heavy && !documentContext) {
    return {
      profile: 'coder-heavy',
      isHeavyContext,
      reason: 'mensaje general con triggers de código complejo',
      matchedTrigger: heavy,
    };
  }

  if (light && !documentContext) {
    return {
      profile: 'coder-fast',
      isHeavyContext,
      reason: 'mensaje general con triggers de código simple',
      matchedTrigger: light,
    };
  }

  // Contexto documental: un pedido de código va a explain
  if (documentContext && (heavy || light)) {
    return {
      profile: 'explain',
      isHeavyContext,
      reason: 'pedido de código en un proyecto documental — va a explain',
    };
  }

  if (EXPLAIN_TRIGGERS.test(msg) && intent !== 'prose') {
    return {
      profile: 'explain',
      isHeavyContext,
      reason: 'mensaje general con triggers de explicación/análisis',
      matchedTrigger: msg.match(EXPLAIN_TRIGGERS)[0],
    };
  }

  // Default: conversación general
  return {
    profile: 'general',
    isHeavyContext,
    reason: 'sin triggers específicos — conversación general',
  };
}

function pickMediaFunction({ message, hasFiles, coderMode, forced }) {
  if (forced && FORCEABLE_KEYS.includes(forced)) return forced;
  if (hasFiles || coderMode) return null;
  const text = String(message || '');
  if (VIDEO_GEN_TRIGGERS.test(text)) return 'videoGen';
  if (IMAGE_GEN_TRIGGERS.test(text)) return 'imageGen';
  return null;
}

module.exports = { detect, pickMediaFunction, isDocumentContext, hasCodeTypes };