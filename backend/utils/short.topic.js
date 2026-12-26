'use strict';

const NOT_A_TOPIC = /^(no|si|sí|eso|esto|gracias|ok|vale|bien|claro|listo|y|en|a|de|con|por|para|sin|hasta|desde|sobre|cuál|cual|cómo|como|qué|que|cuándo|cuando|dónde|donde|quién|quien|cuánto|cuanto|dime|explica|habla|genera|escribe|crea|haz|muestra|lista|cuántos|cuántas|cuantos|cuantas|cuánta|cuanta|cuales|cuáles)(?![\p{L}])/iu;

// Un tema suelto («agujeros negros») se amplía; una pregunta o una frase se dejan como están.
function isBareTopic(message) {
  const text = String(message || '').trim();
  if (text.length <= 3 || text.length > 50 || /[¿?]/.test(text)) return false;
  return text.split(/\s+/).length <= 3 && !NOT_A_TOPIC.test(text);
}

module.exports = { isBareTopic };
