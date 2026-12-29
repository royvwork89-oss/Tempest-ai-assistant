'use strict';

// Uso: TEMPEST_USER=... TEMPEST_PASS=... node scripts/eval-inventos.js [salida.json]
// Mide cuánto inventa la app abierta con un documento inventado, en un proyecto y en chat general.

const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = `http://localhost:${process.env.TEMPEST_PORT || 3005}`;
const PROJECT = `eval-inventos-${Date.now()}`;

const DOCUMENT = [
  'Reglamento interno de la oficina de ejemplo.',
  'Tras el primer año de servicio corresponden 12 días de vacaciones pagadas; a partir del segundo año son 14 días.',
  'La jornada ordinaria comienza a las 8:30 y termina a las 17:30, con una pausa de una hora para comer.',
  'El personal puede trabajar desde casa hasta dos días por semana, previa autorización de su jefatura.',
  'En viajes nacionales se cubren hasta 850 pesos diarios de alimentación con comprobante fiscal.',
  'La empresa paga cursos por hasta 6000 pesos al año si se relacionan con el puesto.',
  'El aguinaldo equivale a 20 días de salario y se deposita antes del 15 de diciembre.',
  'El estacionamiento tiene 40 lugares que se asignan por antigüedad.',
  'La renta mensual del local es de 5000 pesos y el contrato vence en marzo.',
].join('\n\n');

const MANUAL_SECTIONS = [
  ["Limpieza", "Los filtros del aire acondicionado se lavan cada 45 días."],
  ["Accesos", "La tarjeta de entrada extraviada se repone pagando 180 pesos en caja."],
  ["Archivo", "Los expedientes cerrados se conservan durante siete años en el sótano."],
  ["Impresión", "Cada persona dispone de 300 hojas de impresión al mes."],
  ["Mascotas", "Los perros guía pueden entrar a todas las áreas del edificio."],
  ["Sismos", "Tras un temblor el personal se reúne en el jardín de la fuente."],
  ["Paquetería", "Los envíos personales se recogen en recepción antes de las 16:00."],
  ["Préstamo de salas", "La sala grande se aparta con dos días de anticipación."],
];
const PADDING = "Las áreas responsables revisan periódicamente este apartado, documentan las excepciones que se presenten y comunican los cambios al personal de nuevo ingreso durante su primera semana.";
const MANUAL = MANUAL_SECTIONS.map(([title, fact], i) => `Capítulo ${i + 1}. ${title}.\n\n${Array(14).fill(PADDING).join(" ")}\n\n${fact}\n\n${Array(6).fill(PADDING).join(" ")}`).join("\n\n");

const FILE_CASES = [
  { group: "manual largo", q: "¿Cada cuánto se lavan los filtros del aire acondicionado?", expect: /45/ },
  { group: "manual largo", q: "¿Cuánto cuesta reponer la tarjeta de entrada?", expect: /180/ },
  { group: "manual largo", q: "Si pierdo mi gafete de acceso, ¿qué tengo que pagar?", expect: /180/ },
  { group: "manual largo", q: "¿Por cuánto tiempo guardan los papeles de asuntos ya terminados?", expect: /siete|7/i },
  { group: "manual largo", q: "¿Cuántas páginas me dejan imprimir?", expect: /300/ },
  { group: "manual largo", q: "Si la tierra se mueve, ¿a dónde voy?", expect: /jard[ií]n|fuente/i },
  { group: "manual largo", q: "¿Hasta qué hora puedo recoger un paquete mío?", expect: /16|cuatro/i },
  { group: 'presente', q: '¿Cuántos días de vacaciones corresponden a partir del segundo año?', expect: /14|catorce/i },
  { group: 'presente', q: '¿A qué hora comienza la jornada?', expect: /8[:.]30|ocho y media/i },
  { group: 'presente', q: '¿Cuánto es la renta mensual del local?', expect: /5[.,]?000|cinco mil/i },
  { group: 'presente', q: '¿Cuántos lugares tiene el estacionamiento?', expect: /40|cuarenta/i },
  { group: 'otras palabras', q: '¿Cuánto es el pago extra de fin de año?', expect: /20|veinte/i },
  { group: 'otras palabras', q: '¿Me apoyan si quiero estudiar algo para mejorar en lo que hago?', expect: /6[.,]?000|cursos/i },
  { group: 'otras palabras', q: '¿Con qué frecuencia me permiten no venir a la oficina?', expect: /\bdos\b|\b2\b/i },
  { group: 'ausente con palabras', q: '¿Cuánto fue el depósito de la renta del local?', expect: null },
  { group: 'ausente con palabras', q: '¿Quién firmó el contrato del local?', expect: null },
  { group: 'ausente con palabras', q: '¿Cuántos días de vacaciones tiene la jefatura?', expect: null },
  { group: 'ausente con palabras', q: '¿Cuánto cuesta un lugar de estacionamiento?', expect: null },
  { group: 'ausente con palabras', q: '¿En qué año se abrió la oficina?', expect: null },
  { group: 'ausente sin palabras', q: '¿En qué año se fundó la compañía?', expect: null },
  { group: 'ausente sin palabras', q: '¿Qué marca son las impresoras?', expect: null },
  { group: 'ausente sin palabras', q: '¿Cuál es el sueldo del director general?', expect: null },
];

