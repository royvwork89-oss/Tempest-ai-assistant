const test = require('node:test');
const assert = require('node:assert/strict');
const glossary = require('../services/dubbing/glossary');
const translator = require('../services/dubbing/translator');

const CORRECTIONS = [
  '# comentario',
  '[vocabulario]', 'Light Party', 'Enrage',
  '[reemplazos]', 'lite party => Light Party',
  '[traducciones]', 'tank buster => tanque aplastante', 'en: Savage => salvaje', 'es: Savage => Salvaje'
].join('\n');

test('parseCorrections lee las tres secciones y el idioma opcional', () => {
  const parsed = glossary.parseCorrections(CORRECTIONS);
  assert.deepEqual(parsed.terms, ['Light Party', 'Enrage']);
  assert.equal(parsed.replacements.length, 1);
  assert.deepEqual(parsed.translations.map((t) => t.language), [null, 'en', 'es']);
});

test('parseKeep ignora comentarios y cabecera', () => {
  assert.deepEqual(glossary.parseKeep('[conservar]\n# x\nLight Party\n\nEnrage'), ['Light Party', 'Enrage']);
});

test('correctText aplica los reemplazos', () => {
  const g = glossary.snapshot({ corrections: CORRECTIONS, keep: '' });
  assert.equal(glossary.correctText(g, 'Keep the lite party stacked'), 'Keep the Light Party stacked');
});

test('el protector conserva términos y aplica traducciones fijas por idioma', () => {
  const g = glossary.snapshot({ corrections: CORRECTIONS, keep: 'Light Party' });
  const guard = glossary.createProtector(g, 'es')('Stack the light party for the tank buster, Savage.');
  assert.equal(guard.count, 3);
  assert.match(guard.text, /⟦1⟧/);
  const out = guard.restore('Agrupa a ⟦1⟧ para ⟦2⟧, ⟦3⟧.');
  assert.equal(out.text, 'Agrupa a light party para tanque aplastante, Salvaje.');
  assert.equal(out.lost, 0);
});

test('restore avisa de las marcas perdidas', () => {
  const g = glossary.snapshot({ corrections: '', keep: 'Enrage' });
  const guard = glossary.createProtector(g, 'es')('Before Enrage hits');
  assert.equal(guard.restore('Antes del furor').lost, 1);
});

test('sin términos no hay protector', () => {
  assert.equal(glossary.createProtector(glossary.snapshot({ corrections: '', keep: '' }), 'es'), null);
});

test('translateSegments restaura términos protegidos', async () => {
  const g = glossary.snapshot({ corrections: '', keep: 'Light Party' });
  const generate = async (messages) => `Mantén al ${messages.at(-1).content.match(/⟦\d+⟧/)[0]} junto`;
  const [one] = await translator.translateSegments([{ id: 1, text: 'Keep the Light Party together' }], {
    kind: 'general', sourceCode: 'en', targetCode: 'es', generate, protector: glossary.createProtector(g, 'es')
  });
  assert.equal(one.text, 'Mantén al Light Party junto');
  assert.equal(one.unprotected, undefined);
});

test('si el modelo pierde la marca se traduce sin protección', async () => {
  const g = glossary.snapshot({ corrections: '', keep: 'Light Party' });
  const generate = async () => 'Mantén al equipo ligero junto';
  const [one] = await translator.translateSegments([{ id: 1, text: 'Keep the Light Party together' }], {
    kind: 'general', sourceCode: 'en', targetCode: 'es', generate, protector: glossary.createProtector(g, 'es')
  });
  assert.equal(one.status, 'ok');
  assert.equal(one.unprotected, true);
});

test('el protector reconoce plurales de los términos', () => {
  const g = glossary.snapshot({ corrections: '', keep: 'Light Party\nTank Buster\nAetherletting' });
  const guard = glossary.createProtector(g, 'es')('We need light parties, two tank busters and aetherlettings, but not a partyline.');
  assert.equal(guard.count, 3);
  assert.equal(guard.restore('Necesitamos ⟦1⟧, dos ⟦2⟧ y ⟦3⟧').text, 'Necesitamos light parties, dos tank busters y aetherlettings');
});

test('un plural con traducción fija usa la traducción', () => {
  const g = glossary.snapshot({ corrections: '[traducciones]\nBat => murciélago', keep: '' });
  const guard = glossary.createProtector(g, 'es')('Two bats appear.');
  assert.equal(guard.restore('Aparecen dos ⟦1⟧.').text, 'Aparecen dos murciélago.');
});

test('detectTerms propone nombres propios y siglas sin proponer palabras comunes', () => {
  const segments = [
    'Time to move. You need to stack. time and you again, then we dodge.',
    "Don't move. It's Coffin Maker's turn. We're done. Hell in a Cell is next, then Paris in July.",
    'Dodge Coffin Maker, then use Limit Break on the AoEs for M9S. dodge it.'
  ].map((text, index) => ({ id: index + 1, text }));
  const terms = glossary.detectTerms(segments, { language: 'en', known: ['limit break'] });
  assert.ok(terms.includes('Coffin Maker'));
  assert.ok(terms.includes('Hell in a Cell'));
  assert.ok(terms.includes('AoEs') && terms.includes('M9S'));
  assert.ok(!terms.includes('Time') && !terms.includes('You') && !terms.includes('Dodge'));
  assert.ok(!terms.includes('Limit Break'), 'no repite lo que ya está en el archivo');
  assert.ok(!terms.some((t) => /^(Don|It|We)/.test(t)));
});

test('los términos automáticos distinguen mayúsculas y no arrastran palabras comunes', () => {
  const protect = glossary.createProtector({ keep: [], translations: [], replacements: [], auto: ['You', 'AoE', 'Coffin Maker'] }, 'es');
  const guard = protect('Then you use AoEs and Coffin Maker. You win.');
  assert.match(guard.text, /then you use ⟦\d⟧ and ⟦\d⟧\. ⟦\d⟧ win/i);
  assert.strictEqual(guard.count, 3);
  assert.strictEqual(guard.restore(guard.text).text, 'Then you use AoEs and Coffin Maker. You win.');
  assert.strictEqual(glossary.createProtector({ keep: [], translations: [], auto: [] }, 'es'), null);
});

test('appendKeep añade solo lo nuevo y conserva el archivo', () => {
  const out = glossary.appendKeep('# mis términos\nAoE', ['aoe', 'Halfmoon', 'Halfmoon', '  Vamp   Stomp ', '']);
  assert.strictEqual(out.added, 2);
  assert.strictEqual(out.text, '# mis términos\nAoE\nHalfmoon\nVamp Stomp\n');
  assert.strictEqual(glossary.appendKeep(null, ['M9S']).text, 'M9S\n');
  assert.strictEqual(glossary.appendKeep('M9S\n', ['m9s']).added, 0);
});
