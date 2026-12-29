// Convierte cada clave en los archivos de su carpeta: texto, PDF a dos columnas y Excel.
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const dep = createRequire(path.join(__dirname, '../../backend/package.json'));
const PDFDocument = dep('pdfkit');
const XLSX = dep('xlsx');

async function escribir(dir, a) {
  const destino = path.join(dir, path.basename(a.nombre));
  if (a.tipo === 'texto') return fs.writeFileSync(destino, a.contenido);
  if (a.tipo === 'excel') {
    const libro = XLSX.utils.book_new();
    for (const h of a.hojas) XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(h.filas), h.nombre.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
    return XLSX.writeFile(libro, destino);
  }
  const doc = new PDFDocument({ size: 'LETTER', margin: 54 });
  const fin = new Promise((ok) => doc.pipe(fs.createWriteStream(destino)).on('finish', ok));
  doc.fontSize(15).text(a.titulo || '').moveDown();
  doc.fontSize(10).text(a.contenido, { columns: 2, columnGap: 24, align: 'justify' });
  doc.end();
  return fin;
}

(async () => {
  for (const id of process.argv.slice(2)) {
    const { archivos } = JSON.parse(fs.readFileSync(path.join(__dirname, id, 'clave.json'), 'utf8'));
    const dir = path.join(__dirname, id, 'docs');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir);
    for (const a of archivos) await escribir(dir, a);
    console.log(`${id}: ${fs.readdirSync(dir).length} archivos`);
  }
})();
