'use strict';

const ASKED = /(?<![\p{L}])(?:a qu[eé] hora|cu[aá]nt[oa]s?)(?![\p{L}])/iu;
const PERIOD = /(?<![\p{L}])cada cu[aá]nto(?![\p{L}])/iu;
const NUMBER = /\d|(?<![\p{L}])(?:cero|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci\p{L}+|veinte|veinti\p{L}+|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento|\p{L}+cientos|quinientos|mil|medio|media|mediod[ií]a|medianoche|cuarto|ning[uú]n[oa]?|nada|gratis|doble|docena|primer[oa]?)(?![\p{L}])|(?<![\p{L}])una?\s+(?:sol[oa]\s+)?(?:hora|minuto|d[ií]a|semana|mes|año|vez|persona|unidad)(?![\p{L}])/iu;
const FREQUENCY = /(?<![\p{L}])(?:cada|diari\p{L}*|semanal\p{L}*|quincenal\p{L}*|mensual\p{L}*|anual\p{L}*|vez|veces|siempre|nunca)(?![\p{L}])/iu;

function missingAmount(answer, question) {
  if (!ASKED.test(String(question))) return false;
  const text = String(answer || '');
  if (NUMBER.test(text)) return false;
  return !(PERIOD.test(question) && FREQUENCY.test(text));
}

module.exports = { missingAmount };
