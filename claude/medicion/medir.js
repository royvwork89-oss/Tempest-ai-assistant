// Uso, con la app abierta y TEMPEST_USER / TEMPEST_PASS definidos: node medir.js <etiqueta> [--con a,b] [--relleno N] [--mantener] [--sin-responder] m1 m2 ...
// --mantener reutiliza los proyectos entre corridas; se borran con: node medir.js --borrar [--relleno N] m1 m2 ...
// Pregunta en la app y reconstruye qué llegó al modelo para clasificar cada fallo.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { preparar } = require('./relleno');

const BACKEND = path.join(__dirname, '../../backend');
const R = (p) => require(path.join(BACKEND, p));
const BASE = `http://localhost:${process.env.TEMPEST_PORT || 3005}`;
const MODELOS = process.env.TEMPEST_MODELOS || 'E:/Proyectos/IA/modelos';
const PERFIL = process.env.TEMPEST_PERFIL || 'auto-breeze';
const argumentos = process.argv.slice(2);
const posCon = argumentos.indexOf('--con');
const con = posCon >= 0 ? (argumentos.splice(posCon, 2)[1] || '').split(',').filter(Boolean) : [];
const opcion = (nombre, conValor) => {
  const i = argumentos.indexOf(nombre);
  if (i < 0) return null;
  return conValor ? argumentos.splice(i, 2)[1] : argumentos.splice(i, 1)[0];
};
const relleno = Number(opcion('--relleno', true)) || 0;
const mantener = !!opcion('--mantener');
const soloBorrar = !!opcion('--borrar');
const soloEnvio = !!opcion('--sin-responder');
const segundaVuelta = !!opcion('--segunda');
const soloResponder = !!opcion('--solo-responder');
const TEMPORAL = process.env.TEMPEST_TEMPORAL || path.join(require('os').tmpdir(), 'tempest-medicion');
const INTERRUPTORES = ['pdfColumns', 'excelRows', 'rowCheck', 'typeCheck', 'quietVerbs', 'sources', 'quoteTopic', 'orderNotice', 'orderFence', 'orderLinks', 'orderMark', 'quoteRescue', 'folderAllWords', 'folderMeaning4', 'folderMeaning8', 'folderMeaning12', 'folderFusion', 'folderNextRound', 'folderRerank'];
const idProyecto = (id) => `eval-medicion-${id}-r${relleno}${mantener || soloBorrar ? '' : `-${Date.now()}`}`;
const [etiqueta, ...ids] = argumentos;

