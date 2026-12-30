'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('../services/context/fragment.store');
const folderIndex = require('../services/context/folder.index');
const { find } = require('../services/context/doc.finder');

const config = { enabled: true, model: { modelId: 'm' } };
const OFF = { enabled: false };
const TEMAS = [/panader|pan\b|harina/i, /dentista|dental/i, /bodega|granos|semillas/i];
const vector = (text) => Float32Array.from([...TEMAS.map((t) => (t.test(text) ? 1 : 0)), 0.1]);
const embedder = {
  isAvailable: () => true,
  describeModel: () => 'modelo:1',
  indexTexts: async ({ texts }) => texts.map(vector),
  embedQuery: async ({ text }) => Array.from(vector(text)),
};

const relleno = 'La vía elegida es la correcta y las partes fueron debidamente notificadas de cada actuación.\n'.repeat(8);
const sentencia = ({ exp, actor, demandado, fecha, asunto, extra = '' }) => [
  'PODER JUDICIAL DEL ESTADO\nJuzgado de Primera Instancia del Distrito Centro',
  `Expediente: ${exp}\nActor: ${actor}\nDemandado: ${demandado}`,
  `Sentencia definitiva. Ciudad de Puerto Lindero, a ${fecha}.`,
  `El arrendatario dejó de cubrir las rentas de ${asunto}.`,
  relleno,
  extra,
].join('\n\n');

const DOCS = {
  'uno.txt': sentencia({ exp: '43/2025', actor: 'Aurelio Barragán Cisneros', demandado: 'Benita Olmos Lerma', fecha: 'doce de marzo de dos mil veinticuatro', asunto: 'un local de panadería donde hacían pan' }),
  'dos.txt': sentencia({ exp: '143/2025', actor: 'Dalia Figueroa Herrera', demandado: 'Gaspar Montaño Osuna', fecha: '5 de abril de 2023', asunto: 'un consultorio dental', extra: 'Se tiene a la vista el expediente 43/2025 como antecedente.' }),
  'tres.txt': sentencia({ exp: '7 del 2022', actor: 'HILDA QUINTERO ROBLEDO', demandado: 'Néstor Tirado Valdivia', fecha: '03/11/2022', asunto: 'una bodega de granos' }),
  'cuatro.txt': sentencia({ exp: '88/2024', actor: 'Ofelia Sandoval Peralta', demandado: 'Ulises Zatarain Barraza', fecha: '2024-07-09', asunto: 'un taller mecánico' }),
};

function proyecto(docs = DOCS, { rotos = [] } = {}) {
  const projectDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'buscador-'));
  fs.mkdirSync(path.join(projectDataPath, 'context', 'files'), { recursive: true });
  const items = Object.entries(docs).map(([name, content], i) => {
    fs.writeFileSync(path.join(projectDataPath, 'context', 'files', `${i}.txt`), content);
    return { id: `id-${name}`, name, relPath: `casos/${name}`, source: 'upload', enabled: true, contentRef: `files/${i}.txt`, hash: `h${i}-${content.length}`, charCount: content.length };
  });
  for (const name of rotos) items.push({ id: `id-${name}`, name, relPath: `casos/${name}`, source: 'linked-folder', enabled: true });
  return { projectDataPath, items };
}

function indexar({ projectDataPath }, docs = DOCS) {
  const blocks = Object.entries(docs).map(([name, content]) => ({ relPath: `casos/${name}`, content }));
  store.add(projectDataPath, 'modelo:1', folderIndex.bothSizes(blocks).map((f) => [f.hash, vector(f.text)]));
}

const buscar = (p, query, extra = {}) => find({ ...p, query, config, embedder, ...extra });
const nombres = (r) => r.results.map((x) => x.name);

test('expediente: solo el número pedido y primero el que lo lleva de cabecera', async () => {
  const p = proyecto();
  for (const query of ['Necesito el expediente 43/2025', 'ábreme el exp. 43 del 2025', 'busca el 0043/2025', 'expediente 43-2025', 'expediente 43/25']) {
    const r = await buscar(p, query);
    assert.equal(r.kind, 'exact', query);
    assert.deepEqual(nombres(r), ['uno.txt', 'dos.txt'], query);
    assert.equal(r.results[0].reason, 'Coincide: expediente 43/2025', query);
    assert.match(r.results[0].line, /Expediente: 43\/2025/, query);
  }
  assert.deepEqual(nombres(await buscar(p, 'el asunto número 7/2022')), ['tres.txt']);
});

