const fs = require('fs');
const path = require('path');
const readline = require('readline');
const zlib = require('zlib');

const BASE = `http://localhost:${process.env.TEMPEST_PORT || 3005}`;
const PROJECT = `prueba-automatica-${Date.now()}`;

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
    if (hidden) rl._writeToOutput = () => {};
  });
}

function redCirclePng(size = 200) {
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3, 255);
    row[0] = 0;
    for (let x = 0; x < size; x++) {
      if ((x - size / 2) ** 2 + (y - size / 2) ** 2 <= (size * 0.3) ** 2) row.set([208, 32, 32], 1 + x * 3);
    }
    rows.push(row);
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body) >>> 0, body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const filler = (topic) => Array.from({ length: 220 }, (_, i) => `Nota ${i + 1} sobre ${topic}: el equipo revisó el inventario y dejó constancia sin novedades en la sección ${i % 9}.`).join('\n');
const FARO = ['faro.txt', `${filler('el faro')}\nEl faro de Punta Lirio fue inaugurado en 1907 por la ingeniera Matilde Arce.\n${filler('la linterna')}`, 'text/plain'];
const HUERTO = ['huerto.txt', `${filler('el riego')}\nEl huerto comunitario de San Telmo cultiva sobre todo jitomate y albahaca.\n${filler('la cosecha')}`, 'text/plain'];

const MIME = { '.txt': 'text/plain', '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
const plain = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function loadRealCases() {
  const dir = process.env.TEMPEST_PRUEBAS;
  if (!dir) return { cases: [], note: 'Pruebas con tus archivos: omitidas (define TEMPEST_PRUEBAS con la carpeta que tiene esperados.json).' };
  const file = path.join(dir, 'esperados.json');
  if (!fs.existsSync(file)) return { cases: [], note: `Pruebas con tus archivos: omitidas (no existe ${file}).` };
  const spec = JSON.parse(fs.readFileSync(file, 'utf8'));
  const cases = (spec.casos || []).map((c) => ({
    name: c.nombre,
    chat: `real-${c.chat}`,
    message: c.mensaje,
    files: (c.archivos || []).map((n) => [path.basename(n), fs.readFileSync(path.join(dir, path.basename(n))), MIME[path.extname(n).toLowerCase()] || 'application/octet-stream']),
    ok: (text) => {
      const t = plain(text);
      return t.length > 0
        && (c.contiene || []).every((w) => t.includes(plain(w)))
        && ((c.contieneAlguna || []).length === 0 || c.contieneAlguna.some((w) => t.includes(plain(w))))
        && !(c.noContiene || []).some((w) => t.includes(plain(w)));
    },
  }));
  return { cases, note: null };
}

let headers = {};

async function post(path, body) {
  const res = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path} respondió ${res.status}: ${data.error || data.message || 'sin detalle'}`);
  return data;
}

async function chat(chatId, message, files = []) {
  const form = new FormData();
  form.append('message', message);
  form.append('projectId', PROJECT);
  form.append('chatId', chatId);
  for (const [name, content, type] of files) form.append('attachments', new Blob([content], { type }), name);
  const res = await fetch(`${BASE}/chat`, { method: 'POST', headers, body: form });
  const body = await res.text();
  if (!res.ok) throw new Error(`respondió ${res.status}: ${body.slice(0, 200)}`);
  let text = '';
  let done = {};
  for (const line of body.split('\n')) {
    if (line.startsWith('data: "')) text += JSON.parse(line.slice(6));
    if (line.startsWith('data: [DONE] ')) done = JSON.parse(line.slice(13));
  }
  return { text: text.trim(), done };
}

const CASES = [
  { name: 'Saludo', chat: 'saludo', message: 'hola', ok: (t) => t.length > 0 },
  { name: 'Guardar un documento', chat: 'faro', message: 'Guarda este documento', files: [FARO], ok: (t) => t.length > 0 && !/no encontr/i.test(t) },
  { name: 'Preguntar un dato', chat: 'faro', message: '¿En qué año fue inaugurado el faro?', ok: (t) => t.includes('1907') },
  { name: 'Repreguntar', chat: 'faro', message: '¿Y eso cuándo fue?', ok: (t) => t.includes('1907') },
  { name: 'Analizar dos documentos', chat: 'dos', message: 'Analiza estos documentos', files: [FARO, HUERTO], ok: (t, done) => (/faro/i.test(t) && /huerto/i.test(t)) || (done.documents?.omitted || []).length > 0 },
  { name: 'Describir una imagen', chat: 'imagen', message: 'que ves en la imagen', files: [['circulo.png', redCirclePng(), 'image/png']], ok: (t) => /c[ií]rculo/i.test(t), skip: (done) => done.visionUnavailable === true },
];

async function main() {
  try {
    await fetch(BASE, { signal: AbortSignal.timeout(5000) });
  } catch {
    console.log(`No hay ninguna app respondiendo en ${BASE}. Abre Tempest y vuelve a intentarlo.`);
    process.exitCode = 1;
    return;
  }

  const username = process.env.TEMPEST_USER || await ask('Usuario: ');
  const password = process.env.TEMPEST_PASS || await ask('Contraseña: ', true);
  const login = await post('/auth/login', { username, password });
  headers = { Authorization: `Bearer ${login.token}` };

  const status = await (await fetch(`${BASE}/engine/status`, { headers })).json();
  console.log(`\nMotor: ${status.state}${status.activeProfileName ? ` · perfil ${status.activeProfileName}` : ''}`);

  await post('/project/create', { projectId: PROJECT });
  const results = [];
  try {
    const real = loadRealCases();
    if (real.note) console.log(real.note);
    for (const test of [...CASES, ...real.cases]) {
      process.stdout.write(`${test.name}... `);
      const start = Date.now();
      let result;
      let detail = '';
      try {
        const { text, done } = await chat(test.chat, test.message, test.files);
        result = test.skip?.(done) ? 'omitida' : test.ok(text, done) ? 'pasó' : 'falló';
        if (result === 'falló') detail = text.slice(0, 600) || '(respuesta vacía)';
      } catch (err) {
        result = 'falló';
        detail = err.message;
      }
      const seconds = Math.round((Date.now() - start) / 1000);
      console.log(`${result} (${seconds} s)`);
      results.push({ name: test.name, result, seconds, detail });
    }
  } finally {
    await post('/project/delete', { projectId: PROJECT }).catch((err) => console.log(`No se pudo borrar el proyecto de prueba ${PROJECT}: ${err.message}`));
  }

  console.log('\nResumen');
  console.table(results.map(({ name, result, seconds }) => ({ Prueba: name, Resultado: result, Segundos: seconds })));
  for (const r of results.filter((x) => x.detail)) console.log(`\n${r.name}:\n${r.detail}`);
  if (results.some((r) => r.result === 'falló')) process.exitCode = 1;
}

main().catch((err) => {
  console.log(`\nNo se pudo probar: ${err.message}`);
  process.exitCode = 1;
});
