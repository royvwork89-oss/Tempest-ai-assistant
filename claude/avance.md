Versión en curso: v3.1.1

# Avance v3.1.1 — Pendientes de Documentos persistentes por chat

## Estado

- **Versión en curso:** v3.1.1 (pendientes chicos surgidos en v3.1.0, ninguno bloqueó ese cierre).
- **Último cierre:** v3.1.0 (03/12/2026). Documentación completa en DECISIONS.md → "v3.1.0",
  ROADMAP.md → historial, `claude/contratos.md` → "DOCUMENTOS DEL CHAT (v3.1.0)" y
  ARCHITECTURE.md/FLOW.md/MODELS.md/README.md (secciones de Documentos persistentes por chat).
  Commit `b8f345a`, tag `v3.1.0` y release Latest (instalador, blockmap y latest.yml) ya publicados.
- **Siguiente paso:** decidir con cuál de los pendientes de abajo se empieza. Antes, ver "Cabos
  sueltos de la sesión del 08/12 (tests)".

## Hecho

- **Primeros tests con node:test (08/12, laptop NEXUS, Node 24.15.0):** `backend/tests/chat-docs.test.js`
  (4 tests, líneas 1 a 48) y script `"test": "node --test"` en `backend/package.json:7`. Sin commit
  (el estado de git sigue con `backend/package.json`, `backend/tests/`, `claude/avance.md`,
  `claude/pruebas.md` y `linkedin/` sin guardar).
  - Qué cubre: `isSmallTalk` ("hola" y "gracias" sí; "hola, ¿quién era Newton?" no; más una
    aserción añadida sin signos de pregunta, porque con "¿" la función sale en la primera línea);
    BM25 (`splitIntoChunks` con tamaño 100 y `rankChunks`: el fragmento con "Newton" queda primero);
    `checkNoMatchGate` con "¿Qué dice sobre las Islas Belcher?" (devuelve `words` islas y belcher);
    coincidencia parcial con "¿Qué dice sobre los muones y los volcanes?" (`findMissingWords` marca
    ausente solo "volcanes"; "muones" coincide con "muon" por la raíz; la compuerta devuelve null).
  - Texto usado: cuatro frases del texto de divulgación sobre relatividad (líneas 13, 23, 125 y 181 de
    "Relatividad ¿Por Qué el Tiempo No Transcurre Igual para Todos.txt", en
    `OneDrive\Documentos\Proyectos\Tempest\Pruebas\`), copiadas literalmente en el test. El texto
    parece ser de un canal de terceros ("Ciencia Total"): el usuario aprobó el plan con eso, pero
    quedaba la duda de publicarlas en el repo. Resuelta el 09/12 con frases propias (ver abajo).
  - Diferencias con el pedido original: (1) "Fiorelli" no aparece en ningún documento de prueba ni en
    el repo, se usó "Newton"; (2) `node --test tests/` falla en Node 24.15 (MODULE_NOT_FOUND, toma la
    carpeta como módulo), el usuario eligió `node --test` sin argumentos.
- **Frases propias en el test (09/12, laptop NEXUS):** las 4 frases copiadas se cambiaron por frases
  escritas por nosotros con las mismas palabras clave (`backend/tests/chat-docs.test.js:9-12`). Los 4
  tests no cambian. `npm test` 4 de 4.
- **`linkedin/` fuera de git y skill de publicaciones (09/12):** `.gitignore` con `/linkedin/` (anclada a
  la raíz: sin la barra también ignoraba `.claude/skills/linkedin/`). La carpeta sigue en el disco
  (13 MB, láminas del post de v3.1.0); el usuario no pidió borrarla. Skill nueva del proyecto
  `.claude/skills/linkedin/SKILL.md`: publicar o no, lista de capturas antes/después (el usuario las
  toma con `git switch --detach` a la versión anterior y vuelve a `work`), texto y láminas 1080×1350
  fuera del repo.
- **Exclusiones del instalador (09/12):** `package.json:51-55` (raíz) agrega a `build.files`
  `!backend/tests/**/*`, `!backend/logs/**/*`, `!linkedin/**/*`, `!claude/**/*` y `!.claude/**/*`.
  Motivo: el build 3.0.11 de esta laptop llevaba `backend/logs/` (5 logs de desarrollo de noviembre).
  Verificado por grep que ningún código usa esas carpetas instalado (`LOGS_DIR` apunta a `%APPDATA%`).
  JSON válido, versión sin tocar. Build de comprobación sin hacer.
- **Guardado intermedio 43c6ab7 (09/12, push a work):** se nombró por error "v3.1.1.1"; por la
  convención (última versión terminada + 4.º dígito) debió ser **v3.1.0.2**. No se corrige (haría falta
  reescribir el commit y push --force). El siguiente guardado es **v3.1.0.3**. La regla quedó aclarada
  en CLAUDE.md → "Guardado intermedio" (línea 123).
- **Guardado intermedio v3.1.0.4 (09/12, desktop, sin push):** `711d82b` guarda el intento del 03/12
  (build instalable en desktop) y la nota de CUDA, que solo existían en el disco del desktop. El pull
  de `work` dio conflicto en `claude/pruebas.md` (los dos lados agregaron intentos a v3.1.1); se
  resolvió conservando ambos, del más reciente al más antiguo. Merge `cdc6810`.
- **Regla nueva en CLAUDE.md (09/12):** línea 96, "Solo se anota el trabajo sobre el código de Tempest…".
  Antes estaba solo en la memoria local de la laptop; en el repo viaja a cualquier máquina.

| Prueba | Desktop | Laptop |
|---|---|---|
| `npm test` en `backend/` (4 tests de chatdocs) | sin probar | pasó (08/12) |
| `npm test` con frases propias | pasó (09/12, Node 24.20.0) | pasó (09/12) |
| Build sin tests/logs/linkedin/claude/.claude | sin probar | pasó (09/12, `--dir`; app sin abrir) |

## Cabos sueltos de la sesión del 08/12 (tests)

- **`fragmentTokens: 20` es artificial:** hace que un texto corto cuente como largo para la
  compuerta. No prueba el umbral real de Breeze ni de Storm.
- **Empaquetado:** `build.files` del `package.json` raíz incluye `**/*`, así que `backend/tests/` y la
  carpeta sin versionar `linkedin/` (con capturas) entrarían al próximo instalador. No se comprobó en
  un build. Se ofreció preparar las exclusiones; el usuario no respondió. Sin hacer.
- **`node --test` sin argumentos** ejecutaría cualquier `*.test.js` o `test-*.js` bajo `backend/`
  (hoy solo existe el nuevo; `uploads/` podría llegar a tener otros).
- **Relación con el pendiente 2:** en la pregunta "¿quién era Newton?" la palabra "era" cuenta como
  palabra con contenido (no está en `STOPWORDS`). El test pasa igual porque "Newton" es raro, pero
  se podría añadir un test de "era"/"fue" cuando se haga ese pendiente.
- **Timer de Toggl:** el usuario preguntó si había uno corriendo; no tengo acceso a Toggl. Si quedó
  abierto, es el de "primeros tests con node:test".
- **Siguiente paso:** el usuario decide: guardado intermedio (v3.1.1.N, solo si lo pide), las
  exclusiones del instalador, o empezar uno de los pendientes de abajo.
- **09/12:** frases propias hechas y `linkedin/` ignorada en git, con skill de publicaciones. Lo que
  queda, en orden (el usuario aprobó el orden): exclusiones del instalador (`build.files`: `backend/tests/`
  y `linkedin/`), guardado intermedio (solo si lo pide) y `npm test` en desktop.
- **09/12, más tarde:** exclusiones aplicadas (5, no 2). Queda: build `--dir` de comprobación (después
  de la captura del "antes"), guardado intermedio (solo si lo pide) y `npm test` en desktop.
- **Hallazgo sin decidir:** los instaladores ya publicados pueden llevar logs de desarrollo (3.0.11
  comprobado en `dist/win-unpacked` de esta laptop; 3.1.0 sin comprobar, quizá también `claude/`). Qué
  hacer con esos releases lo decide el usuario. También entra `test-patch/` (sin decidir).
- **Build `--dir` del 09/12 (laptop):** las 5 exclusiones funcionan. Siguen entrando, sin decidir:
  `CLAUDE.md` y los demás `.md` de la raíz, `test-patch/`, `backend/test_llava.json` y `backend/backend/`
  (carpeta duplicada, ignorada en git). La app empaquetada no se abrió.

## Pendiente

Asignados a v3.1.1 el 03/12 por el usuario (detalle completo de cada uno en DECISIONS.md →
"v3.1.0" y ROADMAP.md → "🩹 v3.1.1 — Pendientes de Documentos persistentes por chat"):

1. **Historial limitado en turnos con documentos.** Revertido en v3.1.0 (la línea "Preguntas
   anteriores..." rompía al 3B). Probar opción D (sin historial cuando hay documentos), junto
   con el punto 2.
2. **Quitar "fue" de `STOPWORDS`** (`chat-docs.retriever.js:21`) — faltan formas verbales
   comunes ("fue", "era", "fueron"). Con evidencia antes/después, probando también la compuerta.
3. **Agregar el alias del router al `debugPayload`** (`chat.controller.js`) para que quede en
   `requests-*.jsonl` — hoy solo sale en la consola (`[MODEL ROUTER]`).
4. **Nombre fijo `'Rogelio'` en el código** (`localai.service.js`, saludo de respaldo) — rompe
   la regla de `CLAUDE.md` de no poner nombres de usuario en el código.
5. **"Guarda este documento" activa la compuerta sin coincidencia** — "documento" está en
   `DOC_QUESTION_RE` y "guarda" no está en el texto largo. Hipótesis sin evaluar: no activar la
   compuerta cuando el mensaje solo trae un verbo de guardado.
6. **"Analiza estos documentos" (plural) no se reconoce como pregunta global** —
   `GLOBAL_QUESTION_RE` solo cubre el singular. Cualquier arreglo debe tocar también
   `estimateCharsForBudget` (para no reabrir el límite de presupuesto de dos documentos largos).
7. **Visión abortada con LLaVA en laptop / error de VRAM en la primera consulta tras
   reiniciar** (laptop y desktop) — patrón de poca VRAM libre justo después del arranque o tras
   usar visión. Sin cambio de código propuesto todavía.

**Sin asignar a ninguna versión** (issues de GitHub, los crea el usuario — ver DECISIONS.md y
`claude/contratos.md` para el detalle):
8. Bug: `contextFileTypes` no llega a `detect()` (`model.router/index.js`).
9. Bug de Patch Mode: el router decide con una regex en vez de `findItemNamedInMessage()`
   (`mode.router.js:235`).

**Hallazgo sin asignar a versión** (07/12, laptop, lo decide el usuario): el detector de la hora
(`getCurrentTimeAnswer`, `memory.answers.js`) busca "que hora" dentro de cualquier palabra
("aunque horas") y revisa el mensaje con el texto del adjunto incluido; en 3.0.11 respondía la hora
con el podcast adjunto. Detalle en `claude/pruebas.md` → v3.1.1.

**Observación sin investigar** (03/12, laptop): la línea `[CONFIG]` de la consola dice
`hardwareProfile: 'desktop'` aunque el servidor y el router usan `laptop`.

**Sin asignar a ninguna versión** (instalador, 03/12): la pantalla "Análisis de imágenes con IA
Opcional" del instalador (NSIS) ofrece descargar Ollama pero no menciona CUDA. Si el usuario no
tiene CUDA instalado, Ollama puede terminar corriendo visión en CPU sin que quede claro por qué es
lento. Evaluar agregar una sugerencia de instalar CUDA junto al enlace de Ollama.

## Dónde se probó

- **Build empaquetado 3.1.0, laptop (NEXUS), 07/12:** dos documentos juntos pasó (una sección por
  documento). Antes falló porque en el instalador se eligió Storm por error (no es falla de la
  app); corregido a Breeze en Configuración. Seguimientos sin adjuntar (gemela, Belcher): mismos fragmentos y resultado que
  dev en laptop; el 3B repite el error de cifras en la gemela. Detalle en `claude/pruebas.md` → v3.1.1.

- **Dev, laptop (NEXUS), 08/12:** `npm test` en `backend/`, 4 de 4.
- **Dev, laptop (NEXUS), 09/12:** `npm test` con frases propias, 4 de 4.
- **Build `--dir` 3.1.0, laptop (NEXUS), 09/12:** las 5 exclusiones del instalador funcionan; app sin abrir.
- **Dev, desktop (INDOMITA), 09/12:** `npm test` con frases propias, 4 de 4 (Node 24.20.0).

## Módulos relevantes

Ver ARCHITECTURE.md → "Documentos persistentes por chat (v3.1.0)" y `claude/contratos.md` →
"DOCUMENTOS DEL CHAT (v3.1.0)" para la arquitectura y los contratos ya cerrados de
`backend/services/chatdocs/`.

## Borrador para DECISIONS.md

Borrador sin revisar contra el código real. Al cerrar la versión se revisa y se propone como
ANTES/DESPUÉS. Los resultados de pruebas van en `claude/pruebas.md`, no aquí. Donde dice "sin
registro" no hay dato anotado.

### Primeros tests automáticos (08/12)
- **Opciones evaluadas:** script `node --test tests/` (pedido), `node --test`, o
  `node --test "tests/**/*.test.js"`.
- **Elegida:** `node --test` (decisión del usuario).
- **Descartadas:** `node --test tests/` falla en Node 24.15 con MODULE_NOT_FOUND.
- **Limitaciones:** sin argumentos ejecutaría cualquier `*.test.js` o `test-*.js` bajo `backend/`;
  `backend/tests/` entra en el instalador porque `build.files` incluye `**/*`.
- **Texto del test (09/12):** opciones: dejar las frases copiadas del texto de divulgación de terceros
  o escribir frases propias con las mismas palabras clave. Elegida: frases propias (decisión del
  usuario), para no publicar texto ajeno en el repo. Cada frase mide 95 a 110 caracteres para que
  `splitIntoChunks(TEXT, 100)` siga dando 4 fragmentos.

### Material de LinkedIn fuera del repo (09/12, decisión del usuario)
- **Opciones evaluadas:** versionar `linkedin/`, ignorarla en git o sacarla del repo.
- **Elegida:** no guardar la carpeta en git (`/linkedin/` en `.gitignore`) y guardar el método en la
  skill `.claude/skills/linkedin/`. Las capturas se rehacen al publicar: el "antes" con la versión
  anterior (`git switch --detach`) y el "después" con la actual.
- **Error resuelto:** la regla `linkedin/` sin barra inicial también ignoraba `.claude/skills/linkedin/`
  (`git check-ignore -v` lo mostró); se ancló a la raíz con `/linkedin/`.
- **Limitación:** `.gitignore` no saca la carpeta del instalador; eso lo hace `build.files`.

### Exclusiones del instalador (09/12, decisión del usuario)
- **Opciones evaluadas:** excluir solo `backend/tests/` y `linkedin/` (lo planeado) o también
  `backend/logs/`, `claude/` y `.claude/`.
- **Elegida:** las 5. `build.files` empieza con `**/*`, así que todo lo no excluido entra.
- **Error encontrado:** el build 3.0.11 llevaba `backend/logs/` con logs de desarrollo (pueden tener
  preguntas y texto de documentos de prueba). Instalada, la app usa `%APPDATA%\tempest\logs\`.
- **Limitaciones:** no corrige los instaladores ya publicados; `test-patch/` sigue entrando.

### Nombres de los perfiles de hardware en la interfaz (07/12, decisión del usuario)
- **Opciones evaluadas:** mostrar "laptop/desktop" junto a Breeze/Storm, o dejar solo Breeze/Storm.
- **Elegida:** solo Breeze y Storm, sin "laptop" ni "desktop" (decisión del usuario).
- **Contexto:** surgió al probar el build 3.1.0 en laptop, donde el perfil había quedado en Storm
  y la app pedía el 8B sin descargar.
