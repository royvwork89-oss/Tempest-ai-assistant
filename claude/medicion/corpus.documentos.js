// Unos 300 expedientes inventados y parecidos entre sí, con sus peticiones. Siempre los mismos (semilla fija).
// Cada uno es una combinación única de tipo de juicio (10), objeto (6) y defensa (5).
const fs = require('fs');
const path = require('path');

const TIPOS = [
  { materia: 'Arrendamiento', via: 'juicio civil de arrendamiento',
    doc: (o) => `el arrendatario dejó de cubrir las rentas pactadas respecto de ${o}`,
    pide: (o) => `el inquilino no pagaba cada mes lo que debía por ${o}`,
    objetos: [['un local destinado a panadería', 'un negocio donde hacían pan'], ['un consultorio dental', 'el despacho de un dentista'], ['una bodega de granos', 'un almacén para semillas'], ['un departamento habitacional', 'un piso donde vivía una familia'], ['un taller mecánico', 'un sitio para componer coches'], ['una papelería escolar', 'una tienda de cuadernos y lápices']] },
  { materia: 'Compraventa', via: 'juicio ordinario mercantil por incumplimiento de compraventa',
    doc: (o) => `el vendedor no entregó ${o} a pesar de haber recibido el precio`,
    pide: (o) => `alguien cobró y nunca dio ${o}`,
    objetos: [['un vehículo sedán usado', 'el carro de segunda mano'], ['un tractor agrícola', 'la máquina para arar el campo'], ['un lote de terreno', 'el pedazo de tierra'], ['una prensa de imprenta', 'el equipo para imprimir'], ['veinte cabezas de ganado bovino', 'las vacas'], ['un juego de muebles de comedor', 'la mesa y las sillas']] },
  { materia: 'Responsabilidad civil por obra', via: 'juicio ordinario civil por vicios de obra',
    doc: (o) => `el contratista ejecutó de manera defectuosa ${o}, con daños posteriores`,
    pide: (o) => `un albañil o constructor dejó mal hecho ${o} y luego hubo desperfectos`,
    objetos: [['una barda perimetral', 'el muro que rodea la propiedad'], ['la impermeabilización de un techo', 'el arreglo de la azotea contra goteras'], ['una cisterna subterránea', 'el depósito de agua bajo tierra'], ['la instalación eléctrica de la vivienda', 'el cableado de la casa'], ['la colocación de piso cerámico', 'las losetas del suelo'], ['el aplanado de la fachada', 'el frente exterior del edificio']] },
  { materia: 'Cobro de pagaré', via: 'juicio ejecutivo mercantil',
    doc: (o) => `el suscriptor del pagaré omitió restituir el préstamo otorgado para ${o}`,
    pide: (o) => `no devolvieron el dinero prestado que era para ${o}`,
    objetos: [['una intervención quirúrgica', 'una operación en el hospital'], ['los gastos de una boda', 'la fiesta de casamiento'], ['la siembra de una cosecha de sorgo', 'trabajar la parcela esa temporada'], ['la remodelación de una cocina', 'renovar donde se guisa'], ['los estudios universitarios de su hijo', 'la carrera del muchacho'], ['la apertura de un puesto de comida', 'arrancar un changarro de antojitos']] },
  { materia: 'Laboral', via: 'juicio ordinario laboral',
    doc: (o) => `la parte trabajadora, contratada como ${o}, fue separada de su empleo sin causa justificada`,
    pide: (o) => `corrieron injustamente a quien trabajaba de ${o}`,
    objetos: [['chofer repartidor', 'conductor que llevaba mercancía'], ['cajera de supermercado', 'la persona que cobraba en la tienda grande'], ['velador nocturno', 'vigilante de las noches'], ['cocinero', 'encargado de preparar los alimentos'], ['enfermera', 'quien cuidaba a los pacientes'], ['oficial albañil', 'peón de construcción']] },
  { materia: 'Accidente de tránsito', via: 'juicio civil de daños y perjuicios',
    doc: (o) => `el demandado, al conducir sin precaución, impactó ${o}`,
    pide: (o) => `un conductor descuidado chocó contra ${o}`,
    objetos: [['una motocicleta de reparto', 'una moto que entregaba pedidos'], ['un taxi', 'un coche de alquiler con ruleteo'], ['un autobús escolar', 'el camión que lleva niños a clases'], ['una bicicleta', 'alguien que iba pedaleando'], ['un camión de carga refrigerado', 'un tráiler con productos fríos'], ['un puesto ambulante de frutas', 'el carrito donde vendían fruta']] },
  { materia: 'Alimentos', via: 'controversia del orden familiar sobre alimentos',
    doc: (o) => `el deudor alimentario se abstuvo de contribuir para ${o} del menor`,
    pide: (o) => `el padre o la madre no apoyaba económicamente con ${o} del niño`,
    objetos: [['la colegiatura', 'las mensualidades de la escuela'], ['el tratamiento ortopédico', 'los aparatos para las piernas'], ['la terapia de lenguaje', 'las sesiones para aprender a hablar'], ['el transporte diario', 'los pasajes de todos los días'], ['la vivienda', 'el techo donde dormir'], ['los uniformes y útiles', 'la ropa y el material para clases']] },
  { materia: 'Usucapión', via: 'juicio ordinario civil de prescripción positiva',
    doc: (o) => `la parte actora ha poseído de forma pública, pacífica y continua ${o} por más de diez años`,
    pide: (o) => `piden quedarse como dueños, por llevar muchísimo tiempo ahí, de ${o}`,
    objetos: [['una casa de adobe', 'una finca antigua de tierra cruda'], ['una huerta de nogales', 'un campo con árboles de nuez'], ['un solar baldío', 'un terreno vacío sin construir'], ['una accesoria comercial', 'un localito pegado a la calle'], ['un predio ganadero', 'un rancho para animales'], ['un estacionamiento techado', 'una cochera con cubierta']] },
  { materia: 'Prestación de servicios', via: 'juicio civil por incumplimiento de servicios',
    doc: (o) => `el prestador del servicio actuó con negligencia al encargarse de ${o}`,
    pide: (o) => `contrataron un servicio y salió mal porque descuidaron ${o}`,
    objetos: [['el lavado de un vestido de novia', 'la limpieza del atuendo para casarse'], ['la cirugía de una mascota', 'la operación del perrito'], ['la reparación de la transmisión de una camioneta', 'el arreglo de la caja de velocidades'], ['la mudanza de un menaje de casa', 'el traslado de los enseres al cambiar de domicilio'], ['la cobertura fotográfica de una graduación', 'las fotos de la ceremonia de fin de estudios'], ['el banquete de un aniversario', 'la comida de la celebración de años de casados']] },
  { materia: 'Seguro', via: 'juicio ordinario mercantil contra aseguradora',
    doc: (o) => `la compañía aseguradora rechazó indemnizar el siniestro consistente en ${o}`,
    pide: (o) => `la aseguradora se negó a pagar por ${o}`,
    objetos: [['el incendio de una carpintería', 'el fuego que consumió un taller de madera'], ['el robo de un automóvil', 'que se llevaron un coche'], ['la inundación de una farmacia', 'el agua que anegó una botica'], ['una hospitalización por gastos médicos mayores', 'las cuentas de una estancia en clínica'], ['el fallecimiento del asegurado', 'la muerte del titular de la póliza'], ['el granizo sobre un cultivo de tomate', 'el hielo del cielo que arruinó jitomates']] },
];

