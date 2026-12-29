// Gemini redacta las preguntas viendo solo tema y dato buscado, nunca la frase ni la respuesta.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const VACIA = path.join(os.homedir(), 'segunda-opinion');
const AGY = path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe');

const prompt = (lista) => `No uses herramientas ni archivos. Contesta solo con un array JSON válido, sin texto antes ni después.

Eres un empleado que pregunta a un asistente sobre los documentos de su trabajo. Redacta en español una pregunta natural y corta por cada elemento, con la forma [{"id":"d1","pregunta":"..."}], los mismos ids y en el mismo orden.
- "estilo" "mismas_palabras": usa los "terminos" dados.
- "estilo" "otras_palabras": NO uses las palabras de "tema" ni de "se_pregunta"; dilo como hablaría alguien que no conoce el documento.
- "estilo" "normal": como te salga natural, sin perder de qué persona, área o periodo se pregunta.
No menciones nombres de archivos.

${JSON.stringify(lista)}`;

for (const id of process.argv.slice(2)) {
  const dir = path.join(__dirname, id);
  const { datos } = JSON.parse(fs.readFileSync(path.join(dir, 'clave.json'), 'utf8'));
  const lista = datos.map((d) => {
    const estilo = d.clase === 'literal' ? 'mismas_palabras' : d.clase === 'parafrasis' ? 'otras_palabras' : 'normal';
    return { id: d.id, estilo, tema: d.tema, se_pregunta: d.se_pregunta, ...(estilo === 'mismas_palabras' ? { terminos: d.terminos } : {}) };
  });
  const r = spawnSync(AGY, ['-p', prompt(lista), '--mode', 'plan', '--sandbox', '--print-timeout', '5m'],
    { cwd: VACIA, encoding: 'utf8', timeout: 360000, maxBuffer: 16 * 1024 * 1024 });
  const salida = r.stdout || '';
  try {
    const preguntas = JSON.parse(salida.slice(salida.indexOf('['), salida.lastIndexOf(']') + 1));
    const porId = new Map(preguntas.map((p) => [p.id, p.pregunta]));
    const faltan = datos.filter((d) => !porId.get(d.id)).length;
    if (faltan) throw new Error(`faltan ${faltan}`);
    fs.writeFileSync(path.join(dir, 'preguntas.json'), JSON.stringify(datos.map((d) => ({ id: d.id, pregunta: porId.get(d.id) })), null, 1));
    console.log(`${id}: ${preguntas.length} preguntas`);
  } catch (e) {
    const cuota = /quota|limit/i.test(`${salida}${r.stderr}`);
    console.log(`${id}: falló (código ${r.status}): ${cuota ? 'límite de uso' : e.name}`);
    process.exitCode = 1;
    break;
  }
}
