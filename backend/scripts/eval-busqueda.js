'use strict';

// Uso: node scripts/eval-busqueda.js <embeddings.gguf> [cpu|mixto] [chat.gguf]
// mixto: indexa en GPU y consulta en CPU. Con chat.gguf, ese modelo queda cargado en GPU mientras se consulta.
// Compara BM25, embeddings y sus combinaciones sobre un documento inventado.

const retriever = require('../services/chatdocs/chat-docs.retriever');

// [título, hechos, dato que identifica el fragmento, pregunta literal, pregunta con otras palabras]
const SECTIONS = [
  ['Vacaciones', 'Tras el primer año de servicio corresponden 12 días de vacaciones pagadas; a partir del segundo año son 14 días.', '14 días', '¿Cuántos días de vacaciones corresponden a partir del segundo año?', '¿Cuánto descanso con goce de sueldo me toca cuando ya llevo dos años aquí?'],
  ['Horario', 'La jornada ordinaria comienza a las 8:30 y termina a las 17:30, con una pausa de una hora para comer.', '8:30', '¿A qué hora comienza la jornada ordinaria?', '¿Desde qué momento de la mañana debo estar en mi puesto?'],
  ['Retardos', 'Se tolera una demora de hasta 10 minutos en la entrada; tres retardos en un mes equivalen a una falta.', 'tres retardos', '¿Cuántos retardos en un mes equivalen a una falta?', 'Si llego tarde seguido, ¿cuándo se me cuenta como si no hubiera ido?'],
  ['Teletrabajo', 'El personal puede trabajar desde casa hasta dos días por semana, previa autorización de su jefatura.', 'dos días por semana', '¿Cuántos días por semana se puede trabajar desde casa?', '¿Con qué frecuencia me permiten no venir a la oficina?'],
  ['Viáticos', 'En viajes nacionales se cubren hasta 850 pesos diarios de alimentación con comprobante fiscal.', '850 pesos', '¿Cuánto se cubre de alimentación en viajes nacionales?', 'Cuando me mandan a otra ciudad, ¿qué monto me reembolsan para comer?'],
  ['Equipo de cómputo', 'La computadora asignada se renueva cada cuatro años y no puede llevarse fuera del país sin permiso escrito.', 'cada cuatro años', '¿Cada cuánto se renueva la computadora asignada?', '¿Cuándo me cambian la laptop por una nueva?'],
  ['Contraseñas', 'Las contraseñas deben tener al menos 14 caracteres y se cambian únicamente cuando hay sospecha de filtración.', '14 caracteres', '¿Cuántos caracteres deben tener las contraseñas?', '¿Qué tan larga tiene que ser mi clave de acceso?'],
  ['Incapacidad', 'El justificante médico se entrega a Recursos Humanos dentro de las 48 horas siguientes a la ausencia.', '48 horas', '¿En cuánto tiempo se entrega el justificante médico?', 'Me enfermé y falté, ¿qué plazo tengo para presentar el comprobante del doctor?'],
  ['Capacitación', 'La empresa paga cursos por hasta 6000 pesos al año si se relacionan con el puesto.', '6000 pesos', '¿Cuánto paga la empresa por cursos al año?', '¿Me apoyan económicamente si quiero estudiar algo para mejorar en lo que hago?'],
  ['Aguinaldo', 'El aguinaldo equivale a 20 días de salario y se deposita antes del 15 de diciembre.', '20 días de salario', '¿A cuántos días de salario equivale el aguinaldo?', '¿Cuánto es el pago extra de fin de año?'],
  ['Vestimenta', 'De lunes a jueves se pide ropa formal de oficina; los viernes se permite ropa casual.', 'ropa casual', '¿Qué día se permite ropa casual?', '¿Cuándo puedo venir en mezclilla y tenis?'],
  ['Estacionamiento', 'El estacionamiento tiene 40 lugares que se asignan por antigüedad; las visitas usan la calle lateral.', '40 lugares', '¿Cuántos lugares tiene el estacionamiento?', '¿Hay dónde dejar mi coche y quién tiene preferencia?'],
  ['Paternidad', 'El permiso de paternidad es de diez días naturales contados desde el nacimiento.', 'diez días naturales', '¿De cuántos días es el permiso de paternidad?', 'Voy a tener un hijo, ¿cuánto tiempo puedo ausentarme como papá?'],
  ['Préstamos', 'Se puede solicitar un adelanto de hasta un mes de sueldo, que se descuenta en seis quincenas.', 'seis quincenas', '¿En cuántas quincenas se descuenta un adelanto de sueldo?', 'Si la empresa me presta dinero, ¿en cuánto tiempo lo pago?'],
  ['Desempeño', 'La evaluación de desempeño se realiza en marzo y en septiembre con la jefatura directa.', 'marzo y en septiembre', '¿En qué meses se realiza la evaluación de desempeño?', '¿Cuándo califican mi trabajo?'],
  ['Visitantes', 'Toda visita debe registrarse en recepción, portar gafete naranja y estar acompañada por un anfitrión.', 'gafete naranja', '¿De qué color es el gafete de las visitas?', 'Un proveedor viene a verme, ¿qué distintivo debe llevar puesto?'],
  ['Incendios', 'Ante una alarma de incendio el punto de reunión es la explanada norte, junto al asta bandera.', 'explanada norte', '¿Cuál es el punto de reunión ante una alarma de incendio?', 'Si hay fuego, ¿hacia dónde debo caminar?'],
  ['Confidencialidad', 'La obligación de guardar secreto sobre la información de clientes dura cinco años después de dejar la empresa.', 'cinco años después', '¿Cuánto dura la obligación de guardar secreto sobre clientes?', 'Si renuncio, ¿hasta cuándo no puedo contar lo que sé de quienes nos compran?'],
  ['Bono de puntualidad', 'Quien no registre retardos en el trimestre recibe un bono equivalente a tres días de sueldo.', 'tres días de sueldo', '¿De cuánto es el bono por no registrar retardos en el trimestre?', '¿Hay algún premio por llegar siempre a tiempo?'],
  ['Uso de internet', 'Está prohibido instalar programas sin licencia; la mesa de ayuda autoriza cualquier instalación.', 'mesa de ayuda', '¿Quién autoriza la instalación de programas?', '¿A quién le pido permiso para poner una aplicación en mi máquina?'],
  ['Gastos médicos', 'El seguro de gastos médicos cubre a cónyuge e hijos con un deducible de 3500 pesos.', '3500 pesos', '¿Cuál es el deducible del seguro de gastos médicos?', '¿Cuánto pongo de mi bolsa antes de que la aseguradora pague?'],
  ['Renuncia', 'Se solicita avisar la renuncia con quince días de anticipación y entregar un informe de pendientes.', 'quince días de anticipación', '¿Con cuánta anticipación se avisa la renuncia?', 'Quiero irme a otro empleo, ¿cuánto antes debo decirlo?'],
  ['Comedor', 'El comedor ofrece menú subsidiado a 35 pesos de 13:00 a 15:00 horas.', '35 pesos', '¿Cuánto cuesta el menú del comedor?', '¿Sale barato almorzar dentro del edificio?'],
  ['Quejas', 'Las denuncias de acoso se envían al comité de ética, que responde en un máximo de cinco días hábiles.', 'comité de ética', '¿A quién se envían las denuncias de acoso?', 'Un compañero me está molestando, ¿con quién lo reporto?'],
];

