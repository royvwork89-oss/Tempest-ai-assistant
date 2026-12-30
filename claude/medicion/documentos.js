// Mide en qué puesto queda el documento correcto entre 300 parecidos. Solo recupera: no abre la app ni usa el modelo de chat.
// Uso: node documentos.js <carpeta de trabajo temporal> [--equipo laptop|desktop] [--semilla N]
// La columna «motor» es services/context/doc.finder.js, el de la app.
// Sin --reordenar mide todo menos el reordenador; con --reordenar lo añade sobre lo guardado (se puede repetir).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const argumentos = process.argv.slice(2);
const posEquipo = argumentos.indexOf('--equipo');
const equipo = posEquipo >= 0 ? argumentos[posEquipo + 1] : 'laptop';
const posSemilla = argumentos.indexOf('--semilla');
const semilla = posSemilla >= 0 ? Number(argumentos[posSemilla + 1]) : 20261230;
const trabajo = path.resolve(argumentos[0] || path.join(require('os').tmpdir(), 'tempest-documentos'));
process.env.APP_DATA_DIR = path.join(trabajo, 'app');
process.env.HARDWARE_PROFILE = equipo;
delete process.env.TEMPEST_EXPERIMENTS;

const { preparar } = require('./corpus.documentos');
const BACKEND = path.join(__dirname, '../../backend');
const R = (p) => require(path.join(BACKEND, p));
const MODELOS = process.env.TEMPEST_MODELOS || 'E:/Proyectos/IA/modelos';
const EMBED = 'bge-m3-Q8_0.gguf';
const RERANK = 'bge-reranker-v2-m3-Q8_0.gguf';
const RRF_K = 60;
const CANDIDATOS = 20;

const salida = path.join(__dirname, 'resultados', `doc-motor-${semilla}`);
const estado = path.join(trabajo, 'estado.json');
const registrar = console.log;
console.log = () => {};

