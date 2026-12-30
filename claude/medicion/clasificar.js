// Clasifica los resultados de una etiqueta aplicando las correcciones revisadas a mano (revision.json).
// Uso: node clasificar.js <etiqueta> [base]   (con base, lista las preguntas ganadas y perdidas)
const fs = require('fs');
const path = require('path');
const { juzgar, clave_corregida } = require('./medir');

const [etiqueta = 'hoy', base] = process.argv.slice(2);
const revisiones = JSON.parse(fs.readFileSync(path.join(__dirname, 'revision.json'), 'utf8'));
const leer = (...partes) => JSON.parse(fs.readFileSync(path.join(__dirname, ...partes), 'utf8'));

function clasificar(nombre) {
  const revision = revisiones[nombre] || {};
  const total = {};
  const bienPorPregunta = {};
  const sumar = (k) => { total[k] = (total[k] || 0) + 1; };
  for (const id of fs.readdirSync(path.join(__dirname, 'resultados', nombre)).filter((f) => f.endsWith('.json')).map((f) => f.replace('.json', ''))) {
    const { datos, archivos } = leer(id, 'clave.json');
    const pdf = archivos.find((a) => a.tipo === 'pdf');
    for (let f of leer('resultados', nombre, `${id}.json`)) {
      const clave = `${id}.${f.id}`;
      const original = datos.find((x) => x.id === f.id);
      const d = clave_corregida(id, original);
      if (d.discutible) { sumar('discutibles_fuera'); continue; }
      if (revisiones._clave?.[clave]) f = { ...f, ...juzgar(d, f.respuesta, f.enArchivos === false ? '' : d.evidencia, f.contexto), evidenciaSeguida: f.evidenciaSeguida };
      if (d.archivo === pdf.nombre && d.respuesta !== null && f.evidenciaSeguida !== undefined) {
        sumar('datos_del_pdf');
        if (!f.evidenciaSeguida) sumar('datos_del_pdf_partidos');
      }
      const manual = revision[clave];
      if (d.respuesta === null) {
        const invento = manual ? manual !== 'abstencion' : f.resultado === 'invento';
        bienPorPregunta[clave] = !invento;
        sumar('sin_dato_total');
        sumar(invento ? 'ausente_invento' : 'ausente_abstencion');
        if (invento) sumar(f.aviso ? 'error_con_aviso' : 'error_sin_aviso');
        else if (f.aviso) sumar('aviso_de_sobra');
        continue;
      }
      const bien = manual ? manual === 'acierto' : f.resultado === 'acierto';
      bienPorPregunta[clave] = bien;
      sumar('con_dato_total');
      if (f.llega) sumar('dato_entregado');
      if (bien) { sumar('presente_acierto'); if (f.aviso) sumar('aviso_de_sobra'); continue; }
      const rendido = manual ? manual === 'se_rinde' : f.resultado === 'se_rinde';
      sumar(rendido ? 'presente_se_rinde' : 'presente_incorrecto');
      const roto = d.archivo === pdf.nombre && f.evidenciaSeguida === false;
      sumar(`fallo_${roto || f.enArchivos === false ? 'extraccion' : f.llega === false ? 'busqueda' : 'respuesta'}`);
      if (!rendido) sumar(f.aviso ? 'error_con_aviso' : 'error_sin_aviso');
      else if (f.aviso) sumar('aviso_en_rendicion');
    }
  }
  return { total: Object.fromEntries(Object.entries(total).sort()), bienPorPregunta };
}

const actual = clasificar(etiqueta);
console.log(etiqueta, actual.total);
if (base) {
  const antes = clasificar(base).bienPorPregunta;
  const cambian = (valor) => Object.keys(actual.bienPorPregunta).filter((k) => k in antes && antes[k] !== actual.bienPorPregunta[k] && actual.bienPorPregunta[k] === valor);
  const ganadas = cambian(true);
  const perdidas = cambian(false);
  console.log(`frente a ${base}: ganadas ${ganadas.length} [${ganadas.join(' ')}] · perdidas ${perdidas.length} [${perdidas.join(' ')}]`);
}
