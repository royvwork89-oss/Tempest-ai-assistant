'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { detectMode } = require('../services/mode.router');
const { detectBestModel } = require('../services/model.router');
const { hasCodeTypes, isDocumentContext } = require('../services/model.router/task.detector');
const { codeIntent } = require('../services/model.router/function.registry');
const { getMaxTokens } = require('../services/localai/token.profiles');

function route(rawMessage, { types = [], ...extra } = {}) {
  const { mode, variant } = detectMode({
    rawMessage, codeProject: hasCodeTypes(types), documentProject: isDocumentContext(types), ...extra,
  });
  const { taskFn } = detectBestModel({ rawMessage, mode, variant, files: extra.files || [], contextFileTypes: types });
  return `${mode === 'coder' && variant === 'patch' ? 'patch' : mode} ${taskFn}`;
}

function check(expected, messages, options) {
  for (const message of messages) assert.strictEqual(route(message, options), expected, message);
}

test('pedidos de texto o cotidianos van a General', () => {
  check('general general', [
    'escribe un correo para pedir vacaciones', 'escríbeme un poema', 'haz una lista del súper',
    'genera ideas para mi negocio', 'corrige este párrafo', 'programa de la boda', 'cuéntame sobre Roma',
    'qué función cumple el hígado', 'dame un método para dormir', 'diseña una invitación', 'tengo migraña',
    'escribe un correo sobre la migración de oficina', 'escribe un correo sobre la caída del servidor',
    'escribe un bonito poema sobre java', 'escribe un código de conducta', 'crea un horario de clases',
    'crea una clase para niños', 'optimiza mi rutina de la mañana', 'haz un juego para la fiesta',
  ]);
});

test('pedidos de código siguen en Código', () => {
  check('coder codeFast', [
    'crea un endpoint', 'crea un endpoint para enviar correos', 'escribe una función que sume',
    'corrige el error de este código', 'agrega un botón al formulario', 'agrega el correo al formulario',
    'crea una clase Usuario', 'implementa quicksort', 'corrige esto: for (let i=0;i<3;i++) { console.log(i) }',
    'arregla el TypeError: x is undefined', 'haz un bucle que sume los pares', 'crea un array de números',
    'crea un dockerfile', 'haz una app para escribir un correo', 'crea una carta en html',
    'escribe un script de correo', 'crea una tabla de usuarios en mysql', 'haz un juego de la serpiente',
    'crea un programa para calcular el IVA', 'crea un método para validar correos',
    'crea una clase para manejar usuarios', 'optimiza esta función', 'corrige: def suma(a, b): return a + b',
  ]);
  check('coder codeFast', ['necesito una clase que valide correos']);
  assert.strictEqual(route('migra la base de datos a Postgres'), 'general codeHeavy');
});

test('contexto de código, parches y explicación', () => {
  check('coder codeFast', ['corrige esto'], { hasProjectContext: true });
  check('coder codeFast', ['arregla el error'], { types: ['js'] });
  check('coder codeFast', ['agrega comentarios', 'corrige el error'], { recentCode: true });
  check('general general', ['escribe un correo al equipo'], { recentCode: true });
  check('patch patch', ['Aplicá un patch a server.js que cambie el puerto', 'aplica un parche']);
  check('explain explain', ['qué es un parche', 'cuéntame sobre la API de pagos']);
  check('general explain', ['refactoriza el temario'], { types: ['pdf'] });
  check('general general', ['dame un método para dormir'], { types: ['pdf'] });
});

test('un texto pedido usa el tope alto de respuesta', () => {
  assert.strictEqual(codeIntent('escribe un ensayo sobre la paz'), 'prose');
  assert.strictEqual(getMaxTokens('qwen2.5-3b-q4', 'escribe un ensayo sobre la paz', 'general', 'laptop'), 900);
  assert.strictEqual(getMaxTokens('qwen2.5-3b-q4', 'hola', 'general', 'laptop'), 500);
});

test('solo se genera un archivo cuando se pide', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../../frontend/modules/documentRequest.js'));
  const { detectDocumentRequest } = await import('data:text/javascript;base64,' + source.toString('base64'));
  for (const message of ['¿Qué es un archivo pdf?', 'cómo crear un archivo txt', 'analiza el archivo pdf',
    'explícame qué es un documento word', 'necesito abrir un archivo pdf', 'resume este pdf', 'dame un resumen del pdf', 'escribe un resumen del documento word',
    'resume lo que dice en el pdf', 'crea una función que genere un pdf', 'no quiero que generes un pdf',
    'necesito el archivo pdf que subí']) {
    assert.strictEqual(detectDocumentRequest(message), null, message);
  }
  for (const [message, format] of [['genera un pdf con la receta', 'pdf'], ['hazme un documento en word', 'docx'],
    ['dame un archivo txt con la lista', 'txt'], ['resúmelo en un documento pdf', 'pdf'],
    ['¿me puedes generar un pdf?', 'pdf'], ['quiero un documento en pdf', 'pdf'],
    ['hazlo en un documento word', 'docx'], ['elabora un documento en pdf', 'pdf'], ['entrégame un archivo pdf', 'pdf'],
    ['explícame la fotosíntesis y genera un pdf', 'pdf'], ['resume esto en pdf', 'pdf'],
    ['quiero que hagas un documento word', 'docx'], ['necesito que me generes un documento en pdf', 'pdf'],
    ['quiero el documento en word', 'docx']]) {
    assert.strictEqual(detectDocumentRequest(message)?.format, format, message);
  }
});

test('analizar un documento usa el tope alto de respuesta', () => {
  for (const [model, hardware] of [['llama-3.1-8b-q5', 'desktop'], ['qwen2.5-3b-q5', 'laptop']]) {
    const normal = getMaxTokens(model, 'dime qué trata', 'general', hardware);
    assert.ok(getMaxTokens(model, 'dime qué trata', 'general', hardware, { wholeDocument: true }) > normal, model);
    assert.strictEqual(getMaxTokens(model, 'dime qué trata', 'general', hardware, { wholeDocument: false }), normal);
  }
});