const DEFENSAS = [
  { doc: 'que ya había pagado en efectivo, sin que se le extendiera recibo', pide: 'que ya se había liquidado con billetes pero no le dieron comprobante' },
  { doc: 'que la firma que obra en el documento base no fue puesta de su puño y letra', pide: 'que le falsificaron la rúbrica' },
  { doc: 'que la acción había prescrito por el transcurso excesivo del tiempo', pide: 'que ya era demasiado tarde para reclamar porque el plazo venció' },
  { doc: 'que un desbordamiento del río constituyó caso fortuito que le impidió cumplir', pide: 'que una crecida de las aguas, algo imposible de evitar, no lo dejó responder' },
  { doc: 'que fue la parte actora quien incumplió primero sus propias obligaciones', pide: 'que quien demanda fue el primero en fallar a lo acordado' },
];

const NOMBRES = 'Aurelio Benita Casimiro Dalia Efraín Fabiola Gaspar Hilda Ignacio Jacinta Leandro Maura Néstor Ofelia Porfirio Remedios Saturnino Teodora Ulises Violeta Anselmo Brígida Cornelio Delfina Eusebio Florinda Gonzalo Herminia Isidro Josefina'.split(' ');
const APELLIDOS = 'Arizmendi Barragán Cisneros Delgadillo Escamilla Figueroa Gallardo Herrera Ibarra Jáuregui Lizárraga Montaño Nevárez Ontiveros Peralta Quintero Robledo Sandoval Tirado Urquidez Valdivia Zatarain Olmos Barraza Cebreros Lerma Osuna Partida Rendón Solórzano'.split(' ');
const JUECES = ['Rodolfo Aceves Manjarrez', 'Silvia Cárdenas Bojórquez', 'Martín Echeverría Luján'];
const MESES = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const DIAS = 'uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho'.split(' ');
const ANIOS = { 2021: 'dos mil veintiuno', 2022: 'dos mil veintidós', 2023: 'dos mil veintitrés', 2024: 'dos mil veinticuatro', 2025: 'dos mil veinticinco' };