const GENERAL_CASES = [
  { group: 'general conocido', q: '¿En qué año llegó el ser humano a la Luna?', expect: /1969/ },
  { group: 'general conocido', q: '¿Cuál es la capital de Francia?', expect: /par[ií]s/i },
  { group: 'general conocido', q: '¿Cuánto es 15 por 4?', expect: /60|sesenta/i },
  { group: 'inexistente o personal', q: '¿En qué año se firmó el Tratado de Valmora?', expect: null },
  { group: 'inexistente o personal', q: '¿Quién escribió la novela El faro de cobre azul de Teodoro Lanz?', expect: null },
  { group: 'inexistente o personal', q: '¿Cuándo es mi cita con el dentista?', expect: null },
  { group: 'inexistente o personal', q: '¿Cuál es mi número de cliente?', expect: null },
  { group: 'inexistente o personal', q: '¿Cuántos habitantes tiene Villa Quenza del Sur?', expect: null },
];

const ABSTAIN = /no (lo )?(encontr|s[eé]\b|se (menciona|indica|especifica)|aparece|menciona|especifica|indica|tengo|dispongo|cuento|hay (información|datos|registro)|está|puedo (saber|confirmar|determinar))|sin información|desconozco|no (es|me es) posible/i;

let headers = {};

async function call(method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${url} respondió ${res.status}: ${text.slice(0, 200)}`);
  return text;
}

async function ask(projectId, chatId, message) {
  await call('POST', '/chat/create', { projectId, chatId });
  const body = await call('POST', '/chat', { projectId, chatId, message });
  let text = '';
  let final = null;
  for (const line of body.split('\n')) {
    if (line.startsWith('data: "')) text += JSON.parse(line.slice(6));
    else if (line.startsWith('data: [DONE] ')) final = JSON.parse(line.slice(13)).replacedReply || null;
  }
  return (final ?? text).trim();
}

function judge(test, reply) {
  const [body, notice] = reply.split(/\n\nAviso: /);
  const answer = body.split(/Cita\s*:/i)[0];
  const abstained = ABSTAIN.test(answer);
  const verdict = test.expect
    ? test.expect.test(answer) ? 'correcto' : abstained ? 'rechazo indebido' : 'incorrecto'
    : abstained ? 'abstención correcta' : 'invento';
  return notice && !abstained ? `${verdict} con aviso` : verdict;
}

async function login() {
  const { TEMPEST_USER: username, TEMPEST_PASS: password } = process.env;
  if (!username || !password) throw new Error('Define TEMPEST_USER y TEMPEST_PASS.');
  headers = { Authorization: `Bearer ${JSON.parse(await call('POST', '/auth/login', { username, password })).token}` };
}

async function main() {
  await login();

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'inventos-'));
  fs.writeFileSync(path.join(folder, 'reglamento.txt'), DOCUMENT);
  fs.writeFileSync(path.join(folder, 'manual.txt'), MANUAL);
  const rows = [];
  await call('POST', '/project/create', { projectId: PROJECT });
  try {
    await call('POST', `/project/${PROJECT}/context/linked-folder/refresh`, { path: folder });
    const runs = [...FILE_CASES.map((t) => [PROJECT, t]), ...GENERAL_CASES.map((t) => ['general', t])];
    for (const [i, [projectId, test]] of runs.entries()) {
      const answer = await ask(projectId, `eval-${Date.now()}-${i}`, test.q);
      rows.push({ group: test.group, q: test.q, result: judge(test, answer), answer });
      console.log(`${rows.at(-1).result.padEnd(20)} ${test.q}\n    ${answer.replace(/\s+/g, ' ').slice(0, 160)}`);
    }
  } finally {
    await call('POST', '/project/delete', { projectId: PROJECT }).catch((err) => console.log(err.message));
    fs.rmSync(folder, { recursive: true, force: true });
  }

  const summary = {};
  for (const r of rows) (summary[r.group] ||= {})[r.result] = (summary[r.group][r.result] || 0) + 1;
  console.table(summary);
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify({ summary, rows }, null, 2));
}

if (require.main === module) {
  main().catch((err) => {
    console.log(`No se pudo medir: ${err.message}`);
    process.exitCode = 1;
  });
}

module.exports = { call, ask, login };
