// Juez fuera de la app: node juez.js <etiqueta> [--gpu]  (con --gpu, solo con Tempest cerrado)
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { juzgar, clave_corregida, contiene } = require('./medir');

const BACKEND = path.join(__dirname, '../../backend');
const MODELOS = process.env.TEMPEST_MODELOS || 'E:/Proyectos/IA/modelos';
const MODELO = process.env.TEMPEST_JUEZ || 'qwen2.5-3b-instruct-q5_k_m.gguf';
const etiqueta = process.argv[2] || 'hoy';
const gpu = process.argv.includes('--gpu') ? 'auto' : false;
const CHUNK = 600;
const SISTEMA = 'Revisas si una frase sirve de apoyo a una respuesta. Mira solo tres cosas: que hable del mismo sujeto, del mismo periodo y de la misma condición que la pregunta. Contesta «si», «dudoso» o «no».';

const words = (t) => new Set(String(t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);

function apoyo(respuesta, pregunta, contexto) {
  const cita = (respuesta.match(/Cita\s*:\s*["«]?([^\n]+?)["»]?\s*(?:\n|$)/i) || [])[1];
  const lineas = String(contexto).split(/\r?\n/).filter((l) => l.trim());
  if (cita && contiene(contexto, cita)) {
    const frase = lineas.find((l) => contiene(l, cita)) || cita;
    return { frase, desde: contexto.indexOf(frase) };
  }
  const dicho = words(respuesta.split(/Cita\s*:/i)[0]);
  const pedido = words(pregunta);
  const frases = lineas.flatMap((l) => l.split(/(?<=[.!?])\s+/));
  const puntos = (f) => [...words(f)].reduce((n, w) => n + (dicho.has(w) ? (/\d/.test(w) ? 3 : 1) : 0) + (pedido.has(w) ? 1 : 0), 0);
  const frase = frases.reduce((mejor, f) => (puntos(f) > puntos(mejor) ? f : mejor), frases[0] || '');
  return { frase, desde: contexto.indexOf(frase) };
}

(async () => {
  const nlc = await import(pathToFileURL(path.join(BACKEND, 'node_modules/node-llama-cpp/dist/index.js')).href);
  const llama = await nlc.getLlama({ gpu, logLevel: 'error' });
  const model = await llama.loadModel({ modelPath: path.join(MODELOS, MODELO) });
  const context = await model.createContext({ contextSize: 2048, threads: 8 });
  const session = new nlc.LlamaChatSession({ contextSequence: context.getSequence(), systemPrompt: SISTEMA });
  const grammar = await llama.createGrammar({ grammar: 'root ::= "si" | "dudoso" | "no"' });
  const inicial = session.getChatHistory();
  const total = {};
  const sumar = (k) => { total[k] = (total[k] || 0) + 1; };
  const filas = [];
  const desde = Date.now();
  const manual = JSON.parse(fs.readFileSync(path.join(__dirname, 'revision.json'), 'utf8'))[etiqueta] || {};
  for (const id of ['m1', 'm2', 'm3', 'm4']) {
    const { datos } = JSON.parse(fs.readFileSync(path.join(__dirname, id, 'clave.json'), 'utf8'));
    for (const f of JSON.parse(fs.readFileSync(path.join(__dirname, 'resultados', etiqueta, `${id}.json`), 'utf8'))) {
      const clave = `${id}.${f.id}`;
      const d = clave_corregida(id, datos.find((x) => x.id === f.id));
      if (d.discutible) continue;
      const j = juzgar(d, f.respuesta, d.evidencia, f.contexto);
      if (j.resultado === 'abstencion' || j.resultado === 'se_rinde') continue;
      const bien = manual[clave] === 'acierto' || j.resultado === 'acierto';
      const { frase, desde: en } = apoyo(f.respuesta.split(/\n\nAviso: /)[0], f.pregunta, f.contexto);
      const trozo = f.contexto.slice(Math.max(0, en - CHUNK), en + frase.length + CHUNK / 2);
      session.setChatHistory(inicial);
      const dicho = f.respuesta.split(/Cita\s*:|\n\nAviso: /i)[0].trim();
      const voto = await session.prompt(`Pregunta: ${f.pregunta}\nRespuesta: ${dicho}\n\nTrozo del archivo:\n${trozo}\n\nFrase de apoyo: ${frase}\n\n¿La frase habla del mismo sujeto, periodo y condición que la pregunta?`, { grammar, temperature: 0, maxTokens: 4 });
      filas.push({ clave, bien, aviso: !!f.aviso, voto: voto.trim() });
      process.stderr.write(`${clave} ${voto.trim()}\n`);
      const tipo = bien ? 'acierto' : 'error';
      sumar(`${tipo}_total`);
      sumar(`${tipo}_${voto.trim()}`);
      if (!bien && !f.aviso) { sumar('error_sin_aviso_total'); sumar(`error_sin_aviso_${voto.trim()}`); }
    }
  }
  fs.writeFileSync(path.join(__dirname, 'resultados', etiqueta, 'juez.txt'), filas.map((x) => `${x.clave} ${x.bien ? 'bien' : 'mal'} ${x.aviso ? 'con_aviso' : 'sin_aviso'} ${x.voto}`).join('\n') + '\n');
  console.log(etiqueta, MODELO, gpu ? 'GPU' : 'CPU', `${Math.round((Date.now() - desde) / 1000)} s`, Object.fromEntries(Object.entries(total).sort()));
  process.exit(0);
})().catch((e) => {
  process.stderr.write(`No se pudo juzgar: ${e.message}\n`);
  process.exit(1);
});