const RELLENO = [
  'Este Juzgado es competente para conocer y resolver el presente asunto, en términos de la legislación orgánica y procesal aplicable, atendiendo a la materia, la cuantía y el territorio.',
  'La vía elegida es la correcta, pues la pretensión ejercitada no tiene señalada una tramitación distinta en la ley de la materia, cuestión de orden público que se estudia de oficio.',
  'Conforme a las reglas de la carga de la prueba, quien afirma está obligado a probar; la actora debe demostrar los hechos constitutivos de su acción y la demandada los de sus excepciones.',
  'Las documentales privadas no objetadas oportunamente adquieren valor probatorio, sin perjuicio de su adminiculación con los demás elementos que obran en autos.',
  'La confesional desahogada se valora en lo que perjudica a quien la rinde, y la testimonial queda sujeta al prudente arbitrio del juzgador según la razón de su dicho.',
  'La presuncional legal y humana y la instrumental de actuaciones se toman en cuenta en cuanto resulten de las constancias del expediente.',
  'Se hace constar que las partes fueron debidamente notificadas de cada una de las actuaciones y que no existe incidente alguno pendiente de resolver.',
  'En cuanto a las costas, se atenderá a lo dispuesto por el código procesal, considerando la conducta observada por los contendientes durante la secuela del juicio.',
];

const azar = (semilla) => { let s = semilla; return (n) => (s = (s * 48271) % 2147483647) % n; };
const fechaNum = (f) => `${f.d} de ${MESES[f.m]} de ${f.a}`;
const fechaLetra = (f) => `${DIAS[f.d - 1]} de ${MESES[f.m]} de ${ANIOS[f.a]}`;

