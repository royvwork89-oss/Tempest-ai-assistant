const test = require('node:test');
const assert = require('node:assert');
const { detectMode } = require('../services/mode.router');
const { detect } = require('../services/model.router/task.detector');

const profile = (rawMessage, extra = {}) => {
    const d = detectMode({ rawMessage, ...extra });
    const mode = d.variant === 'patch' ? 'coder/patch' : d.mode;
    return detect({ rawMessage, mode }).profile;
};

test('temas cotidianos no eligen un modelo de código', () => {
    for (const m of ['cómo va la arquitectura románica', 'quiero migrar a Canadá',
        'qué patrones tienen las migraciones de aves', 'parchea mi pantalón', 'cuéntame sobre Roma']) {
        assert.ok(!profile(m).startsWith('coder'), m);
    }
});

test('los pedidos técnicos siguen yendo a código', () => {
    assert.strictEqual(profile('dame una arquitectura para mi app'), 'coder-heavy');
    assert.strictEqual(profile('migra mi base de datos a PostgreSQL'), 'coder-heavy');
    assert.strictEqual(profile('parchea la función login'), 'coder-patch');
    assert.strictEqual(profile('aplica un parche al archivo'), 'coder-patch');
});
