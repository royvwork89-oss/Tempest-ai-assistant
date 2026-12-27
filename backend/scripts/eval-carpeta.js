'use strict';

// Uso: node scripts/eval-carpeta.js <bge-m3.gguf> [chat.gguf] [tamaños: 100,300,500]
// EVAL_CHUNK=400 cambia el tamaño de fragmento (en caracteres).
// Mide cuánto cuesta indexar por significado una carpeta inventada y cuánto acierta.

const { execFileSync } = require('child_process');
const retriever = require('../services/chatdocs/chat-docs.retriever');

// [dato, lo que lo identifica, pregunta literal, pregunta con otras palabras]
const FACTS = [
  ['Tras el primer año de servicio corresponden 12 días de vacaciones pagadas.', '12 días', '¿Cuántos días de vacaciones corresponden tras el primer año?', '¿Cuánto descanso con sueldo me toca al cumplir un año aquí?'],
  ['La jornada ordinaria comienza a las 8:30 de la mañana.', '8:30', '¿A qué hora comienza la jornada ordinaria?', '¿Desde qué momento debo estar en mi puesto?'],
  ['Tres retardos en un mes equivalen a una falta.', 'Tres retardos', '¿Cuántos retardos equivalen a una falta?', 'Si llego tarde seguido, ¿cuándo cuenta como no haber ido?'],
  ['El personal puede trabajar desde casa hasta dos días por semana.', 'desde casa', '¿Cuántos días se puede trabajar desde casa?', '¿Con qué frecuencia puedo no venir a la oficina?'],
  ['En viajes nacionales se cubren hasta 850 pesos diarios de alimentación.', '850 pesos', '¿Cuánto se cubre de alimentación en viajes nacionales?', 'Si me mandan a otra ciudad, ¿cuánto me reembolsan para comer?'],
  ['La computadora asignada se renueva cada cuatro años.', 'cada cuatro años', '¿Cada cuánto se renueva la computadora asignada?', '¿Cuándo me cambian la laptop?'],
  ['Las contraseñas deben tener al menos 14 caracteres.', '14 caracteres', '¿Cuántos caracteres deben tener las contraseñas?', '¿Qué tan larga debe ser mi clave de acceso?'],
  ['El justificante médico se entrega dentro de las 48 horas siguientes a la ausencia.', '48 horas', '¿En cuánto tiempo se entrega el justificante médico?', 'Falté por enfermedad, ¿qué plazo tengo para el comprobante del doctor?'],
  ['La empresa paga cursos por hasta 6000 pesos al año.', '6000 pesos', '¿Cuánto paga la empresa por cursos al año?', '¿Me apoyan si quiero estudiar algo para mejorar en mi trabajo?'],
  ['El aguinaldo equivale a 20 días de salario.', '20 días de salario', '¿A cuántos días equivale el aguinaldo?', '¿Cuánto es el pago extra de fin de año?'],
  ['Los viernes se permite ropa casual.', 'ropa casual', '¿Qué día se permite ropa casual?', '¿Cuándo puedo venir en mezclilla?'],
  ['El estacionamiento tiene 40 lugares asignados por antigüedad.', '40 lugares', '¿Cuántos lugares tiene el estacionamiento?', '¿Quién tiene preferencia para dejar su coche?'],
  ['El permiso de paternidad es de diez días naturales.', 'paternidad', '¿De cuántos días es el permiso de paternidad?', 'Voy a tener un hijo, ¿cuánto puedo ausentarme como papá?'],
  ['Un adelanto de sueldo se descuenta en seis quincenas.', 'seis quincenas', '¿En cuántas quincenas se descuenta un adelanto?', 'Si la empresa me presta dinero, ¿en cuánto tiempo lo pago?'],
  ['La evaluación de desempeño se realiza en marzo y en septiembre.', 'marzo y en septiembre', '¿En qué meses es la evaluación de desempeño?', '¿Cuándo califican mi trabajo?'],
  ['Las visitas deben portar gafete naranja.', 'gafete naranja', '¿De qué color es el gafete de las visitas?', 'Un proveedor viene a verme, ¿qué distintivo lleva?'],
  ['Ante un incendio el punto de reunión es la explanada norte.', 'explanada norte', '¿Cuál es el punto de reunión ante un incendio?', 'Si hay fuego, ¿hacia dónde camino?'],
  ['El seguro médico tiene un deducible de 3500 pesos.', '3500 pesos', '¿Cuál es el deducible del seguro médico?', '¿Cuánto pongo yo antes de que la aseguradora pague?'],
  ['La renuncia se avisa con quince días de anticipación.', 'quince días', '¿Con cuánta anticipación se avisa la renuncia?', 'Quiero irme a otro empleo, ¿cuánto antes lo digo?'],
  ['El comedor ofrece menú a 35 pesos.', '35 pesos', '¿Cuánto cuesta el menú del comedor?', '¿Sale barato almorzar en el edificio?'],
];

const SUBJECTS = ['El área de almacén', 'La coordinación de compras', 'El equipo de soporte', 'La mesa de control', 'El departamento legal', 'La oficina de calidad', 'El turno nocturno', 'La sucursal del centro', 'El comité de obras', 'La gerencia regional'];
const VERBS = ['revisa', 'archiva', 'entrega', 'actualiza', 'autoriza', 'registra', 'compara', 'resguarda', 'solicita', 'publica'];
const OBJECTS = ['las bitácoras de entrada', 'los pedidos pendientes', 'las facturas del trimestre', 'los planos vigentes', 'el inventario de refacciones', 'las minutas de reunión', 'los contratos de arrendamiento', 'las órdenes de mantenimiento', 'los reportes de incidencias', 'el padrón de proveedores'];
const ENDINGS = ['cada lunes antes del mediodía.', 'cuando cambia el responsable.', 'al cierre de mes con dos firmas.', 'en el sistema compartido.', 'según el calendario aprobado.', 'sin excepción durante la auditoría.', 'con copia a la dirección.', 'antes de liberar el presupuesto.'];

