const test = require('node:test');
const assert = require('node:assert/strict');
const r = require('../services/chatdocs/chat-docs.retriever');
const s = require('../services/chatdocs/chat-docs.service');
const sel = require('../services/chatdocs/chat-docs.selector');

const count = (t) => Math.ceil(t.length / 3.5);
const syl = ['ba', 'ce', 'di', 'fo', 'gu', 'la', 'me', 'ni', 'ro', 'tu', 'va', 'zi'];
const word = (n) => syl[n % 12] + syl[Math.floor(n / 12) % 12] + syl[Math.floor(n / 144) % 12] + 'n';
const text = (chars, seed = 0) => {
  let out = '';
  for (let i = seed; out.length < chars; i++) out += word(i * 7 + (i % 5)) + (i % 12 === 11 ? '.\n' : ' ');
  return out.slice(0, chars);
};
const LONG = text(199000);
const SHORT = `el faro se encendió en marzo. ${text(8000, 50)}`;
const run = (docs, query, budgetTokens = 12300, extra = {}) => {
  const picked = sel.selectDocuments({ message: query, documents: docs.map((d) => ({ id: d.id, name: d.id, chars: d.text.length })), attachedNowIds: docs.map((d) => d.id), budgetChars: Math.floor(budgetTokens * 3.5) });
  const out = s.renderForModel({ selection: { ...picked, ...extra }, readText: (id) => docs.find((d) => d.id === id).text, countTokens: count, budgetTokens, query, fragmentTokens: 3000 });
  return { ...out, by: Object.fromEntries(out.used.map((u) => [u.id, u])) };
};
const L = { id: 'largo', text: LONG };
const C = { id: 'corto', text: SHORT };

test('el corto entra completo junto a un largo, en los dos órdenes', () => {
  for (const docs of [[L, C], [C, L]]) {
    const { by, omitted } = run(docs, 'analiza los documentos y dime de qué trata cada uno');
    assert.equal(omitted.length, 0);
    assert.equal(by.corto.completeness, 'full');
    assert.equal(by.largo.sampling, 'spread');
  }
});

test('dos largos reciben una parte parecida', () => {
  const { by } = run([L, { id: 'otro', text: text(150000, 900) }], 'analiza estos documentos');
  const [a, b] = [by.largo.sentChars, by.otro.sentChars];
  assert.ok(Math.min(a, b) / Math.max(a, b) > 0.75, `${a} ${b}`);
});

test('una pregunta que solo está en el corto no se la come el largo', () => {
  const { by } = run([L, C], '¿qué dice del faro?');
  assert.equal(by.corto.completeness, 'full');
  assert.ok(by.largo.sentChars <= 3000 * 3.5);
});

test('allocateCaps no pasa del presupuesto y atiende primero a los cortos', () => {
  assert.deepEqual(s.allocateCaps([9000, 500], 4000), [3500, 500]);
  for (const needs of [[1, 2, 3], [9000, 9000, 9000], [0, 50, 70000], Array(10).fill(8000)]) {
    assert.ok(s.allocateCaps(needs, 5000).reduce((a, b) => a + b, 0) <= 5000);
  }
});

test('la muestra cubre todos los décimos, en orden, sin solape y es repetible', () => {
  const { by, block } = run([L], 'analiza este documento');
  const u = by.largo;
  for (let d = 0; d < 10; d++) assert.ok(u.ranges.some((x) => x.start < (d + 1) * 19900 && x.end > d * 19900), `décimo ${d}`);
  assert.equal(u.ranges[0].start, 0);
  assert.equal(u.ranges.at(-1).end, LONG.length);
  u.ranges.forEach((x, i) => { if (i) assert.ok(x.start > u.ranges[i - 1].end); assert.ok(block.includes(LONG.slice(x.start, x.end))); });
  assert.deepEqual(run([L], 'analiza este documento').by.largo, u);
});

test('en un tramo gana el contenido sobre los saludos repetidos', () => {
  const chunks = [];
  let at = 0;
  for (let i = 0; i < 32; i++) {
    const t = i >= 1 && i <= 7 ? 'hola gracias hola gracias saludos '.repeat(40) : text(1360, i * 300);
    chunks.push({ index: i, start: at, end: at + t.length, text: t });
    at += t.length;
  }
  const { indexes, windows } = r.pickSpread(chunks, 1400 * 11);
  assert.equal(windows, 3);
  assert.deepEqual(indexes.slice(1, 4), [8, 9, 10]);
});