const UNANSWERABLE = [
  '¿Cuántas acciones de la empresa recibe cada empleado?',
  '¿Qué pasa si quiero traer a mi mascota a la oficina?',
  '¿Cuál es el sueldo del director general?',
  '¿La empresa paga el gimnasio?',
  '¿Cuántos días duran las vacaciones de los clientes?',
  '¿Qué marca son las impresoras?',
  '¿Se otorgan vales de gasolina?',
  '¿En qué año se fundó la compañía?',
];

const FILLER = [
  'Las áreas responsables revisan periódicamente la aplicación de este apartado y documentan las excepciones que se presenten.',
  'Cualquier duda sobre su interpretación se atiende por escrito para que quede constancia del criterio utilizado.',
  'El incumplimiento reiterado se analiza caso por caso, escuchando primero a la persona involucrada.',
  'Las jefaturas deben comunicar estas disposiciones al personal de nuevo ingreso durante su primera semana.',
  'Las modificaciones a este texto se publican en el tablero interno con la debida anticipación.',
  'Se procura que la aplicación sea pareja entre todas las áreas, sin preferencias ni tratos especiales.',
  'Los formatos relacionados se encuentran disponibles en la carpeta compartida de la organización.',
];

function buildDocument() {
  return SECTIONS.map(([title, fact], i) => {
    const parts = [`Capítulo ${i + 1}. ${title}.`];
    for (let k = 0; parts.join(' ').length < 1150; k++) {
      if (k === 3) parts.push(fact);
      parts.push(FILLER[(i + k) % FILLER.length]);
    }
    return parts.join(' ');
  }).join('\n\n');
}