test('un expediente que no está nunca se cambia por otro número', async () => {
  const p = proyecto();
  indexar(p);
  for (const query of ['Necesito el expediente 44/2025', 'expediente 4/2025', '¿Dónde está el expediente 43/2024 de Aurelio Barragán?']) {
    const r = await buscar(p, query);
    assert.equal(r.kind, 'none', query);
    assert.deepEqual(r.results, [], query);
    assert.deepEqual([r.total, r.files], [0, 4]);
  }
});

test('nombres de dos palabras, apellido primero, en mayúsculas y sin ellas', async () => {
  const p = proyecto();
  const casos = [
    ['Busca la sentencia de Aurelio Barragán', 'uno.txt'],
    ['necesito lo de Barragán Cisneros, Aurelio', 'uno.txt'],
    ['dame el caso de barragan aurelio', 'uno.txt'],
    ['¿Cuál es el expediente de Hilda Quintero?', 'tres.txt'],
    ['dame el caso de quintero robledo hilda', 'tres.txt'],
  ];
  for (const [query, esperado] of casos) {
    const r = await buscar(p, query);
    assert.equal(r.kind, 'exact', query);
    assert.deepEqual(nombres(r), [esperado], query);
    assert.match(r.results[0].reason, /^Coincide: nombre /, query);
  }
});

test('una persona que no está no se presenta como coincidencia', async () => {
  const p = proyecto();
  indexar(p);
  for (const query of ['Busca la sentencia de Aurelio Figueroa', 'dame el caso de aurelio barragán olmos', '¿Cuál es el expediente de Teodora Jáuregui?']) {
    const r = await buscar(p, query);
    assert.equal(r.kind, 'none', query);
    assert.deepEqual(r.results, [], query);
  }
});

test('fechas escritas y numéricas en cualquiera de los dos sentidos', async () => {
  const p = proyecto();
  const casos = [
    ['La sentencia del 12/03/2024', 'uno.txt'],
    ['necesito la resolución del 12-03-24', 'uno.txt'],
    ['el fallo de fecha 12 de marzo de 2024', 'uno.txt'],
    ['¿Qué se resolvió el 5/4/2023?', 'dos.txt'],
    ['la sentencia del cinco de abril de dos mil veintitrés', 'dos.txt'],
    ['la del 3 de noviembre de 2022', 'tres.txt'],
    ['resolución del 09.07.2024', 'cuatro.txt'],
    ['la del 9 de julio', 'cuatro.txt'],
  ];
  for (const [query, esperado] of casos) {
    const r = await buscar(p, query);
    assert.equal(r.kind, 'exact', query);
    assert.deepEqual(nombres(r), [esperado], query);
    assert.match(r.results[0].reason, /^Coincide: fecha /, query);
  }
  const falta = await buscar(p, 'la sentencia del 13/03/2024');
  assert.deepEqual([falta.kind, falta.results.length], ['none', 0]);
});

test('el dato también se busca en el nombre del archivo, aunque no se haya podido leer', async () => {
  const p = proyecto(DOCS, { rotos: ['Exp_91-2023 Violeta Gallardo.pdf'] });
  for (const query of ['expediente 91/2023', 'el de Violeta Gallardo']) {
    const r = await buscar(p, query);
    assert.equal(r.kind, 'exact', query);
    assert.deepEqual(nombres(r), ['Exp_91-2023 Violeta Gallardo.pdf'], query);
    assert.match(r.results[0].reason, /en el nombre del archivo/, query);
    assert.equal(r.results[0].line, '');
    assert.deepEqual([r.total, r.files, r.unread], [1, 5, 1]);
  }
});

test('una errata se muestra como parecido, nunca como coincidencia', async () => {
  const p = proyecto();
  for (const query of ['Busca la sentencia de Aurelio Baragán', 'dame el caso de ofelia sandobal', 'la sentencia del 12 de marso de 2024']) {
    const r = await buscar(p, query);
    assert.equal(r.kind, 'similar', query);
    assert.equal(r.results.length, 1, query);
    assert.match(r.results[0].reason, /^Parecido a: /, query);
  }
});

test('una descripción se ordena por significado y no inventa coincidencias exactas', async () => {
  const p = proyecto();
  indexar(p);
  const r = await buscar(p, 'el caso donde no pagaban la renta de un negocio donde hacían pan');
  assert.equal(r.kind, 'meaning');
  assert.equal(r.results[0].name, 'uno.txt');
  assert.equal(r.results[0].reason, 'Parecido por significado');
  assert.match(r.results[0].line, /panadería/);
  assert.equal(r.results.length, 4);
  assert.deepEqual([r.partial, r.indexing], [false, false]);
  const general = await buscar(p, 'el juzgado de primera instancia donde estaba la bodega');
  assert.equal(general.kind, 'meaning');
  assert.equal(general.results[0].name, 'tres.txt');
});