let seed = 7;
const pick = (list) => { seed = (seed * 48271) % 2147483647; return list[seed % list.length]; };
const sentence = () => `${pick(SUBJECTS)} ${pick(VERBS)} ${pick(OBJECTS)} ${pick(ENDINGS)}`;

function buildFragments(files) {
  seed = 7;
  const fragments = [];
  for (let f = 0; f < files; f++) {
    const sentences = [];
    let length = 0;
    while (length < 7000) { const s = sentence(); sentences.push(s); length += s.length + 1; }
    if (f % 5 === 2 && f / 5 < FACTS.length) sentences.splice(Math.floor(sentences.length * 0.7), 0, FACTS[Math.floor(f / 5)][0]);
    const size = Number(process.env.EVAL_CHUNK) || 0;
    const pieces = [];
    if (size) {
      for (const s of sentences) {
        if (!pieces.length || pieces.at(-1).length + s.length > size) pieces.push(s);
        else pieces[pieces.length - 1] += ` ${s}`;
      }
    } else pieces.push(...retriever.splitIntoChunks(sentences.join(' ')).map((c) => c.text));
    for (const text of pieces) fragments.push({ file: f, text });
  }
  return fragments;
}

const cosine = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += a[i] * b[i]; return d; };
const unit = (v) => { const n = Math.hypot(...v) || 1; return Float32Array.from(v, (x) => x / n); };
const vram = () => Number(execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits']).toString().split('\n')[0]);
const seconds = (since) => +((Date.now() - since) / 1000).toFixed(1);

async function main() {
  const [modelPath, chatPath, sizeList = '100,300,500'] = process.argv.slice(2);
  if (!modelPath) throw new Error('Falta la ruta del modelo de embeddings (.gguf)');
  const sizes = sizeList.split(',').map(Number).sort((a, b) => a - b);
  if (sizes[0] < 100) console.log('Aviso: con menos de 100 archivos no caben los 20 datos; el acierto no vale.');
  const fragments = buildFragments(sizes.at(-1));
  const { getLlama, LlamaLogLevel } = await import('node-llama-cpp');
  const llama = await getLlama({ gpu: 'auto', logLevel: LlamaLogLevel.error });

  const open = async (options) => {
    const model = await llama.loadModel({ modelPath, ...options });
    const context = await model.createEmbeddingContext();
    return {
      embed: async (text) => unit((await context.getEmbeddingFor(text)).vector),
      close: async () => { await context.dispose(); await model.dispose(); },
    };
  };

  const before = vram();
  let started = Date.now();
  const indexer = await open({});
  const report = { gpu: llama.gpu, vramInicialMiB: before, cargaEmbeddingsSeg: seconds(started), marcas: [] };

  const vectors = [];
  let peak = vram();
  started = Date.now();
  for (const size of sizes) {
    const upTo = fragments.filter((f) => f.file < size).length;
    while (vectors.length < upTo) {
      vectors.push(await indexer.embed(fragments[vectors.length].text));
      if (vectors.length % 100 === 0) { peak = Math.max(peak, vram()); process.stdout.write(`\r${vectors.length}/${fragments.length} fragmentos, ${seconds(started)} s   `); }
    }
    report.marcas.push({ archivos: size, fragmentos: upTo, indexadoSeg: seconds(started), msPorFragmento: Math.round((Date.now() - started) / upTo), discoBinarioMB: +(upTo * vectors[0].length * 4 / 1e6).toFixed(1) });
  }
  peak = Math.max(peak, vram());
  await indexer.close();
  process.stdout.write('\n');

  started = Date.now();
  const asker = await open({ gpuLayers: 0 });
  report.cargaConsultaCpuSeg = seconds(started);

  for (const mark of report.marcas) {
    const pool = fragments.slice(0, mark.fragmentos);
    const times = [];
    for (const [column, label] of [[2, 'literal'], [3, 'otrasPalabras']]) {
      let hits = 0;
      for (const fact of FACTS) {
        const at = Date.now();
        const wanted = await asker.embed(fact[column]);
        const top = pool.map((f, i) => ({ f, score: cosine(wanted, vectors[i]) })).sort((a, b) => b.score - a.score).slice(0, 3);
        times.push(Date.now() - at);
        if (top.some((t) => t.f.text.includes(fact[1]))) hits++;
      }
      mark[label] = `${hits}/${FACTS.length}`;
      mark[`${label}Palabras`] = `${FACTS.filter((fact) => retriever.rankChunks(pool, fact[column]).ranked.slice(0, 3).some((r) => pool[r.index].text.includes(fact[1]))).length}/${FACTS.length}`;
    }
    mark.consultaMedianaMs = times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
  }
  await asker.close();

  if (chatPath) {
    started = Date.now();
    const chat = await llama.loadModel({ modelPath: chatPath });
    report.recargaChatSeg = seconds(started);
    await chat.dispose();
  }
  report.vramPicoMiB = peak;
  report.ramMB = Math.round(process.memoryUsage().rss / 1e6);
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => { console.error(err.message); process.exit(1); });