const cosine = (a, b) => {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / Math.sqrt(na * nb);
};

const rrf = (lists, weights) => {
  const score = new Map();
  lists.forEach((list, l) => list.forEach((index, pos) => {
    score.set(index, (score.get(index) || 0) + weights[l] / (60 + pos + 1));
  }));
  return [...score].sort((a, b) => b[1] - a[1]).map(([index]) => index);
};

const interleave = (a, b) => [...new Set(Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]]).flat().filter((x) => x !== undefined))];

async function main() {
  const [modelPath, mode, chatPath] = process.argv.slice(2);
  if (!modelPath) throw new Error('Falta la ruta del modelo de embeddings');

  const chunks = retriever.splitIntoChunks(buildDocument());
  const gold = SECTIONS.map(([, , key]) => chunks.findIndex((c) => c.text.includes(key)));
  if (gold.some((g) => g < 0)) throw new Error('Un dato no quedó entero en ningún fragmento');

  const { getLlama } = await import('node-llama-cpp');
  const llama = await getLlama(mode === 'cpu' ? { gpu: false } : {});
  const model = await llama.loadModel({ modelPath });
  const context = await model.createEmbeddingContext();
  const embed = async (text) => (await context.getEmbeddingFor(text)).vector;

  let t = Date.now();
  const vectors = [];
  for (const chunk of chunks) vectors.push(await embed(chunk.text));
  const indexMs = Date.now() - t;

  let queryEmbed = embed;
  let queryContext = null;
  let queryModel = null;
  if (mode === 'mixto') {
    if (chatPath) await (await llama.loadModel({ modelPath: chatPath })).createContext({ contextSize: 4096 });
    queryModel = await llama.loadModel({ modelPath, gpuLayers: 0 });
    queryContext = await queryModel.createEmbeddingContext();
    queryEmbed = async (text) => (await queryContext.getEmbeddingFor(text)).vector;
    const same = [];
    for (const i of [0, 7, 15]) same.push(cosine(vectors[i], await queryEmbed(chunks[i].text)).toFixed(5));
    console.log(`mismo fragmento en GPU y CPU, parecido: ${same.join(', ')}`);
  }

  const similarity = async (query) => {
    const q = await queryEmbed(query);
    return vectors.map((v, index) => ({ index, score: cosine(q, v) })).sort((a, b) => b.score - a.score);
  };

  console.log(`fragmentos ${chunks.length} | indexar ${indexMs} ms | ${llama.gpu || 'cpu'}`);

  const results = {};
  const add = (group, method, order, sent, target) => {
    const row = (results[`${group} | ${method}`] ||= { n: 0, mrr: 0, top1: 0, sent: 0 });
    const pos = order.indexOf(target);
    row.n += 1;
    row.mrr += pos < 0 ? 0 : 1 / (pos + 1);
    row.top1 += pos === 0 ? 1 : 0;
    row.sent += sent.includes(target) ? 1 : 0;
  };

  const best = { literal: [], otras: [], sinRespuesta: [] };
  let queryMs = 0;
  let queries = 0;

  for (let s = 0; s < SECTIONS.length; s++) {
    for (const [group, column] of [['literal', 3], ['otras', 4]]) {
      const query = SECTIONS[s][column];
      const bm25 = retriever.rankChunks(chunks, query).ranked.map((r) => r.index);
      t = Date.now();
      const scored = await similarity(query);
      queryMs += Date.now() - t;
      queries += 1;
      const semantic = scored.map((r) => r.index);
      best[group].push(scored[0].score);

      const methods = {
        'BM25 (hoy)': null,
        'embeddings': semantic,
        'fusión igual': rrf([bm25, semantic], [1, 1]),
        'fusión 1:3': rrf([bm25, semantic], [1, 3]),
        'intercalada': interleave(semantic, bm25),
      };
      for (const [name, order] of Object.entries(methods)) {
        const sent = retriever.pickFragments(chunks, query, { budgetChars: 8000, externalOrder: order || [] }).indexes;
        add(group, name, order || bm25, sent, gold[s]);
      }
    }
  }
  const gate = { respondidas: [], sinRespuesta: [] };
  for (const query of UNANSWERABLE) {
    const top = (await similarity(query))[0].score;
    best.sinRespuesta.push(top);
    gate.sinRespuesta.push({ words: retriever.rankChunks(chunks, query).ranked.length > 0, top });
  }
  SECTIONS.forEach((section, s) => {
    for (const [group, column] of [['literal', 3], ['otras', 4]]) {
      gate.respondidas.push({ words: retriever.rankChunks(chunks, section[column]).ranked.length > 0, top: best[group][s] });
    }
  });

  console.log(`consulta ${Math.round(queryMs / queries)} ms de media`);
  for (const [name, r] of Object.entries(results)) {
    console.log(`${name.padEnd(24)} MRR ${(r.mrr / r.n).toFixed(3)} | primero ${r.top1}/${r.n} | enviado al modelo ${r.sent}/${r.n}`);
  }

  console.log('parecido del mejor fragmento (mínimo / mediana / máximo)');
  for (const [name, values] of Object.entries(best)) {
    const v = [...values].sort((a, b) => a - b);
    console.log(`  ${name.padEnd(13)} ${v[0].toFixed(3)} / ${v[Math.floor(v.length / 2)].toFixed(3)} / ${v[v.length - 1].toFixed(3)}`);
  }
  for (const threshold of [0.45, 0.5, 0.55, 0.6]) {
    const lost = [...best.literal, ...best.otras].filter((x) => x < threshold).length;
    const blocked = best.sinRespuesta.filter((x) => x < threshold).length;
    console.log(`  umbral ${threshold}: rechaza ${blocked}/${best.sinRespuesta.length} sin respuesta y pierde ${lost}/${best.literal.length + best.otras.length} con respuesta`);
  }

  console.log('compuerta doble (sin palabras encontradas Y parecido bajo el umbral)');
  for (const threshold of [0, 0.45, 0.5, 1]) {
    const cut = (list) => list.filter((q) => !q.words && q.top < threshold).length;
    const label = threshold === 0 ? 'nunca corta' : threshold === 1 ? 'solo palabras (hoy)' : `umbral ${threshold}`;
    console.log(`  ${label.padEnd(20)} rechaza ${cut(gate.sinRespuesta)}/${gate.sinRespuesta.length} sin respuesta y pierde ${cut(gate.respondidas)}/${gate.respondidas.length} con respuesta`);
  }

  if (queryContext) await queryContext.dispose();
  if (queryModel) await queryModel.dispose();
  await context.dispose();
  await model.dispose();
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