const MESES = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre';
const DIAS = 'uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte veintiuno veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve treinta'.split(' ');
const ANIOS = ['veinte', 'veintiuno', 'veintidos', 'veintitres', 'veinticuatro', 'veinticinco', 'veintiseis'];
const plano = (t) => String(t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const fechasDe = (texto) => {
  const t = plano(texto)
    .replace(new RegExp(`dos mil (${ANIOS.join('|')})\\b`, 'g'), (_, a) => String(2020 + ANIOS.indexOf(a)))
    .replace(new RegExp(`\\b(${DIAS.join('|')}) de (?=(${MESES.replace(/ /g, '|')}) )`, 'g'), (_, d) => `${DIAS.indexOf(d) + 1} de `);
  return [...t.matchAll(new RegExp(`\\b(\\d{1,2}) de (${MESES.replace(/ /g, '|')}) (?:de|del) (\\d{4})`, 'g'))].map((m) => `${Number(m[1])} de ${m[2]} de ${m[3]}`);
};
const expedientesDe = (texto) => [...String(texto).matchAll(/\b(\d{1,4})\s*(?:\/|\s+del?\s+)\s*(20\d\d)\b/g)].map((m) => `${Number(m[1])}/${m[2]}`);
const COMUNES = new Set('de del la el los las en que por con para una uno donde sobre como sus les mas pero sin caso juicio expediente documento sentencia'.split(' '));
const palabras = (t) => plano(t).split(/[^a-z0-9ñ]+/).filter(Boolean);

function exacta(peticion, docs) {
  const exps = expedientesDe(peticion);
  const fechas = fechasDe(peticion);
  const w = palabras(peticion);
  const trios = [];
  for (let i = 0; i + 3 <= w.length; i++) {
    const trio = w.slice(i, i + 3);
    if (trio.every((x) => x.length > 2 && !COMUNES.has(x) && !/\d/.test(x))) trios.push(` ${trio.join(' ')} `);
  }
  const hallados = [];
  for (const doc of docs) {
    let puntos = 0;
    for (const e of exps) puntos += doc.exps.filter((x) => x === e).length + (doc.cabeza.exps.includes(e) ? 10 : 0);
    for (const f of fechas) puntos += doc.fechas.filter((x) => x === f).length + (doc.cabeza.fechas.includes(f) ? 10 : 0);
    for (const t of trios) puntos += (doc.plano.split(t).length - 1) + (doc.cabeza.plano.includes(t) ? 10 : 0);
    if (puntos > 0) hallados.push({ id: doc.id, puntos });
  }
  return hallados.sort((a, b) => b.puntos - a.puntos);
}

const rrf = (...listas) => {
  const suma = new Map();
  for (const lista of listas) lista.forEach((id, i) => suma.set(id, (suma.get(id) || 0) + 1 / (RRF_K + i + 1)));
  return [...suma].sort((a, b) => b[1] - a[1]).map(([id]) => id);
};
const reloj = () => { const t = process.hrtime.bigint(); return () => Number(process.hrtime.bigint() - t) / 1e9; };

async function principal() {
  setInterval(() => {}, 1000);
  const nlc = await import(pathToFileURL(path.join(BACKEND, 'node_modules/node-llama-cpp/dist/index.js')).href);
  let llama;
  const cargar = async () => (llama ||= await nlc.getLlama({ logLevel: 'error' }));
  const embedder = R('services/chatdocs/doc.embedder');
  embedder.setDeps({ llama: cargar, modelPath: () => `${MODELOS}/${EMBED}`, residency: { runEmbedTask: async (task) => ({ ran: true, result: await task() }) } });
  const indice = R('services/context/folder.index');
  const config = { enabled: true, model: { modelId: EMBED } };
  const { preselect, rankFragments, fragmentsOf } = indice;
  indice.preselect = (a) => preselect({ ...a, config, embedder });
  indice.rankFragments = (a) => rankFragments({ ...a, config, embedder, busy: () => false });

  const linked = R('services/context/linked-folder.service');
  const provider = R('services/context/providers/linked-folder.provider');
  const retriever = R('services/chatdocs/chat-docs.retriever');
  const store = R('services/context/fragment.store');
  const { assemble } = R('services/context/assembler');
  const { find } = R('services/context/doc.finder');
  const { wantsMeaning } = R('services/context/file.selector');
  const { tokensToProvisionalChars } = R('services/chatdocs/chat-docs.service');
  const { getDocFragmentTokens } = R('services/localai/token.profiles');
  const filesMaxChars = tokensToProvisionalChars(getDocFragmentTokens(equipo));

  const carpeta = path.join(trabajo, 'expedientes');
  const { docs: corpus, peticiones } = preparar(carpeta, semilla);
  const projectDataPath = path.join(trabajo, 'proyecto');
  fs.rmSync(projectDataPath, { recursive: true, force: true });

  let t = reloj();
  await linked.generateLinkedFolderIndex(projectDataPath, carpeta, { folder: { id: 'medicion', label: 'expedientes', path: carpeta, images: 'text' } });
  const lectura = t();
  const manifest = linked.loadLinkedFolderManifest(projectDataPath);
  const items = Object.keys(manifest.files).map((relPath, i) => ({ id: `i${i}`, name: path.basename(relPath), relPath, source: 'linked-folder', enabled: true, alwaysInclude: false, includeWhenMentioned: true, priority: 'normal' }));
  const blocks = await provider.provide({ items, projectDataPath });
  t = reloj();
  const tarea = indice.prepare({ projectDataPath, blocks, config, embedder, busy: () => false });
  await tarea;
  const vectores = t();
  t = reloj();
  await indice.preselect({ projectDataPath, blocks, question: '¿expediente de arrendamiento?' });
  const cabeceras = t();

  const id = (relPath) => path.basename(relPath);
  const modelo = embedder.describeModel(EMBED);
  const conocidos = store.load(projectDataPath, modelo);
  const fragmentos = [...fragmentsOf(blocks), ...blocks.flatMap((b) => retriever.splitIntoChunks(b.content).map((c) => ({ relPath: b.relPath, text: c.text })))]
    .map((f) => ({ id: id(f.relPath), text: f.text, v: conocidos.get(crypto.createHash('sha256').update(f.text).digest('hex').slice(0, 32)) }))
    .filter((f) => f.v);
  const docs = blocks.map((b) => {
    const cabeza = b.content.slice(0, 600);
    return { id: id(b.relPath), content: b.content, exps: expedientesDe(b.content), fechas: fechasDe(b.content), plano: ` ${palabras(b.content).join(' ')} `,
      cabeza: { exps: expedientesDe(cabeza), fechas: fechasDe(cabeza), plano: ` ${palabras(cabeza).join(' ')} ` } };
  });
  registrar(`lectura ${lectura.toFixed(1)} s · vectores ${vectores.toFixed(1)} s (${fragmentos.length} fragmentos) · cabeceras ${cabeceras.toFixed(1)} s · caracteres ${blocks.reduce((n, b) => n + b.content.length, 0)}`);

  await embedder.embedQuery({ text: 'calentamiento', modelId: EMBED });
  const filas = [];
  for (const [n, p] of peticiones.entries()) {
    const fila = { ...p, orden: {}, segundos: {}, puntaje: {} };

    t = reloj();
    const motor = await find({ projectDataPath, items, query: p.texto, config, embedder });
    fila.segundos.motor = t();
    fila.orden.motor = motor.results.map((x) => id(x.relPath));
    fila.kind = motor.kind;
    fila.total = motor.total;

    t = reloj();
    const elegidos = await indice.preselect({ projectDataPath, blocks, question: p.texto });
    const significado = wantsMeaning(p.texto) ? await indice.rankFragments({ projectDataPath, blocks, question: p.texto }) : [];
    const meta = await assemble({ items, projectDataPath, settings: {}, userMessage: p.texto, question: p.texto, dynamicMaxChars: 18000, filesMaxChars });
    fila.segundos.hoy = t();
    const enviados = new Set((meta.sources || []).map((s) => id(s.relPath)));
    const pool = (elegidos.length > 0 ? blocks.filter((b) => elegidos.includes(b.relPath)) : blocks)
      .flatMap((b) => retriever.splitIntoChunks(b.content).map((c) => ({ text: c.text, id: id(b.relPath) })));
    const terminos = retriever.tokenize(p.texto).join(' ');
    const prioridad = [...retriever.rankChunks(pool, terminos).ranked.map((r) => pool[r.index].id), ...significado.map((m) => id(m.relPath)), ...elegidos.map(id), ...enviados];
    fila.orden.hoy = [...new Set(prioridad)].filter((x) => enviados.has(x));
    fila.modo = meta.report.mode;
    fila.pregunta = wantsMeaning(p.texto);
    fila.enviados = enviados.size;

    t = reloj();
    const hallados = exacta(p.texto, docs);
    fila.segundos.exacta = t();
    fila.orden.exacta = hallados.map((h) => h.id);
    fila.puntaje.exacta = hallados.length;

    t = reloj();
    const crudo = await embedder.embedQuery({ text: p.texto, modelId: EMBED });
    const norma = Math.hypot(...crudo) || 1;
    const q = Float32Array.from(crudo, (x) => x / norma);
    const mejor = new Map();
    for (const f of fragmentos) {
      let s = 0;
      for (let i = 0; i < q.length; i++) s += f.v[i] * q[i];
      const previo = mejor.get(f.id);
      if (!previo) mejor.set(f.id, { s, todos: [s], textos: [[s, f.text]] });
      else { previo.todos.push(s); previo.textos.push([s, f.text]); if (s > previo.s) previo.s = s; }
    }
    const porSignificado = [...mejor].sort((a, b) => b[1].s - a[1].s);
    fila.segundos.significado = t();
    fila.orden.significado = porSignificado.map(([x]) => x);
    fila.puntaje.significado = porSignificado[0][1].s;
    const tres = (v) => v.todos.sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0) / Math.min(v.todos.length, 3);
    fila.orden.significado3 = [...mejor].map(([x, v]) => [x, tres(v)]).sort((a, b) => b[1] - a[1]).map(([x]) => x);
    fila.segundos.significado3 = fila.segundos.significado;

    const lugar = new Map(fila.orden.significado.map((x, i) => [x, i]));
    const primeros = hallados.slice().sort((a, b) => b.puntos - a.puntos || lugar.get(a.id) - lugar.get(b.id)).map((h) => h.id);
    const conPrimeros = (lista) => [...primeros, ...lista.filter((x) => !primeros.includes(x))];
    fila.orden.combinada = conPrimeros(fila.orden.significado);
    fila.segundos.combinada = fila.segundos.exacta + fila.segundos.significado;

    fila.orden.combinada3 = conPrimeros(fila.orden.significado3);
    fila.segundos.combinada3 = fila.segundos.combinada;

    t = reloj();
    const lexico = retriever.rankChunks(docs.map((d) => ({ text: d.content })), p.texto).ranked.map((r) => docs[r.index].id);
    const sLexico = t();
    fila.orden.palabras = lexico;
    fila.segundos.palabras = sLexico;
    const mezcla = rrf(fila.orden.significado, lexico);
    fila.orden.fusion = conPrimeros(mezcla);
    fila.segundos.fusion = fila.segundos.combinada + sLexico;

    fila.candidatos = fila.orden.combinada3.slice(0, CANDIDATOS).map((x) => ({ id: x, texto: `${docs.find((d) => d.id === x).content.slice(0, 350)}\n${mejor.get(x).textos.sort((a, b) => b[0] - a[0]).slice(0, 3).map((f) => f[1]).join('\n')}` }));
    fila.primeros = primeros;
    filas.push(fila);
    if ((n + 1) % 20 === 0) registrar(`${n + 1}/${peticiones.length}`);
  }

  const base = { fecha: new Date().toISOString(), equipo, documentos: docs.length, fragmentos: fragmentos.length, caracteres: blocks.reduce((n, b) => n + b.content.length, 0), indexado: { lectura, vectores, cabeceras } };
  fs.writeFileSync(estado, JSON.stringify({ base, filas }));
  resumir(base, filas);
  process.exit(0);
}