test('con poco presupuesto se conserva principio y final', () => {
  const { by } = run([L], 'analiza este documento', 1500);
  assert.equal(by.largo.sampling, 'edges');
  assert.deepEqual(by.largo.ranges.map((x) => [x.start === 0, x.end === LONG.length]), [[true, false], [false, true]]);
});

test('diez largos no reciben porciones inútiles', () => {
  const docs = Array.from({ length: 10 }, (_, i) => ({ id: `d${i}`, text: text(60000, i * 100) }));
  const { used } = run(docs, 'analiza estos documentos', 12300);
  used.forEach((u) => assert.ok(u.sentChars >= 1400));
  console.log('usados con 10 largos:', used.length, used.map((u) => u.sentChars).join(' '));
});

test('los resúmenes de la comparación reciben la muestra repartida', async () => {
  const prompts = [];
  const out = await s.summarizeForCompare({ selection: { included: [{ id: 'largo', name: 'l' }, { id: 'corto', name: 'c' }] }, readText: (id) => (id === 'largo' ? LONG : SHORT), countTokens: count, windowTokens: 16384, query: 'compáralos', generate: async (m) => { prompts.push(m); return 'resumen'; } });
  assert.equal(out.used[0].sampling, 'spread');
  assert.equal(out.used[1].completeness, 'full');
});

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const store = require('../services/chatdocs/chat-docs.store');

const tmpChat = (t) => {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spread-'));
  t.after(() => fs.rmSync(projectDir, { recursive: true, force: true }));
  return { projectDir, chatId: 'chat1' };
};
const turn = async (dirInfo, message, attach = [], budgetTokens = 12300, fragmentTokens = 3000) => {
  const prepared = await s.prepareTurn({ dirInfo, message, docFiles: attach, extractFull: async (f) => ({ name: f.name, type: 'text', content: f.content }), provisionalBudgetChars: s.tokensToProvisionalChars(budgetTokens), fragmentTokens });
  assert.equal(prepared.shortCircuit, null);
  const out = s.renderForModel({ selection: prepared.selection, readText: (id) => store.getDocumentText(dirInfo, id), countTokens: count, budgetTokens, query: message, previousFragments: store.getLastFragments(dirInfo), fragmentTokens });
  return { ...out, by: Object.fromEntries(out.used.map((u) => [u.name, u])) };
};
const bodies = (block) => [...block.matchAll(/<<<DOC>>>\n([\s\S]*?)\n<<<FIN DOC>>>/g)].map((m) => m[1].replaceAll('\n[... se omite lo que no cupo ...]\n', ''));
const FOX = 'El zorro cruzó el puente de cobre.\n';
const WITH_FOX = LONG.slice(0, 90000) + FOX + LONG.slice(90000);
const MEDIUM = text(10500, 300);

test('de punta a punta: corto y largo adjuntados en los dos órdenes', async (t) => {
  const files = [{ name: 'largo.txt', content: LONG }, { name: 'corto.txt', content: SHORT }];
  for (const attach of [files, [...files].reverse()]) {
    const { by, omitted, block } = await turn(tmpChat(t), 'analiza los documentos y dime de qué trata cada uno', attach);
    assert.equal(omitted.length, 0);
    assert.equal(by['corto.txt'].completeness, 'full');
    assert.equal(by['largo.txt'].sampling, 'spread');
    assert.ok(block.includes(SHORT));
    assert.ok(block.includes(`${by['largo.txt'].ranges.length} partes repartidas`));
  }
});

test('un documento sin líneas en blanco ni saltos se muestrea igual', () => {
  for (const flat of [LONG.replace(/\n/g, ' '), LONG.replace(/[.\n]/g, ' ')]) {
    const { by, block } = run([{ id: 'plano', text: flat }], 'analiza este documento');
    const u = by.plano;
    assert.equal(u.sampling, 'spread');
    assert.ok(u.ranges.length >= 5);
    assert.equal(u.ranges[0].start, 0);
    assert.equal(u.ranges.at(-1).end, flat.length);
    u.ranges.forEach((x, i) => { if (i) assert.ok(x.start > u.ranges[i - 1].end); assert.ok(block.includes(flat.slice(x.start, x.end))); });
  }
});