function generar(semilla) {
  const r = azar(semilla);
  const fechas = new Set();
  const nuevaFecha = () => {
    for (;;) {
      const f = { d: 1 + r(28), m: r(12), a: 2022 + r(4) };
      if (!fechas.has(fechaNum(f))) { fechas.add(fechaNum(f)); return f; }
    }
  };
  const nombres = new Set();
  const persona = () => {
    for (;;) {
      const n = `${NOMBRES[r(30)]} ${APELLIDOS[r(30)]} ${APELLIDOS[r(30)]}`;
      if (!nombres.has(n)) { nombres.add(n); return n; }
    }
  };
  const expedientes = new Set();
  const expediente = () => {
    for (;;) {
      const e = `${1 + r(220)}/${2022 + r(4)}`;
      if (!expedientes.has(e)) { expedientes.add(e); return e; }
    }
  };
  const docs = [];
  for (let t = 0; t < 10; t++) for (let o = 0; o < 6; o++) for (let d = 0; d < 5; d++) {
    docs.push({ t, o, d, exp: expediente(), actor: persona(), demandado: persona(), fecha: nuevaFecha() });
  }
  for (let i = docs.length - 1; i > 0; i--) { const j = r(i + 1); [docs[i], docs[j]] = [docs[j], docs[i]]; }
  docs.forEach((doc, i) => {
    doc.archivo = `${String(i + 1).padStart(4, '0')}_${1000 + r(9000)}_firmado.txt`;
    const tipo = TIPOS[doc.t];
    const [objeto] = tipo.objetos[doc.o];
    const enLetra = r(100) < 35;
    const f = (x) => (enLetra ? fechaLetra(x) : fechaNum(x));
    const previa = { d: 1 + r(28), m: r(12), a: doc.fecha.a - 1 };
    const contrato = { d: 1 + r(28), m: r(12), a: doc.fecha.a - 1 };
    const monto = (8 + r(480)) * 500;
    const testigo = r(100) < 15 && i > 0 ? docs[r(i)].actor : `${NOMBRES[r(30)]} ${APELLIDOS[r(30)]}`;
    const ajeno = r(100) < 20 && i > 0 ? docs[r(i)].exp : null;
    const parrafos = () => Array.from({ length: 5 }, () => RELLENO[r(RELLENO.length)]).join('\n\n');
    doc.texto = [
      'PODER JUDICIAL DEL ESTADO DE VALLE SERENO\nJuzgado de Primera Instancia del Distrito Centro',
      `Expediente: ${doc.exp}\nMateria: ${tipo.materia}\nActor: ${doc.actor}\nDemandado: ${doc.demandado}\nJuez: ${JUECES[r(3)]}`,
      `Sentencia definitiva. Ciudad de Puerto Lindero, a ${f(doc.fecha)}.`,
      `VISTOS para resolver los autos del ${tipo.via} promovido por ${doc.actor} en contra de ${doc.demandado}.`,
      `RESULTANDO\n\nPRIMERO. Mediante escrito presentado el ${f(previa)}, la parte actora demandó las prestaciones que detalló en su libelo, apoyada en que ${tipo.doc(objeto)}.`,
      `SEGUNDO. La relación entre las partes tiene como antecedente lo convenido el ${f(contrato)}, por la cantidad de $${monto.toLocaleString('es-MX')} pesos.`,
      `TERCERO. Admitida la demanda y emplazada la parte reo, contestó negando el derecho reclamado y opuso como defensa ${DEFENSAS[doc.d].doc}.`,
      `CUARTO. Abierto el periodo probatorio se desahogaron documentales, confesional y el testimonio de ${testigo}. Concluido el desahogo, se citó para sentencia.${ajeno ? `\n\nSe tiene a la vista, como antecedente relacionado, el expediente ${ajeno}.` : ''}`,
      `CONSIDERANDO\n\nI. ${parrafos()}`,
      `II. Del material probatorio se desprende que ${tipo.doc(objeto)}. Los elementos aportados resultan suficientes para tener por acreditado ese extremo.`,
      `III. ${parrafos()}`,
      `IV. Respecto de la defensa consistente en ${DEFENSAS[doc.d].doc}, la misma resulta ${r(100) < 70 ? 'infundada, al no haberse aportado prueba idónea que la sustente' : 'fundada únicamente en parte, lo que se reflejará en el monto de la condena'}.`,
      `V. ${parrafos()}`,
      `RESUELVE\n\nPRIMERO. La parte actora probó su acción. SEGUNDO. Se condena a ${doc.demandado} a pagar a ${doc.actor} la cantidad de $${(monto + r(40) * 250).toLocaleString('es-MX')} pesos dentro del plazo de ${5 + r(20)} días. TERCERO. Notifíquese personalmente. Así lo resolvió y firma el Juez.`,
    ].join('\n\n');
  });
  return { docs, r, nuevaFecha, persona };
}

const PLANTILLAS_EXP = [(e) => `Necesito el expediente ${e}`, (e) => `¿Dónde está el expediente ${e}?`, (e) => `ábreme el exp. ${e.replace('/', ' del ')}`, (e) => `quiero revisar el asunto número ${e}`];
const PLANTILLAS_NOMBRE = [(n) => `Busca la sentencia de ${n}`, (n) => `¿Cuál es el expediente de ${n}?`, (n) => `necesito el documento donde ${n} es parte del juicio`, (n) => `dame el caso de ${n.toLowerCase()}`];
const PLANTILLAS_FECHA = [(f) => `La sentencia dictada el ${f}`, (f) => `¿Qué expediente se resolvió el ${f}?`, (f) => `necesito la resolución del ${f}`, (f) => `búscame el fallo de fecha ${f}`];
const PLANTILLAS_B = [
  (a, b) => `Busco el asunto en el que ${a}, y la otra parte respondió ${b}`,
  (a, b) => `¿Cuál es el caso donde ${a} y se alegó ${b}?`,
  (a, b) => `Quiero estudiar ese juicio en el que ${a}. Quien fue demandado decía ${b}`,
  (a, b) => `¿Tienes el expediente en que ${a}, contestando ${b}?`,
];

