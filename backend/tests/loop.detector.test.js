const test = require('node:test');
const assert = require('node:assert');
const { isLoopingText } = require('../services/localai/response.validator');

const loops = text => isLoopingText(text.slice(-600), { minLength: 15, maxLength: 140 });

test('separadores, tablas y sangrías no cortan la respuesta', () => {
    for (const text of [
        'Título\n' + '-'.repeat(80),
        '# ' + '='.repeat(60),
        '| a | b | c | d |\n|------|------|------|------|------|------|\n',
        'if x:\n' + ' '.repeat(48) + 'y = 1',
        '---\n---\n---\n---\n---\n',
        'tablero = [\n' + '    [0, 0, 0, 0, 0],\n'.repeat(5),
    ]) assert.strictEqual(loops(text), false, JSON.stringify(text));
});

test('dos líneas iguales no bastan', () => {
    assert.strictEqual(loops('    total = total + 1\n'.repeat(2)), false);
});

test('un bucle real sí se corta', () => {
    assert.strictEqual(loops('"""Calcula la suma de dos números."""\n'.repeat(3)), true);
    assert.strictEqual(loops('hola\n'.repeat(6)), true);
    assert.strictEqual(loops('-'.repeat(60) + '\n' + 'Esta frase se repite sin parar. '.repeat(3)), true);
});

test('en 14b la ventana alcanza para tres repeticiones de 500 caracteres', () => {
    const block = Array.from({ length: 100 }, (_, i) => `v${i} `).join('').slice(0, 499) + '\n';
    const source = require('node:fs').readFileSync(require.resolve('../services/localai.service.js'), 'utf8');
    const window = Number(source.match(/isHeavyModel \? (-\d+) : -600/)[1]);
    assert.strictEqual(isLoopingText(block.repeat(3).slice(window), { minLength: 180, maxLength: 500 }), true);
});