test('«ver parecidos» salta la coincidencia exacta', async () => {
  const p = proyecto();
  indexar(p);
  const r = await buscar(p, 'expediente 43/2025', { similar: true });
  assert.equal(r.kind, 'meaning');
  assert.equal(r.results.length, 4);
});

test('sin modelo de búsqueda: exacta y palabras, con aviso de resultado parcial', async () => {
  const p = proyecto();
  const palabras = await buscar(p, 'un consultorio dental', { config: OFF });
  assert.deepEqual([palabras.kind, palabras.partial], ['words', true]);
  assert.equal(palabras.results[0].name, 'dos.txt');
  assert.match(palabras.results[0].reason, /^Coinciden palabras: /);
  const exacta = await buscar(p, 'expediente 88/2024', { config: OFF });
  assert.deepEqual([exacta.kind, exacta.partial, exacta.results[0].name], ['exact', false, 'cuatro.txt']);
});

test('con vectores a medias, lo que falta entra por palabras y se avisa', async () => {
  const p = proyecto();
  indexar(p, { 'uno.txt': DOCS['uno.txt'] });
  const r = await buscar(p, 'un consultorio dental');
  assert.deepEqual([r.kind, r.partial], ['meaning', true]);
  assert.ok(nombres(r).slice(0, 2).includes('dos.txt'));
});

test('el límite se respeta y nunca pasa de 20', async () => {
  const muchos = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`d${i}.txt`, sentencia({ exp: `${i + 1}/2025`, actor: 'Aurelio Barragán', demandado: 'Otro', fecha: '1 de enero de 2025', asunto: 'un taller' })]));
  const p = proyecto(muchos);
  indexar(p, muchos);
  assert.equal((await buscar(p, 'un taller', { limit: 3 })).results.length, 3);
  assert.equal((await buscar(p, 'un taller', { limit: 90 })).results.length, 20);
  assert.equal((await buscar(p, 'un taller')).results.length, 20);
});

test('no devuelve rutas absolutas, respeta los desactivados y no toca los vectores guardados', async () => {
  const p = proyecto();
  indexar(p);
  const antes = store.load(p.projectDataPath, 'modelo:1').size;
  p.items[0].enabled = false;
  const r = await buscar(p, 'expediente 43/2025');
  assert.deepEqual(nombres(r), ['dos.txt']);
  assert.deepEqual([r.total, r.files], [1, 3]);
  assert.deepEqual(Object.keys(r.results[0]).sort(), ['itemId', 'line', 'name', 'reason', 'relPath']);
  assert.ok(!path.isAbsolute(r.results[0].relPath));
  await buscar(p, 'un consultorio dental');
  store.reset();
  assert.equal(store.load(p.projectDataPath, 'modelo:1').size, antes);
});

test('una consulta vacía o un proyecto sin archivos no fallan', async () => {
  const p = proyecto();
  assert.deepEqual((await buscar(p, '   ')).results, []);
  const vacio = await buscar({ projectDataPath: p.projectDataPath, items: [] }, 'expediente 43/2025');
  assert.deepEqual([vacio.ok, vacio.total, vacio.files, vacio.results.length], [true, 0, 0, 0]);
});

test('con un apellido que está en varios, los mejores primero según el resto de la petición', async () => {
  const temas = ['un local de panadería donde hacían pan', 'un consultorio dental', 'una bodega de granos'];
  const nombresPropios = ['Aurelio', 'Benita', 'Casimiro', 'Dalia', 'Efraín', 'Fabiola', 'Gaspar', 'Hilda'];
  const docs = Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`d${i}.txt`, sentencia({
    exp: `${i + 1}/2025`, actor: `${nombresPropios[i % 8]} ${i < 9 ? 'Zatarain' : 'Ibarra'}`, demandado: `Otro ${i < 9 ? 'Lerma' : 'Osuna'}`,
    fecha: '1 de enero de 2025', asunto: temas[i % 3],
  })]));
  const p = proyecto(docs);
  indexar(p, docs);
  const solo = await buscar(p, 'busca lo de Zatarain', { limit: 5 });
  assert.deepEqual([solo.kind, solo.total, solo.results.length], ['exact', 9, 5]);
  assert.equal(solo.results[0].reason, 'Coincide: nombre Zatarain');
  const descrito = await buscar(p, 'el asunto de zatarain sobre un consultorio de un dentista');
  assert.deepEqual([descrito.kind, descrito.total], ['exact', 9]);
  assert.deepEqual(nombres(descrito).slice(0, 3).sort(), ['d1.txt', 'd4.txt', 'd7.txt']);
  const dos = await buscar(p, 'el de Dalia Zatarain del 1 de enero de 2025', { limit: 3 });
  assert.equal(dos.results[0].name, 'd3.txt');
  assert.ok(dos.total > 3);
});