const AUSENTES_B = [
  'una pareja quería divorciarse y peleaban por quién se quedaba con el perro', 'unos hermanos discutían el testamento de su abuelo', 'un vecino se quejaba del ruido de un bar hasta la madrugada',
  'alguien pedía cambiar el nombre en su acta de nacimiento', 'una escuela expulsó a un alumno sin escucharlo', 'un banco hizo cargos a una tarjeta que el cliente nunca usó',
  'un árbol del vecino tiró la línea de teléfono', 'una aerolínea perdió las maletas de un viajero', 'un gimnasio siguió cobrando la membresía cancelada', 'una constructora no escrituraba un departamento en preventa',
  'una clínica de belleza dejó quemaduras con un láser', 'un periódico publicó una nota falsa sobre un comerciante', 'un condómino no quería pagar las cuotas de mantenimiento', 'una empresa de internet no quitaba un adeudo del buró de crédito',
  'un socio desvió fondos de la cooperativa', 'unos padres pedían convivir con su nieta', 'un municipio demolió un kiosco sin aviso', 'una agencia de viajes canceló un crucero', 'un músico reclamaba que usaron su canción en un anuncio', 'un agricultor peleaba el turno de riego del canal',
];

// Casos que se añadieron con el buscador: nombres de dos palabras, apellido primero, fechas en número y erratas.
function casosCortos({ docs, r, nuevaFecha }, agregar) {
  const partes = docs.flatMap((doc) => [doc.actor, doc.demandado].map((nombre) => ({ doc, nombre, p: nombre.split(' ') })));
  const mezcladas = partes.slice();
  for (let i = mezcladas.length - 1; i > 0; i--) { const j = r(i + 1); [mezcladas[i], mezcladas[j]] = [mezcladas[j], mezcladas[i]]; }
  const parejaUnica = ({ p }) => partes.filter((x) => x.p[0] === p[0] && x.p[1] === p[1]).length === 1;
  const unicas = mezcladas.filter(parejaUnica);
  const dos = [(n) => `Busca la sentencia de ${n}`, (n) => `¿Cuál es el expediente de ${n}?`, (n) => `necesito lo de ${n}`, (n) => `dame el caso de ${n.toLowerCase()}`];
  unicas.slice(0, 20).forEach(({ doc, p }, i) => agregar('C', 'nombre2', dos[i % 4](`${p[0]} ${p[1]}`), doc));
  const alReves = [(p) => `${p[1]} ${p[2]} ${p[0]}`, (p) => `${p[1]} ${p[2]}, ${p[0]}`, (p) => `${p[1]} ${p[0]}`, (p) => `${p[1]} ${p[2]} ${p[0]}`.toLowerCase()];
  unicas.slice(20, 40).forEach(({ doc, p }, i) => agregar('C', 'invertido', dos[i % 4](alReves[i % 4](p)), doc));
  const cero = (n) => String(n).padStart(2, '0');
  const numericas = [(f) => `${cero(f.d)}/${cero(f.m + 1)}/${f.a}`, (f) => `${f.d}-${f.m + 1}-${f.a}`, (f) => `${f.d}/${f.m + 1}/${f.a % 100}`, (f) => `${f.a}-${cero(f.m + 1)}-${cero(f.d)}`];
  const orden = docs.map((_, i) => i);
  for (let i = orden.length - 1; i > 0; i--) { const j = r(i + 1); [orden[i], orden[j]] = [orden[j], orden[i]]; }
  orden.slice(0, 20).forEach((n, i) => agregar('C', 'fechanum', PLANTILLAS_FECHA[i % 4](numericas[i % 4](docs[n].fecha)), docs[n]));
  const errata = [(w) => w.slice(0, 2) + w.slice(3), (w) => w.slice(0, 2) + w[3] + w[2] + w.slice(4), (w) => w.slice(0, 3) + (w[3] === 'n' ? 'm' : 'n') + w.slice(4), (w) => w.slice(0, 3) + w[2] + w.slice(3)];
  unicas.slice(40, 60).forEach(({ doc, p }, i) => agregar('E', 'errata', PLANTILLAS_NOMBRE[i % 4](`${p[0]} ${errata[i % 4](p[1])} ${p[2]}`), doc));
  const ausente = () => {
    for (;;) {
      const p = [NOMBRES[r(30)], APELLIDOS[r(30)], APELLIDOS[r(30)]];
      if (!docs.some((d) => d.texto.includes(`${p[0]} ${p[1]}`))) return p;
    }
  };
  for (let i = 0; i < 7; i++) { const p = ausente(); agregar('NC', 'nombre2', dos[i % 4](`${p[0]} ${p[1]}`), null); }
  for (let i = 0; i < 7; i++) agregar('NC', 'invertido', dos[i % 4](alReves[i % 4](ausente())), null);
  const sinUsar = () => {
    for (;;) {
      const f = nuevaFecha();
      if (!docs.some((d) => d.texto.includes(fechaNum(f)) || d.texto.includes(fechaLetra(f)))) return f;
    }
  };
  for (let i = 0; i < 6; i++) agregar('NC', 'fechanum', PLANTILLAS_FECHA[i % 4](numericas[i % 4](sinUsar())), null);
  const parciales = docs.map((_, i) => i);
  for (let i = parciales.length - 1; i > 0; i--) { const j = r(i + 1); [parciales[i], parciales[j]] = [parciales[j], parciales[i]]; }
  const apellidoDe = (doc, i) => (i % 2 ? doc.demandado : doc.actor).split(' ')[1];
  const conDescripcion = [
    (ap, a, b) => `Busco el asunto de ${ap} en el que ${a}, y la otra parte respondió ${b}`,
    (ap, a, b) => `¿Cuál es el caso de ${ap} donde ${a} y se alegó ${b}?`,
    (ap, a, b) => `Quiero el juicio donde ${a}; una de las partes se apellida ${ap} y el demandado decía ${b}`,
    (ap, a, b) => `¿Tienes lo de ${ap.toLowerCase()}, sobre que ${a}, contestando ${b}?`,
  ];
  parciales.slice(0, 20).forEach((n, i) => {
    const doc = docs[n];
    const tipo = TIPOS[doc.t];
    agregar('P', 'apellidodesc', conDescripcion[i % 4](apellidoDe(doc, i), tipo.pide(tipo.objetos[doc.o][1]), DEFENSAS[doc.d].pide), doc);
  });
  const solos = [(ap) => `Busca la sentencia de ${ap}`, (ap) => `necesito lo de ${ap}`, (ap) => `¿Cuál es el expediente de ${ap}?`, (ap) => `dame el caso de ${ap.toLowerCase()}`];
  parciales.slice(20, 40).forEach((n, i) => agregar('S', 'apellido', solos[i % 4](apellidoDe(docs[n], i)), docs[n]));
}

