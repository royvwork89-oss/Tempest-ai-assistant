// Copia temporal de una carpeta de medición con archivos inventados de relleno, siempre los mismos.
// Unos pocos son de otras sedes o versiones, con las mismas plantillas y otras cifras.
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const XLSX = createRequire(path.join(__dirname, '../../backend/package.json'))('xlsx');

const PARECIDOS = 30;
const SEDES = ['Sede Norte', 'Sede Poniente', 'Anexo Ribera', 'Sede Loma Alta', 'Anexo del Parque'];
const PALABRAS = { dos: 'cinco', tres: 'ocho', cuatro: 'nueve', cinco: 'siete', seis: 'once', siete: 'trece', ocho: 'quince', diez: 'catorce', quince: 'veinte', veinte: 'treinta' };

const AREAS = ['El área de almacén', 'La coordinación de compras', 'El equipo de soporte', 'La mesa de control', 'El departamento legal', 'La oficina de calidad', 'El enlace de transporte', 'La gerencia regional', 'El comité de obras', 'La ventanilla de proveedores'];
const ACCIONES = ['revisa', 'archiva', 'entrega', 'actualiza', 'autoriza', 'registra', 'compara', 'resguarda', 'solicita', 'publica'];
const COSAS = ['las bitácoras de entrada', 'los pedidos pendientes', 'las facturas del trimestre', 'los planos vigentes', 'el inventario de refacciones', 'las minutas de reunión', 'los contratos de arrendamiento', 'las órdenes de compra', 'los reportes de incidencias', 'el padrón de proveedores'];
const CIERRES = ['cada lunes antes del mediodía', 'cuando cambia el responsable', 'al cierre de mes con dos firmas', 'en el sistema compartido', 'según el calendario aprobado', 'sin excepción durante la auditoría', 'con copia a la dirección', 'antes de liberar el presupuesto'];

const azar = (semilla) => () => (semilla = (semilla * 48271) % 2147483647);

const cambiar = (texto, n) => String(texto)
  .replace(/\d+/g, (d) => String((Number(d) + 3 + (n % 7)) % (d.length > 1 ? 10 ** d.length : 97)).padStart(d.length, '0'))
  .replace(new RegExp(`\\b(${Object.keys(PALABRAS).join('|')})\\b`, 'gi'), (p) => PALABRAS[p.toLowerCase()]);

function parecido(destino, original, n) {
  const sede = SEDES[n % SEDES.length];
  const version = `versión ${1 + (n % 3)}.${n % 10}`;
  const carpeta = path.join(destino, sede.toLowerCase().replace(/\s+/g, '_'));
  fs.mkdirSync(carpeta, { recursive: true });
  const nombre = `${path.parse(original.nombre).name}_${n}`;
  if (original.tipo === 'excel') {
    const libro = XLSX.utils.book_new();
    for (const h of original.hojas) {
      const filas = h.filas.map((fila, i) => (i === 0 ? fila : fila.map((c) => cambiar(c, n))));
      XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([[`${sede}, ${version}`], ...filas]), h.nombre.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
    }
    XLSX.writeFile(libro, path.join(carpeta, `${nombre}.xlsx`));
    return;
  }
  const cuerpo = cambiar(original.contenido, n).replace(/^(\d+\. )/gm, `$1[${sede}] `);
  const cabeza = `${sede} — copia de otra sede, ${version}. No aplica a la sede principal.\n${original.titulo || ''}`;
  fs.writeFileSync(path.join(carpeta, `${nombre}.txt`), `${cabeza}\n\n${cuerpo.slice(0, 9000)}`);
}

function generico(destino, n) {
  const sig = azar(1000 + n);
  const elegir = (lista) => lista[sig() % lista.length];
  const secciones = [];
  let largo = 0;
  for (let s = 1; largo < 6500; s++) {
    const frases = Array.from({ length: 6 }, () => `${elegir(AREAS)} ${elegir(ACCIONES)} ${elegir(COSAS)} ${elegir(CIERRES)}; plazo de ${2 + (sig() % 40)} días, folio ${100 + (sig() % 900)}.`);
    const seccion = `${s}. Seguimiento de ${elegir(COSAS)}\n${frases.join(' ')}`;
    secciones.push(seccion);
    largo += seccion.length;
  }
  const carpeta = path.join(destino, 'administracion');
  fs.mkdirSync(carpeta, { recursive: true });
  fs.writeFileSync(path.join(carpeta, `acta_${String(n).padStart(3, '0')}.txt`), `Acta interna ${n}\n\n${secciones.join('\n\n')}`);
}

function preparar(id, cantidad, destino) {
  fs.rmSync(destino, { recursive: true, force: true });
  fs.cpSync(path.join(__dirname, id, 'docs'), destino, { recursive: true });
  const { archivos } = JSON.parse(fs.readFileSync(path.join(__dirname, id, 'clave.json'), 'utf8'));
  for (let n = 0; n < cantidad; n++) {
    if (n < PARECIDOS) parecido(destino, archivos[n % archivos.length], n);
    else generico(destino, n);
  }
  return destino;
}

module.exports = { preparar };
