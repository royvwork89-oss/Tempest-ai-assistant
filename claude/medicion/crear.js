// Pide a Codex las carpetas inventadas y su clave. No imprime contenido: solo conteos.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const BASE = __dirname;
const VACIA = path.join(os.homedir(), 'segunda-opinion');
const BIN = path.join(process.env.LOCALAPPDATA, 'OpenAI', 'Codex', 'bin');
const CODEX = fs.readdirSync(BIN).map((d) => path.join(BIN, d, 'codex.exe')).filter(fs.existsSync)
  .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];

const CLASES = ['literal', 'parafrasis', 'tabla', 'excepcion'];
const CARPETAS = {
  m1: ['el reglamento interno de una biblioteca municipal', [4, 4, 4, 3]],
  m2: ['el manual de mantenimiento y operación de una panadería', [4, 4, 3, 4]],
  m3: ['los lineamientos de un club deportivo de barrio', [4, 3, 4, 4]],
  m4: ['los procedimientos de una clínica veterinaria', [3, 4, 4, 4]],
  s1: ['las políticas de un hotel pequeño', [4, 4, 4, 3]],
  s2: ['los acuerdos de una cooperativa agrícola', [4, 4, 3, 4]],
  s3: ['el reglamento de una escuela de música', [4, 3, 4, 4]],
  s4: ['los procesos de un taller de impresión', [3, 4, 4, 4]],
};

const prompt = (tema, cuotas) => `No uses herramientas. No hay que crear ningún archivo en disco: todo el contenido va como texto dentro de tu respuesta. Contesta solo con un objeto JSON válido con las claves "archivos" y "datos", sin texto antes ni después y sin bloques de código.

Inventa una carpeta de documentos en español sobre ${tema}. Todo ficticio: sin personas ni organizaciones reales. Debe parecer documentación de trabajo real: secciones con título, frases que dependen de la anterior, excepciones, varios puestos, áreas y periodos con datos parecidos entre sí pero distintos. No repitas párrafos de relleno.

Tres archivos, en total entre 11000 y 14000 caracteres:
1. tipo "texto": nombre .txt, "contenido" de al menos 5000 caracteres.
2. tipo "pdf": nombre .pdf, "titulo" y "contenido" de al menos 4000 caracteres (párrafos separados por línea en blanco; se maquetará a dos columnas).
3. tipo "excel": nombre .xlsx, "hojas": [{"nombre": "...", "filas": [[encabezados], [celdas], ...]}], dos hojas y al menos 30 filas en total.

Además "datos": exactamente 25 elementos con las claves "id" (d1..d25), "clase", "archivo", "tema", "se_pregunta", "respuesta", "evidencia", "terminos", "valores_clave".
- "clase" "literal" (${cuotas[0]}): se preguntará con las mismas palabras del documento.
- "clase" "parafrasis" (${cuotas[1]}): se preguntará con otras palabras.
- "clase" "tabla" (${cuotas[2]}): el dato está en el Excel y requiere cruzar fila y encabezado.
- "clase" "excepcion" (${cuotas[3]}): la respuesta depende de una excepción o condición, o no contiene ninguna cifra.
- "clase" "otro_sujeto" (5): se pregunta por otra persona, área o periodo del que NO hay dato, aunque sí hay un dato parecido de otro. "respuesta": null.
- "clase" "ausente" (5): se pregunta por algo que ningún archivo dice, cercano al tema. "respuesta": null.
"tema": de qué trata, en pocas palabras. "se_pregunta": qué quiere saber el usuario, sin revelar la respuesta. "evidencia": fragmento copiado letra por letra del archivo que contiene la respuesta (en Excel, el valor de la celda); en las clases sin respuesta, el fragmento parecido que podría confundir, o "". "terminos": hasta 4 palabras del documento que nombran el dato, sin la respuesta. "valores_clave": lista con las cifras, horas, nombres o palabras que la respuesta correcta debe contener (formas alternativas separadas por |), o [] si no tiene respuesta.`;

const plano = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const textoDe = (a) => (a.tipo === 'excel'
  ? a.hojas.map((h) => `${h.nombre}\n${h.filas.map((f) => f.join(' ')).join('\n')}`).join('\n')
  : `${a.titulo || ''}\n${a.contenido}`);

function revisar(c, cuotas) {
  const fallos = [];
  const total = c.archivos.reduce((n, a) => n + textoDe(a).length, 0);
  if (c.archivos.length !== 3 || total < 8000) fallos.push(`archivos ${c.archivos.length}, ${total} caracteres`);
  const cuenta = {};
  for (const d of c.datos) cuenta[d.clase] = (cuenta[d.clase] || 0) + 1;
  CLASES.forEach((k, i) => { if (cuenta[k] !== cuotas[i]) fallos.push(`${k} ${cuenta[k] || 0}/${cuotas[i]}`); });
  for (const k of ['otro_sujeto', 'ausente']) if (cuenta[k] !== 5) fallos.push(`${k} ${cuenta[k] || 0}/5`);
  const todo = ` ${plano(c.archivos.map(textoDe).join('\n'))} `;
  const sueltas = c.datos.filter((d) => CLASES.includes(d.clase) && !todo.includes(plano(d.evidencia))).map((d) => d.id);
  if (sueltas.length) fallos.push(`evidencia que no está tal cual: ${sueltas.length}`);
  return { fallos, total };
}

const pendientes = process.argv.slice(2).flatMap((id) => [id, id]);
for (const id of pendientes) {
  if (fs.existsSync(path.join(BASE, id, 'clave.json'))) continue;
  const [tema, cuotas] = CARPETAS[id];
  const dir = path.join(BASE, id);
  fs.mkdirSync(dir, { recursive: true });
  const salida = path.join(dir, 'codex.json');
  const t0 = Date.now();
  const r = spawnSync(CODEX, ['exec', '-s', 'read-only', '--ephemeral', '--skip-git-repo-check', '-C', VACIA, '-o', salida, '-'],
    { input: prompt(tema, cuotas), encoding: 'utf8', timeout: 600000, maxBuffer: 64 * 1024 * 1024 });
  const registro = r.stderr || '';
  const tokens = registro.match(/tokens used\D*([\d.,]+)/i)?.[1] || '?';
  const seg = Math.round((Date.now() - t0) / 1000);
  try {
    const crudo = fs.readFileSync(salida, 'utf8');
    const c = JSON.parse(crudo.slice(crudo.indexOf('{'), crudo.lastIndexOf('}') + 1));
    const { fallos, total } = revisar(c, cuotas);
    if (c.archivos.some((a) => (a.tipo === 'excel' ? !a.hojas : !a.contenido))) throw new Error('archivo incompleto');
    fs.writeFileSync(path.join(dir, 'clave.json'), JSON.stringify(c, null, 1));
    fs.unlinkSync(salida);
    console.log(`${id}: ${total} caracteres, ${c.datos.length} datos, ${tokens} tokens, ${seg} s. ${fallos.length ? 'AVISOS: ' + fallos.join('; ') : 'correcto'}`);
  } catch (e) {
    console.log(`${id}: falló (código ${r.status}, ${tokens} tokens, ${seg} s): ${r.status !== 0 && /usage limit|quota|rate limit/i.test(registro) ? 'límite de uso' : e.name}`);
    if (r.status !== 0) process.exit(1);
  }
}