test('un documento sin texto entre varios se omite y no gasta presupuesto', () => {
  const docs = [{ id: 'a', name: 'a' }, { id: 'perdido', name: 'perdido' }, { id: 'b', name: 'b' }];
  const render = (included) => s.renderForModel({ selection: { included, excluded: [] }, readText: (id) => (id === 'perdido' ? null : LONG), countTokens: count, budgetTokens: 12300, query: 'analiza estos documentos', fragmentTokens: 3000 });
  const out = render(docs);
  assert.deepEqual(out.omitted, [{ id: 'perdido', name: 'perdido', reason: 'missing' }]);
  assert.deepEqual(out.used, render([docs[0], docs[2]]).used);
});

test('el texto de los documentos no pasa del presupuesto', () => {
  const sets = [[L], [C, L], [L, { id: 'otro', text: WITH_FOX }], [L, C, { id: 'medio', text: MEDIUM }], Array.from({ length: 8 }, (_, i) => ({ id: `d${i}`, text: text(40000, i * 100) }))];
  for (const docs of sets) {
    for (const budget of [500, 1500, 4000, 6000, 12300, 30000]) {
      for (const query of ['analiza estos documentos', '¿qué dice del zorro?']) {
        const { block, used } = run(docs, query, budget);
        const inside = bodies(block).reduce((a, b) => a + count(b), 0);
        const fixed = count(block.replaceAll('\n[... se omite lo que no cupo ...]\n', '')) - inside;
        assert.ok(inside <= budget, `${docs.length} docs, ${budget}: ${inside}`);
        assert.ok(fixed <= 300 + 150 * used.length, `texto fijo ${fixed} con ${used.length}`);
      }
    }
  }
});

test('un seguimiento reutiliza los fragmentos anteriores y el otro documento entra completo', async (t) => {
  const dirInfo = tmpChat(t);
  const first = await turn(dirInfo, '¿qué dice del zorro?', [{ name: 'largo.txt', content: WITH_FOX }, { name: 'medio.txt', content: MEDIUM }], 13345, 1500);
  assert.equal(first.by['largo.txt'].completeness, 'fragments');
  s.finalizeTurn({ dirInfo, usedIds: first.used.map((u) => u.id), usedFragments: s.fragmentsByDoc(first.used) });
  const next = await turn(dirInfo, '¿y qué más?', [], 13345, 1500);
  assert.equal(next.by['largo.txt'].source, 'previous');
  assert.deepEqual(next.by['largo.txt'].fragmentIndexes, first.by['largo.txt'].fragmentIndexes);
  assert.equal(next.by['medio.txt'].completeness, 'full');
});

test('un largo sin coincidencias que cabe entero no se recorta porque otro coincida', () => {
  for (const docs of [[{ id: 'zorro', text: WITH_FOX }, { id: 'medio', text: MEDIUM }], [{ id: 'medio', text: MEDIUM }, { id: 'zorro', text: WITH_FOX }]]) {
    const { by } = run(docs, '¿qué dice del zorro?', 13345, {});
    assert.equal(by.medio.completeness, 'full');
    assert.equal(by.zorro.completeness, 'fragments');
  }
});

test('un largo sin coincidencias que no cabe entero sigue limitado, evaluando de menor a mayor', () => {
  const docs = [{ id: 'grande', text: LONG }, { id: 'zorro', text: WITH_FOX }, { id: 'medio', text: MEDIUM }];
  const out = s.renderForModel({ selection: { included: docs.map((d) => ({ id: d.id, name: d.id })), excluded: [] }, readText: (id) => docs.find((d) => d.id === id).text, countTokens: count, budgetTokens: 13345, query: '¿qué dice del zorro?', fragmentTokens: 1500 });
  const by = Object.fromEntries(out.used.map((u) => [u.id, u]));
  assert.equal(by.medio.completeness, 'full');
  assert.equal(by.grande.completeness, 'partial');
  assert.ok(by.grande.sentChars <= 1500 * 3.5);
});