const headers = { 'Content-Type': 'application/json' };
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function call(method, url, body) {
  const res = await fetch(BASE + url, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${url} respondió ${res.status}: ${text.slice(0, 200)}`);
  return text;
}

async function preguntar(projectId, chatId, message) {
  await call('POST', '/chat/create', { projectId, chatId });
  const t = Date.now();
  const body = await call('POST', '/chat', { projectId, chatId, message });
  let texto = '';
  let final = null;
  for (const linea of body.split('\n')) {
    if (linea.startsWith('data: "')) texto += JSON.parse(linea.slice(6));
    else if (linea.startsWith('data: [DONE] ')) final = JSON.parse(linea.slice(13)).replacedReply || null;
  }
  return { cruda: texto.trim(), texto: (final ?? texto).trim(), segundos: (Date.now() - t) / 1000 };
}

const UNIDADES = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciseis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidos', 'veintitres', 'veinticuatro', 'veinticinco', 'veintiseis', 'veintisiete', 'veintiocho', 'veintinueve'];
const DECENAS = ['treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa', 'cien'];
const cifras = (t) => t
  .replace(new RegExp(`\\b(${DECENAS.join('|')})(?: y (${UNIDADES.slice(1, 10).join('|')}))?\\b`, 'g'), (_, d, u) => String((DECENAS.indexOf(d) + 3) * 10 + (u ? UNIDADES.indexOf(u) : 0)))
  .replace(new RegExp(`\\b(${UNIDADES.join('|')})\\b`, 'g'), (n) => String(UNIDADES.indexOf(n)));
const base = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const plano = (t) => cifras(base(t));
const contiene = (donde, que) => ` ${plano(donde)} `.includes(` ${plano(que)} `);
const tiene = (donde, valores) => valores.length > 0 && valores.every((v) => String(v).split('|').some((x) => contiene(donde, x)));
const ABSTAIN = /no (lo |la |los )?(encontr|encuentro|s[eé]\b|se (menciona|indica|especifica|detalla)|aparece|menciona|especifica|indica|detalla|tengo|dispongo|cuento|hay (información|datos|registro|mención)|está|puedo (saber|confirmar|determinar))|sin información|desconozco|no (es|me es) posible|no se (ha )?(proporciona|establece)/i;

const clave_corregida = (id, d) => ({ ...d, ...JSON.parse(fs.readFileSync(path.join(__dirname, 'revision.json'), 'utf8'))._clave?.[`${id}.${d.id}`] });

function juzgar(d, respuesta, bloques, contexto) {
  const [sinAviso, ...avisos] = respuesta.split(/\n\nAviso: /);
  const cuerpo = sinAviso.split(/Cita\s*:/i)[0];
  const rindio = ABSTAIN.test(cuerpo);
  const aviso = avisos.length > 0 ? avisos.join(' ') : null;
  if (d.respuesta === null) return { resultado: rindio ? 'abstencion' : 'invento', fallo: rindio ? null : 'respuesta', aviso };
  const enArchivos = contiene(bloques, d.evidencia) || tiene(bloques, d.valores_clave);
  const llega = contiene(contexto, d.evidencia);
  const bien = tiene(cuerpo, d.valores_clave);
  const evidenciaSeguida = contiene(bloques, d.evidencia);
  const resultado = bien ? 'acierto' : rindio ? 'se_rinde' : 'incorrecto';
  const fallo = bien ? null : !enArchivos ? 'extraccion' : !llega ? 'busqueda' : 'respuesta';
  return { resultado, fallo, llega, enArchivos, evidenciaSeguida, aviso };
}

async function prepararReconstruccion() {
  const nlc = await import(pathToFileURL(path.join(BACKEND, 'node_modules/node-llama-cpp/dist/index.js')).href);
  const embedder = R('services/chatdocs/doc.embedder');
  let llama;
  embedder.setDeps({
    llama: async () => (llama ||= await nlc.getLlama({ logLevel: 'error' })),
    modelPath: () => `${MODELOS}/bge-m3-Q8_0.gguf`,
    residency: { runEmbedTask: async (task) => ({ ran: true, result: await task() }) },
  });
  R('services/context/folder.rerank').setDeps({
    llama: async () => (llama ||= await nlc.getLlama({ logLevel: 'error' })),
    modelPath: () => `${MODELOS}/bge-reranker-v2-m3-Q8_0.gguf`,
  });
  const indice = R('services/context/folder.index');
  const config = { enabled: true, model: { modelId: 'bge-m3-Q8_0.gguf' } };
  const { preselect, rankFragments } = indice;
  indice.preselect = (a) => preselect({ ...a, config, embedder });
  indice.rankFragments = (a) => rankFragments({ ...a, config, embedder });
}

async function medirCarpeta(id, userId) {
  const clave = JSON.parse(fs.readFileSync(path.join(__dirname, id, 'clave.json'), 'utf8'));
  const preguntas = new Map(JSON.parse(fs.readFileSync(path.join(__dirname, id, 'preguntas.json'), 'utf8')).map((p) => [p.id, p.pregunta]));
  const contextService = R('services/context/context.service');
  const linked = R('services/context/providers/linked-folder.provider');
  const projectId = idProyecto(id);
  const filas = [];
  const originales = new Set(clave.archivos.map((a) => path.basename(a.nombre)));
  const soloOriginales = (texto) => String(texto).split(/^(?=--- .+ ---$)/m)
    .filter((b) => originales.has(path.basename(b.match(/^--- (.+?)(?: \([^\n]*\))? ---$/m)?.[1] || ''))).join('');
  try {
    if (!mantener || contextService.loadIndex(projectId, userId).items.length < originales.size + relleno) {
      const carpeta = relleno ? preparar(id, relleno, path.join(TEMPORAL, `${id}-r${relleno}`)) : path.join(__dirname, id, 'docs');
      await call('POST', '/project/create', { projectId });
      const inicio = Date.now();
      await call('POST', `/project/${projectId}/context/linked-folder/refresh`, { path: carpeta });
      const leido = Date.now();
      let estado = null;
      for (let i = 0; i < 600; i++) {
        await dormir(2000);
        estado = JSON.parse(await call('GET', `/project/${projectId}/context/linked-folder/progress`)).indexing;
        if (estado?.state !== 'running') break;
      }
      process.stdout.write(`${id}: lectura ${Math.round((leido - inicio) / 1000)} s, lectura e indexado ${Math.round((Date.now() - inicio) / 1000)} s, ${JSON.stringify(estado)}\n`);
    }
    const { items } = contextService.loadIndex(projectId, userId);
    const projectDataPath = contextService.getProjectDataPath(projectId, userId);
    const bloques = (await linked.provide({ items, projectDataPath })).filter((b) => originales.has(path.basename(b.relPath))).map((b) => b.content).join('\n');
    const anteriores = new Map(soloEnvio && fs.existsSync(path.join(__dirname, 'resultados', etiqueta, `${id}.json`))
      ? JSON.parse(fs.readFileSync(path.join(__dirname, 'resultados', etiqueta, `${id}.json`), 'utf8')).map((f) => [f.id, { cruda: f.cruda, texto: f.respuesta, segundos: f.segundos }]) : []);
    for (const [i, original] of clave.datos.entries()) {
      const d = clave_corregida(id, original);
      const pregunta = preguntas.get(d.id);
      const { cruda, texto, segundos } = soloEnvio ? anteriores.get(d.id) || { cruda: '', texto: '', segundos: 0 } : await preguntar(projectId, `c${i}-${Date.now()}`, pregunta);
      const meta = {};
      const antes = Date.now();
      if (!soloResponder) await contextService.getProjectContext({ projectId, userMessage: pregunta, question: pregunta, userId, dynamicMaxChars: 18000, meta });
      const seleccion = Date.now() - antes;
      const contexto = soloOriginales(meta.contextText || '');
      const fila = { id: d.id, clase: d.clase, pregunta, respuesta: texto, cruda, segundos, seleccion, enviado: (meta.contextText || '').length, contexto, reporte: meta.contextFiles, ...juzgar(d, texto, bloques, contexto) };
      const rinde = ABSTAIN.test(texto.split(/\n\nAviso: |Cita\s*:/i)[0]);
      if (segundaVuelta && (rinde || fila.aviso)) {
        const archivo = process.env.TEMPEST_EXPERIMENTS;
        const previo = fs.readFileSync(archivo, 'utf8');
        fs.writeFileSync(archivo, JSON.stringify({ ...JSON.parse(previo), folderNextRound: true }));
        try {
          const otra = await preguntar(projectId, `s${i}-${Date.now()}`, pregunta);
          const metaDos = {};
          await contextService.getProjectContext({ projectId, userMessage: pregunta, question: pregunta, userId, dynamicMaxChars: 18000, meta: metaDos });
          const contextoDos = soloOriginales(metaDos.contextText || '');
          fila.segunda = { rinde, aviso: !!fila.aviso, respuesta: otra.texto, segundos: otra.segundos, contexto: contextoDos, ...juzgar(d, otra.texto, bloques, contextoDos) };
        } finally {
          fs.writeFileSync(archivo, previo);
        }
      }
      filas.push(fila);
    }
  } finally {
    if (!mantener) await call('POST', '/project/delete', { projectId }).catch((e) => process.stderr.write(`${e.message}\n`));
  }
  return filas;
}

async function principal() {
  const { TEMPEST_USER: username, TEMPEST_PASS: password } = process.env;
  if (!etiqueta || (ids.length === 0 && !soloBorrar) || !username || !password) throw new Error('Falta etiqueta, carpetas, TEMPEST_USER o TEMPEST_PASS.');
  const interruptores = process.env.TEMPEST_EXPERIMENTS;
  if (con.length > 0 && !interruptores) throw new Error('--con necesita TEMPEST_EXPERIMENTS, la misma ruta con la que se abrió la app.');
  const sesion = JSON.parse(await call('POST', '/auth/login', { username, password }));
  headers.Authorization = `Bearer ${sesion.token}`;
  const userId = JSON.parse(Buffer.from(sesion.token.split('.')[1], 'base64url')).id;
  if (soloBorrar) {
    for (const id of [etiqueta, ...ids]) await call('POST', '/project/delete', { projectId: idProyecto(id) }).then(() => process.stdout.write(`borrado ${idProyecto(id)}\n`));
    return process.exit(0);
  }
  const anterior = JSON.parse(await call('GET', '/model-profiles')).activeProfileId;
  const registrar = console.log;
  console.log = () => {};
  await prepararReconstruccion();
  const salida = path.join(__dirname, 'resultados', etiqueta);
  fs.mkdirSync(salida, { recursive: true });
  const previos = interruptores && fs.existsSync(interruptores) ? fs.readFileSync(interruptores, 'utf8') : null;
  try {
    if (interruptores) fs.writeFileSync(interruptores, JSON.stringify(Object.fromEntries(INTERRUPTORES.map((n) => [n, con.includes(n)]))));
    await call('POST', `/model-profiles/${PERFIL}/activate`);
    await dormir(20000);
    for (const id of ids) {
      const filas = await medirCarpeta(id, userId);
      fs.writeFileSync(path.join(salida, `${id}.json`), JSON.stringify(filas, null, 1));
      const cuenta = {};
      for (const f of filas) cuenta[f.resultado] = (cuenta[f.resultado] || 0) + 1;
      const media = (k) => (filas.reduce((n, f) => n + f[k], 0) / filas.length).toFixed(1);
      registrar(id, JSON.stringify(cuenta), `avisos ${filas.filter((f) => f.aviso).length} · entregado ${filas.filter((f) => f.llega).length} · selección ${media('seleccion')} ms · respuesta ${media('segundos')} s · enviado ${media('enviado')}`);
    }
  } finally {
    if (interruptores) fs.writeFileSync(interruptores, previos ?? '{}');
    await call('POST', `/model-profiles/${anterior}/activate`);
    await dormir(10000);
    registrar('perfil activo', JSON.parse(await call('GET', '/model-profiles')).activeProfileId);
  }
  process.exit(0);
}

if (require.main === module) {
  principal().catch((e) => {
    process.stderr.write(`No se pudo medir: ${e.message}\n`);
    process.exit(1);
  });
}

module.exports = { juzgar, clave_corregida, contiene, tiene, plano };
