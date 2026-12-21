'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { FORCEABLE_KEYS } = require('../services/model.router/function.registry');
const { pickMediaFunction } = require('../services/model.router/task.detector');
const image = require('../services/image.generation.service');
const video = require('../services/video.generation.service');

test('solo imagen y video se pueden forzar', () => {
  assert.deepStrictEqual([...FORCEABLE_KEYS].sort(), ['imageGen', 'videoGen']);
});

test('forzado, no hace falta la frase disparadora', () => {
  assert.strictEqual(pickMediaFunction({ message: 'un gato en la luna', hasFiles: false, coderMode: false, forced: 'imageGen' }), 'imageGen');
  assert.strictEqual(pickMediaFunction({ message: 'una ola rompiendo', hasFiles: false, coderMode: false, forced: 'videoGen' }), 'videoGen');
});

test('forzado gana al modo código y a la frase del otro tipo', () => {
  assert.strictEqual(pickMediaFunction({ message: 'hola', hasFiles: false, coderMode: true, forced: 'imageGen' }), 'imageGen');
  assert.strictEqual(pickMediaFunction({ message: 'crea un video de un perro', hasFiles: false, coderMode: false, forced: 'imageGen' }), 'imageGen');
});

test('una función que no se puede forzar se ignora', () => {
  assert.strictEqual(pickMediaFunction({ message: 'hola', hasFiles: false, coderMode: false, forced: 'general' }), null);
});

test('sin forzar, todo queda como antes', () => {
  assert.strictEqual(pickMediaFunction({ message: 'crea una imagen de un gato', hasFiles: false, coderMode: false }), 'imageGen');
  assert.strictEqual(pickMediaFunction({ message: 'crea un video de un gato', hasFiles: false, coderMode: false }), 'videoGen');
  assert.strictEqual(pickMediaFunction({ message: 'crea una imagen de un gato', hasFiles: true, coderMode: false }), null);
  assert.strictEqual(pickMediaFunction({ message: 'crea una imagen de un gato', hasFiles: false, coderMode: true }), null);
  assert.strictEqual(pickMediaFunction({ message: 'explícame qué es una variable', hasFiles: false, coderMode: false }), null);
});

test('forzado, el texto va literal salvo que la frase esté al inicio', () => {
  const text = 'un niño que pinta una foto en la pared';
  assert.strictEqual(image.extractPrompt(text, { forced: true }), text);
  assert.strictEqual(video.extractPrompt(text, { forced: true }), text);
  assert.strictEqual(image.extractPrompt('crea una imagen de un gato', { forced: true }), 'un gato');
  assert.strictEqual(video.extractPrompt('crea un video de un gato', { forced: true }), 'un gato');
});

test('sin forzar, extractPrompt conserva su comportamiento', () => {
  assert.strictEqual(image.extractPrompt('un niño que pinta una foto en la pared'), 'un niño que en la pared');
});
