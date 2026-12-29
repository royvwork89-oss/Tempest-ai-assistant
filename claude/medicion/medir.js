// Uso, con la app abierta y TEMPEST_USER / TEMPEST_PASS definidos: node medir.js <etiqueta> [--con a,b] m1 m2 ...
// Pregunta en la app y reconstruye qué llegó al modelo para clasificar cada fallo.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const BACKEND = path.join(__dirname, '../../backend');
const R = (p) => require(path.join(BACKEND, p));
const BASE = `http://localhost:${process.env.TEMPEST_PORT || 3005}`;
const MODELOS = process.env.TEMPEST_MODELOS || 'E:/Proyectos/IA/modelos';
const PERFIL = process.env.TEMPEST_PERFIL || 'auto-breeze';
const argumentos = process.argv.slice(2);
const posCon = argumentos.indexOf('--con');
const con = posCon >= 0 ? (argumentos.splice(posCon, 2)[1] || '').split(',').filter(Boolean) : [];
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
    llama: async () => (llama ||= await nlc.getLlama({ gpu: false, logLevel: 'error' })),
    modelPath: () => `${MODELOS}/bge-m3-Q8_0.gguf`,
    residency: { runEmbedTask: async (task) => ({ ran: true, result: await task() }) },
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
  const projectId = `eval-medicion-${id}-${Date.now()}`;
  const filas = [];
  await call('POST', '/project/create', { projectId });
  try {
    await call('POST', `/project/${projectId}/context/linked-folder/refresh`, { path: path.join(__dirname, id, 'docs') });
    for (let i = 0; i < 300; i++) {
      await dormir(2000);
      const { indexing } = JSON.parse(await call('GET', `/project/${projectId}/context/linked-folder/progress`));
      if (indexing?.state !== 'running') break;
    }
    const { items } = contextService.loadIndex(projectId, userId);
    const projectDataPath = contextService.getProjectDataPath(projectId, userId);
    const bloques = (await linked.provide({ items, projectDataPath })).map((b) => b.content).join('\n');
    for (const [i, original] of clave.datos.entries()) {
      const d = clave_corregida(id, original);
      const pregunta = preguntas.get(d.id);
      const { cruda, texto, segundos } = await preguntar(projectId, `c${i}`, pregunta);
      const meta = {};
      await contextService.getProjectContext({ projectId, userMessage: pregunta, question: pregunta, userId, dynamicMaxChars: 18000, meta });
      filas.push({ id: d.id, clase: d.clase, pregunta, respuesta: texto, cruda, segundos, contexto: meta.contextText || '', reporte: meta.contextFiles, ...juzgar(d, texto, bloques, meta.contextText || '') });
    }
  } finally {
    await call('POST', '/project/delete', { projectId }).catch((e) => process.stderr.write(`${e.message}\n`));
  }
  return filas;
}

async function principal() {
  const { TEMPEST_USER: username, TEMPEST_PASS: password } = process.env;
  if (!etiqueta || ids.length === 0 || !username || !password) throw new Error('Falta etiqueta, carpetas, TEMPEST_USER o TEMPEST_PASS.');
  const interruptores = process.env.TEMPEST_EXPERIMENTS;
  if (con.length > 0 && !interruptores) throw new Error('--con necesita TEMPEST_EXPERIMENTS, la misma ruta con la que se abrió la app.');
  const sesion = JSON.parse(await call('POST', '/auth/login', { username, password }));
  headers.Authorization = `Bearer ${sesion.token}`;
  const userId = JSON.parse(Buffer.from(sesion.token.split('.')[1], 'base64url')).id;
  const anterior = JSON.parse(await call('GET', '/model-profiles')).activeProfileId;
  const registrar = console.log;
  console.log = () => {};
  await prepararReconstruccion();
  const salida = path.join(__dirname, 'resultados', etiqueta);
  fs.mkdirSync(salida, { recursive: true });
  const previos = interruptores && fs.existsSync(interruptores) ? fs.readFileSync(interruptores, 'utf8') : null;
  try {
    if (interruptores) fs.writeFileSync(interruptores, JSON.stringify(Object.fromEntries(['pdfColumns', 'excelRows', 'rowCheck', 'typeCheck', 'quietVerbs', 'sources', 'quoteTopic', 'orderNotice', 'orderFence', 'orderLinks', 'orderMark'].map((n) => [n, con.includes(n)]))));
    await call('POST', `/model-profiles/${PERFIL}/activate`);
    await dormir(20000);
    for (const id of ids) {
      const filas = await medirCarpeta(id, userId);
      fs.writeFileSync(path.join(salida, `${id}.json`), JSON.stringify(filas, null, 1));
      const cuenta = {};
      for (const f of filas) cuenta[f.resultado] = (cuenta[f.resultado] || 0) + 1;
      registrar(id, JSON.stringify(cuenta), `avisos ${filas.filter((f) => f.aviso).length}`);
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