// Segunda pasada aparte y reanudable: el reordenador en la misma ejecución agotaba la memoria de CUDA.
async function reordenar() {
  setInterval(() => {}, 1000);
  const nlc = await import(pathToFileURL(path.join(BACKEND, 'node_modules/node-llama-cpp/dist/index.js')).href);
  const llama = await nlc.getLlama({ logLevel: 'error' });
  const model = await llama.loadModel({ modelPath: `${MODELOS}/${RERANK}`, gpuLayers: 0 });
  const context = await model.createRankingContext({ contextSize: 2048 });
  const { base, filas } = JSON.parse(fs.readFileSync(estado, 'utf8'));
  for (const [n, fila] of filas.entries()) {
    if (fila.orden.reranker) continue;
    const t = reloj();
    const puntos = await context.rankAll(fila.texto, fila.candidatos.map((c) => c.texto));
    const nota = new Map(fila.candidatos.map((c, i) => [c.id, puntos[i]]));
    const reordenados = fila.candidatos.map((c) => c.id).sort((a, b) => nota.get(b) - nota.get(a));
    const fijos = fila.primeros.length > 0 && fila.primeros.length <= 5 ? fila.primeros : [];
    fila.orden.reranker = [...fijos, ...reordenados.filter((x) => !fijos.includes(x)), ...fila.orden.combinada3.slice(CANDIDATOS)];
    fila.segundos.reranker = fila.segundos.combinada3 + t();
    fila.puntaje.reranker = Math.max(...puntos);
    fs.writeFileSync(estado, JSON.stringify({ base, filas }));
    if ((n + 1) % 10 === 0) registrar(`reordenadas ${n + 1}/${filas.length}`);
  }
  resumir(base, filas);
  process.exit(0);
}

