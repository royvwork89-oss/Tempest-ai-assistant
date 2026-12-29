// Mide la elección por código de la frase fuente sobre resultados ya guardados.
// Uso: node fuentes.js [etiqueta ...]   (añade --ver para listar lo que hay que revisar a mano)
const fs = require('fs');
const path = require('path');
const { contiene, tiene, juzgar, clave_corregida } = require('./medir');
const { findSources } = require('../../backend/utils/source.finder');

const argumentos = process.argv.slice(2);
const ver = argumentos.includes('--ver');
const etiquetas = argumentos.filter((a) => a !== '--ver');
if (etiquetas.length === 0) etiquetas.push('pdf-excel-fila', 'pdf-excel-fila-2', 'pdf-excel-fila-3');

const revisiones = JSON.parse(fs.readFileSync(path.join(__dirname, 'revision.json'), 'utf8'));
const leer = (...partes) => JSON.parse(fs.readFileSync(path.join(__dirname, ...partes), 'utf8'));
const manualFuentes = fs.existsSync(path.join(__dirname, 'revision-fuentes.json')) ? leer('revision-fuentes.json') : {};

const correcta = (d, s) => path.basename(s.file) === path.basename(d.archivo) && (s.kind === 'sheet'
  ? tiene(s.match, d.valores_clave) && d.terminos.every((t) => contiene(s.match, t))
  : contiene(s.match, d.evidencia));

for (const etiqueta of etiquetas) {
  const n = { mostradas: 0, correctas: 0, aciertos: 0, cubiertos: 0, incorrectas: 0, fuentesEnIncorrectas: 0, sinDato: 0, fuentesEnSinDato: 0, respuestasConFuente: 0 };
  for (const id of ['m1', 'm2', 'm3', 'm4']) {
    const { datos } = leer(id, 'clave.json');
    for (let f of leer('resultados', etiqueta, `${id}.json`)) {
      const clave = `${id}.${f.id}`;
      const d = clave_corregida(id, datos.find((x) => x.id === f.id));
      if (d.discutible) continue;
      if (revisiones._clave?.[clave]) f = { ...f, ...juzgar(d, f.respuesta, f.enArchivos === false ? '' : d.evidencia, f.contexto) };
      const manual = revisiones[etiqueta]?.[clave];
      const fuentes = findSources({ answer: f.respuesta, question: f.pregunta, sources: f.contexto });
      if (fuentes.length > 0) n.respuestasConFuente++;
      if (d.respuesta === null) {
        n.sinDato++;
        if (fuentes.length > 0) {
          n.fuentesEnSinDato++;
          if (ver) console.log(`\n[sin dato] ${etiqueta} ${clave} ${f.pregunta}\n  R: ${f.respuesta}\n${fuentes.map((s) => `  F(${s.via}) ${s.file}: ${s.match}`).join('\n')}`);
        }
        continue;
      }
      const bien = manual ? manual === 'acierto' : f.resultado === 'acierto';
      const juicios = fuentes.map((s) => manualFuentes[`${clave}|${s.match}`] ?? correcta(d, s));
      n.mostradas += fuentes.length;
      n.correctas += juicios.filter(Boolean).length;
      if (bien) {
        n.aciertos++;
        if (juicios.some(Boolean)) n.cubiertos++;
      } else {
        n.incorrectas++;
        if (fuentes.length > 0) n.fuentesEnIncorrectas++;
      }
      if (ver) {
        fuentes.forEach((s, i) => {
          if (!juicios[i] || !bien) console.log(`\n[${juicios[i] ? 'ok' : 'MAL'}/${bien ? 'acierto' : 'resp.mal'}] ${etiqueta} ${clave} ${f.pregunta}\n  R: ${f.respuesta.replace(/\n+/g, ' / ').slice(0, 300)}\n  F(${s.via}) ${s.file}: ${s.match}\n  clave: ${d.archivo} · ${d.evidencia}`);
        });
      }
    }
  }
  const pct = (a, b) => (b ? `${a}/${b} (${Math.round((100 * a) / b)} %)` : '0/0');
  console.log(`${etiqueta} · correctas entre mostradas ${pct(n.correctas, n.mostradas)} · cobertura ${pct(n.cubiertos, n.aciertos)} · incorrectas con fuente ${n.fuentesEnIncorrectas}/${n.incorrectas} · sin dato con fuente ${n.fuentesEnSinDato}/${n.sinDato}`);
}