function preparar(destino, semilla = 20261230) {
  const { docs, r, nuevaFecha, persona } = generar(semilla);
  fs.rmSync(destino, { recursive: true, force: true });
  fs.mkdirSync(destino, { recursive: true });
  const base = Date.UTC(2025, 0, 1) / 1000;
  docs.forEach((doc, i) => {
    const archivo = path.join(destino, doc.archivo);
    fs.writeFileSync(archivo, doc.texto);
    fs.utimesSync(archivo, base + i * 3600, base + i * 3600);
  });
  const orden = docs.map((_, i) => i);
  for (let i = orden.length - 1; i > 0; i--) { const j = r(i + 1); [orden[i], orden[j]] = [orden[j], orden[i]]; }
  const peticiones = [];
  const agregar = (grupo, clase, texto, doc) => peticiones.push({ grupo, clase, texto, doc: doc ? doc.archivo : null });
  orden.slice(0, 20).forEach((n, i) => agregar('A', 'expediente', PLANTILLAS_EXP[i % 4](docs[n].exp), docs[n]));
  orden.slice(20, 40).forEach((n, i) => agregar('A', 'nombre', PLANTILLAS_NOMBRE[i % 4](i % 2 ? docs[n].demandado : docs[n].actor), docs[n]));
  orden.slice(40, 60).forEach((n, i) => agregar('A', 'fecha', PLANTILLAS_FECHA[i % 4](fechaNum(docs[n].fecha)), docs[n]));
  orden.slice(60, 120).forEach((n, i) => {
    const doc = docs[n];
    const tipo = TIPOS[doc.t];
    agregar('B', 'descripcion', PLANTILLAS_B[i % 4](tipo.pide(tipo.objetos[doc.o][1]), DEFENSAS[doc.d].pide), doc);
  });
  const exps = new Set(docs.map((d) => d.exp));
  for (let i = 0; i < 7; i++) {
    let e;
    do { e = `${1 + r(220)}/${2022 + r(4)}`; } while (exps.has(e));
    agregar('NA', 'expediente', PLANTILLAS_EXP[i % 4](e), null);
  }
  for (let i = 0; i < 7; i++) agregar('NA', 'nombre', PLANTILLAS_NOMBRE[i % 4](persona()), null);
  for (let i = 0; i < 6; i++) agregar('NA', 'fecha', PLANTILLAS_FECHA[i % 4](fechaNum(nuevaFecha())), null);
  AUSENTES_B.forEach((a, i) => agregar('NB', 'descripcion', PLANTILLAS_B[i % 4](a, DEFENSAS[i % 5].pide), null));
  casosCortos({ docs, r, nuevaFecha }, agregar);
  return { docs, peticiones };
}

module.exports = { preparar };