function resumir(base, filas) {
  const reranker = filas.every((f) => f.orden.reranker);
  const variantes = Object.keys(filas[0].orden);
  const puesto = (f, v) => (f.orden[v].indexOf(f.doc) + 1) || Infinity;
  const pct = (lista, cond) => (lista.length ? Math.round((100 * lista.filter(cond).length) / lista.length) : 0);
  const grupos = [['A', (f) => f.grupo === 'A'], ['A-expediente', (f) => f.grupo === 'A' && f.clase === 'expediente'], ['A-nombre', (f) => f.grupo === 'A' && f.clase === 'nombre'], ['A-fecha', (f) => f.grupo === 'A' && f.clase === 'fecha'], ['B', (f) => f.grupo === 'B'], ['B con ?', (f) => f.grupo === 'B' && f.pregunta], ['B sin ?', (f) => f.grupo === 'B' && !f.pregunta], ['C', (f) => f.grupo === 'C'], ['C-nombre2', (f) => f.clase === 'nombre2' && f.grupo === 'C'], ['C-invertido', (f) => f.clase === 'invertido' && f.grupo === 'C'], ['C-fechanum', (f) => f.clase === 'fechanum' && f.grupo === 'C'], ['E-errata', (f) => f.grupo === 'E'], ['A+C', (f) => f.grupo === 'A' || f.grupo === 'C'], ['P-apellido+descripcion', (f) => f.grupo === 'P'], ['S-solo apellido', (f) => f.grupo === 'S']];
  const resumen = { ...base, grupos: {}, ausentes: {} };
  for (const [nombre, cond] of grupos) {
    const lista = filas.filter(cond);
    resumen.grupos[nombre] = { n: lista.length };
    for (const v of variantes) {
      resumen.grupos[nombre][v] = { primero: pct(lista, (f) => puesto(f, v) === 1), cinco: pct(lista, (f) => puesto(f, v) <= 5), diez: pct(lista, (f) => puesto(f, v) <= 10), veinte: pct(lista, (f) => puesto(f, v) <= 20), segundos: Number((lista.reduce((s, f) => s + f.segundos[v], 0) / (lista.length || 1)).toFixed(3)) };
    }
  }
  const corte = (hay, falta, clave) => {
    const si = filas.filter(hay).map((f) => f.puntaje[clave]);
    const no = filas.filter(falta).map((f) => f.puntaje[clave]);
    let elegido = null;
    for (const c of [...si, ...no]) {
      const acierto = (si.filter((x) => x >= c).length / si.length + no.filter((x) => x < c).length / no.length) / 2;
      if (!elegido || acierto > elegido.acierto) elegido = { c, acierto };
    }
    return { corte: Number(elegido.c.toFixed(4)), existentesConservados: si.filter((x) => x >= elegido.c).length + '/' + si.length, ausentesDetectados: no.filter((x) => x < elegido.c).length + '/' + no.length };
  };
  const sinExacta = (cond) => filas.filter(cond).filter((f) => f.puntaje.exacta === 0).length + '/' + filas.filter(cond).length;
  resumen.ausentes = {
    exactaSinCoincidencia: { A: sinExacta((f) => f.grupo === 'A'), NA: sinExacta((f) => f.grupo === 'NA'), B: sinExacta((f) => f.grupo === 'B'), NB: sinExacta((f) => f.grupo === 'NB') },
    significadoB: corte((f) => f.grupo === 'B', (f) => f.grupo === 'NB', 'significado'),
    significadoA: corte((f) => f.grupo === 'A', (f) => f.grupo === 'NA', 'significado'),
    rerankerB: reranker ? corte((f) => f.grupo === 'B', (f) => f.grupo === 'NB', 'reranker') : null,
    hoyNoEnviaNada: { NA: filas.filter((f) => f.grupo === 'NA' && f.enviados === 0).length, NB: filas.filter((f) => f.grupo === 'NB' && f.enviados === 0).length },
  };
  const tipos = (cond) => filas.filter(cond).reduce((m, f) => ({ ...m, [f.kind]: (m[f.kind] || 0) + 1 }), {});
  resumen.motor = {
    tipos: Object.fromEntries(['A', 'B', 'C', 'E', 'P', 'S', 'NA', 'NB', 'NC'].map((g) => [g, tipos((f) => f.grupo === g)])),
    peorSegundos: Number(Math.max(...filas.map((f) => f.segundos.motor)).toFixed(3)),
    primeraSegundos: Number(filas[0].segundos.motor.toFixed(3)),
    mediaSegundos: Number((filas.reduce((s, f) => s + f.segundos.motor, 0) / filas.length).toFixed(3)),
    candidatos: Object.fromEntries(['P', 'S'].map((g) => [g, Math.round(filas.filter((f) => f.grupo === g).reduce((s, f) => s + f.total, 0) / (filas.filter((f) => f.grupo === g).length || 1))])),
    fallos: filas.filter((f) => !['P', 'S'].includes(f.grupo) && (f.doc ? !(puesto(f, 'motor') <= (f.grupo === 'B' ? 20 : 5)) : f.kind === 'exact' || f.kind === 'similar')).map((f) => `${f.grupo} ${f.clase} [${f.kind}] ${f.grupo === 'B' ? f.doc : f.texto}`),
  };
  resumen.hoyModos = filas.reduce((m, f) => ({ ...m, [`${f.grupo}:${f.modo}`]: (m[`${f.grupo}:${f.modo}`] || 0) + 1 }), {});

  fs.mkdirSync(salida, { recursive: true });
  fs.writeFileSync(path.join(salida, 'resumen.json'), JSON.stringify(resumen, null, 1));
  fs.writeFileSync(path.join(salida, 'peticiones.json'), JSON.stringify(filas.map(({ candidatos, primeros, ...f }) => ({ ...f, orden: Object.fromEntries(variantes.map((v) => [v, { puesto: f.doc ? puesto(f, v) : null, cinco: f.orden[v].slice(0, 5) }])) })), null, 1));
  registrar(JSON.stringify(resumen));
}

(argumentos.includes('--reordenar') ? reordenar : principal)().catch((e) => {
  process.stderr.write(`No se pudo medir: ${e.stack}\n`);
  process.exit(1);
});
