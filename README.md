# 🚀 Tempest AI Assistant

Tempest es un asistente local de IA construido con Node.js, Express, node-llama-cpp y frontend web. Desde v2.10.0 no requiere Docker — el motor de IA corre directamente en Node.js. Permite conversar con modelos locales, organizar chats por proyectos, mantener memoria persistente, transcribir audio a texto y analizar archivos adjuntos.

---

## 📚 Documentación del proyecto

| Archivo | Contenido |
|---------|-----------|
| `README.md` | Este archivo — visión general, características, cómo ejecutar |
| `ARCHITECTURE.md` | Componentes, estructura de carpetas, flujos internos |
| `DECISIONS.md` | Decisiones técnicas y su justificación |
| `FLOW.md` | Flujos detallados de cada función del sistema |
| `MEMORY.md` | Sistema de memoria jerárquica |
| `MODELS.md` | ⚠️ **Lectura obligatoria antes de tocar LocalAI** — configuración de modelos GGUF, problemas conocidos, qué NO cambiar |
| `ROADMAP.md` | Estado del proyecto, versiones completadas, pendientes |

---

## 🧠 Características principales

### 💬 Chat con IA local

- Comunicación con modelos vía `node-llama-cpp` — llama.cpp embebido en Node.js, sin Docker, sin proceso externo.
- Cambio dinámico de modelos — el router elige el modelo óptimo para cada tarea y lo carga automáticamente en VRAM.
- Indicador visual "Cambiando a {modelo}..." cuando el router selecciona un modelo diferente al activo.
- Interfaz tipo ChatGPT.
- **Streaming de respuesta** — el texto aparece palabra por palabra mientras el modelo genera.
- Chats independientes y agrupados por proyecto.
- Historial persistente por chat.
- **Router de modos automático** — detecta si el mensaje es `coder`, `explain` o `general` y ajusta instrucciones y tokens.

### 🤖 Router de modos

- `coder/strict` — código puro: implementaciones, endpoints, archivos.
- `coder/hybrid` — explicación breve + código.
- `coder/patch` — diff quirúrgico aplicable directo sobre el archivo real (con backup automático).
  Se activa por trigger explícito, por verbo + archivo mencionado, o (v2.19.0, "modo Proyecto")
  por relevancia semántica del mensaje contra el Context Snapshot, sin necesitar nombrar el
  archivo — ver DECISIONS.md y ARCHITECTURE.md para el detalle de las 4 vías de detección.
- `explain` — texto explicativo sin código.
- `general` — conversación normal.
- Detección automática por heurística (triggers + tipo de adjunto) y por búsqueda semántica.
- Override manual desde el frontend via `config.mode`.
- `visual` — análisis de imagen con modelo multimodal (Qwen2.5-VL desktop, LLaVA laptop).

### 🧱 Sistema de prompts por capas (v1.4.0)

El system prompt se construye dinámicamente en `backend/config/buildSystemPrompt.js` ensamblando cuatro capas:

```text
backend/config/prompts/
├── global.system.txt        ← identidad, idioma, restricciones base
├── modes/
│   ├── general.txt          ← instrucciones para conversación general
│   ├── coder.strict.txt     ← instrucciones para modo código estricto
│   ├── coder.hybrid.txt     ← instrucciones para modo código híbrido
│   └── explain.txt          ← instrucciones para modo explicación
│   ├── coder.patch.txt      ← instrucciones para modo patch
│   └── visual.txt           ← instrucciones para análisis visual
│   ├── coder.patch.txt      ← instrucciones para modo patch
│   └── visual.txt           ← instrucciones para análisis visual
└── loaders/
    ├── global.loader.js
    ├── mode.loader.js
    ├── project.loader.js
    └── prompt.builder.js
```

Cada capa se puede modificar de forma independiente sin tocar el código. Ver `ARCHITECTURE.md` para el flujo completo.

### 📎 Archivos adjuntos

- Soporte para múltiples archivos por mensaje (hasta 8, máx 10MB cada uno).
- Drag & drop sobre el chat o el área de input.
- Tipos soportados: TXT, MD, HTML, CSS, JS, TS, JSX, TSX, JSON, YAML, XML, CSV, PY, JAVA, C, CPP, H, CS, PHP, RB, GO, RS, SH, BASH, ENV, INI, TOML, SQL, PDF, DOCX, XLSX, PPTX, imágenes.
- Truncado inteligente diferenciado por tipo.
- Limpieza automática de temporales en doble capa.
- **Análisis visual con modelo multimodal** — cuando OCR da confianza < 60%, la imagen se envía automáticamente a Qwen2.5-VL (desktop) o LLaVA (laptop) para descripción detallada.

### 🧹 Sanitización de salidas del modelo

- `sanitize.js` — función pura centralizada, fuente de verdad para toda la limpieza.
- `cleanReply.js` actúa como wrapper legacy para compatibilidad.
- Airbag visual en `finalizeStreamingBubble` — capa independiente en frontend.

### 🧠 Sistema de memoria

- Memoria global de usuario (`profile.json`).
- Memoria por proyecto (`projectMemory.json`).
- Memoria individual por chat (`chatId.json` — `chatId` inmutable desde v2.11.0; `title` es el nombre visible y mutable).
- Historial limpio — los prefijos internos del modo no se guardan en `chatHistory`.
- El modelo recibe una ventana dinámica de historial calculada por presupuesto de tokens
  (`calculateMaxHistoryTokens()`), no un número fijo de mensajes — se arma de más reciente a
  más antiguo hasta llenar el presupuesto, sobre el historial ya filtrado por
  `isUsefulMessage`. Ver MEMORY.md y DECISIONS.md → v3.0.2.
- Desde v3.0.4 ese presupuesto también descuenta lo que ocupa el mensaje actual (resultados de
  búsqueda web, adjuntos), para que historial + mensaje + respuesta no superen el contexto del
  modelo. Ver DECISIONS.md → v3.0.4.

### 🎙️ Transcripción de audio

- Procesamiento con ffmpeg + whisper.cpp (`whisper-cli`), con división automática en fragmentos.
- Exportación a TXT, PDF y DOCX, como `<audio>-transcript.<ext>`, en la ubicación que elijas antes de empezar.
- Barra de avance con tiempo restante, botones para cancelar y minimizar.
- Vocabulario propio por usuario (`[vocabulario]` y `[reemplazos]`) para nombres y términos.
- La transcripción no se publica en el chat.

### 📁 Context files por proyecto

- Subida manual de archivos (PDF, DOCX, XLSX, PPTX, TXT, código) a un proyecto.
- Los archivos se guardan de forma persistente y Tempest los usa como contexto en todos los chats del proyecto.
- Toggle por archivo: **activo** (habilitado/deshabilitado) y **siempre** (incluir en cada mensaje sin importar lo que se pregunte).
- Deduplicación automática por hash SHA-256.
- Gestión desde el menú `⋯` del proyecto → "Archivos de contexto".
- Separado de los adjuntos por mensaje — los context files persisten, los adjuntos son temporales.

### 📄 Documentos persistentes por chat

- Documento adjuntado a un chat (TXT) queda guardado y se reenvía cada turno mientras esté activo — distinto del adjunto por mensaje (temporal) y del context file (por proyecto).
- Barra de chips en el frontend para ver, quitar y reactivar documentos del chat.
- Documentos largos se leen por fragmentos elegidos con BM25 (no embeddings); preguntas globales (resume, de qué trata) usan el documento completo o su principio y final.
- Aviso siempre visible de cuántos fragmentos de cuántos llegaron al modelo — nunca se recorta en silencio.
- Compuerta "sin coincidencia": si ninguna palabra con contenido de la pregunta aparece en los documentos activos, responde sin llamar al modelo.
- Alias de router propio `doc-read` (`qwen2.5-3b-q5` laptop, `llama-3.1-8b-q5` desktop).

### 🖥️ Renderizado de código

- Bloques de código estilo terminal con etiqueta de lenguaje y botón de copiar.
- Separación automática de múltiples archivos en bloques individuales.

---

## 🏗️ Arquitectura

​```text
backend/
├── config/
│   ├── buildSystemPrompt.js       ← orquestador del sistema de prompts por capas
│   ├── systemPrompt.js
│   └── prompts/
│       ├── global.system.txt      ← prompt base global
│       ├── modes/                 ← prompts por modo
│       └── loaders/               ← cargadores de cada capa
├── controllers/
│   ├── chat.controller.js
│   ├── context.controller.js
│   ├── document.controller.js
│   ├── search.controller.js
│   └── transcription.controller.js
├── routes/
│   ├── chat.routes.js
│   ├── context.routes.js
│   ├── transcription.routes.js
│   ├── auth.routes.js
│   ├── dev.routes.js
│   ├── document.routes.js
│   ├── gpu.routes.js
│   ├── metrics.routes.js
│   └── search.routes.js
├── middleware/
│   └── auth.middleware.js
├── scripts/
│   ├── migrate-projects.js        ← migración de proyectos existentes al sistema de context files
│   └── generate-embeddings.js     ← proceso standalone aislado, sin imports de Tempest, lanzado como child process al regenerar snapshot (v2.14.0)
├── services/
│   ├── attachment.service.js
│   ├── document.service.js
│   ├── patch.parser.js            ← parser agnóstico de patches: Search/Replace, unified diff, simplified diff, merge conflict
│   ├── attachment/
│   │   ├── vision.service.js      ← cliente multimodal Ollama (LLaVA / Qwen2.5-VL), interfaz reemplazable
│   │   ├── extractors/
│   │   │   ├── docx.ocr.extractor.js
│   │   │   ├── image.extractor.js
│   │   │   ├── pdf.ocr.extractor.js
│   │   │   └── pptx.extractor.js
│   │   └── ocr/
│   │       ├── ocr.service.js
│   │       ├── preprocessor.js        ← interfaz reemplazable (jimp: grayscale + normalize + upscaling)
│   │       └── rasterizers/
│   │           └── pdf.rasterizer.js  ← pdfjs-dist + @napi-rs/canvas, sin dependencias del SO (v2.11.1)
│   ├── context/
│   │   ├── context.service.js
│   │   ├── assembler.js
│   │   ├── budgeter.js
│   │   ├── snapshot.service.js
│   │   ├── linked-folder.service.js   ← NUEVO v2.17.0 — escaneo bajo demanda de carpeta vinculada por proyecto, independiente de Context Snapshot
│   │   ├── chunk.service.js           ← chunking para embeddings (v2.14.0)
│   │   ├── embed.provider.js          ← búsqueda semántica vía Ollama nomic-embed-text (v2.14.0)
│   │   ├── vector.store.js            ← almacén de vectores (v2.14.0)
│   │   └── providers/
│   │       ├── upload.provider.js
│   │       ├── snapshot.provider.js
│   │       ├── linked-folder.provider.js  ← NUEVO v2.17.0
│   │       └── fs.provider.js
│   ├── localai/
│   │   ├── llama.provider.js      ← motor node-llama-cpp: init, switchModel, generate, stream (v2.10.0)
│   │   ├── models.inventory.js    ← NUEVO v2.17.0 — verifica que los .gguf conocidos existan en disco
│   │   ├── memory.answers.js
│   │   ├── response.validator.js
│   │   └── token.profiles.js
│   ├── model.router/
│   │   ├── index.js
│   │   ├── capability.matrix.js
│   │   ├── task.detector.js
│   │   ├── profile.mapper.js
│   │   └── fallback.manager.js
│   ├── patch/
│   │   ├── apply.service.js
│   │   ├── reconcile.service.js   ← NUEVO v3.0.4 — reconcilia el bloque del modelo contra el archivo real antes de mostrar la tarjeta
│   │   ├── grounding.window.js    ← NUEVO v3.0.5 — en archivos grandes elige la función a la que apunta el pedido y le pasa al modelo solo esa parte
│   │   └── intent.resolver.js     ← NUEVO v2.19.0 — gate semántico "modo Proyecto" antes de detectMode()
│   ├── transcription/
│   │   ├── vad.detector.js        ← VAD real con ffmpeg silencedetect, interfaz reemplazable (v2.15.0)
│   │   ├── output.naming.js       ← NUEVO v3.2.0 — nombre del archivo de salida
│   │   ├── progress.js            ← NUEVO v3.2.0 — avance y tiempo restante
│   │   ├── text.cleanup.js        ← NUEVO v3.2.0 — limpieza del texto
│   │   ├── vocabulary.provider.js ← NUEVO v3.2.0 — vocabulario del usuario
│   │   └── whisper.argument.js    ← NUEVO v3.2.0 — acentos en los argumentos de whisper
│   ├── auth.service.js
│   ├── devMode.service.js
│   ├── localai.service.js         ← MODEL_FILES (mapeo modelId→archivo) + resolveModelPath, reutilizado por models.inventory.js
│   ├── memory.service.js
│   ├── mode.router.js
│   ├── transcription.service.js
│   └── search/
│       ├── search.service.js
│       ├── query.rewriter.js      ← NUEVO v3.0.4 — la consulta de búsqueda la escribe el modelo cargado, con respaldo por palabras clave
│       └── providers/
│           ├── searxng.provider.js
│           ├── tavily.provider.js
│           └── brave.provider.js
├── utils/
│   ├── cleanReply.js
│   └── sanitize.js
└── server.js

frontend/
├── modules/
│   ├── models.js
│   ├── sidebar.js
│   ├── attachments.js
│   ├── contextFiles.js
│   ├── projectConfig.js
│   ├── transcription.js
│   ├── modals.js
│   ├── chat.js
│   ├── streaming.js
│   ├── autoRename.js
│   ├── patchRenderer.js
│   ├── codeRenderer.js
│   ├── messageRenderer.js
│   ├── devPanel.js
│   ├── settings.js
│   ├── login.js
│   └── webSearch.js
├── styles/
│   ├── base.css
│   ├── layout.css
│   ├── sidebar.css
│   ├── chat.css
│   ├── modals.css
│   ├── components.css
│   ├── diff.css
│   ├── devpanel.css
│   ├── settings.css
│   └── login.css
├── app.js
├── api.js
├── chatState.js
├── ui.js
├── settings.html
└── index.html

shell/                              ← Electron (v2.8.0 → v2.17.0)
├── main.js                         ← require() directo del backend, createSplashWindow +
│                                      waitForModelReady + BrowserWindow principal
├── preload.js                      ← contextBridge mínimo
└── splash.html                     ← NUEVO v2.17.0 — ventana de carga con progreso real

models-localai/
├── hermes-q4.yaml         ← desktop, modelo rápido
├── hermes-q5.yaml         ← desktop, equilibrado
├── phi-3-mini-q4.yaml     ← desktop, descartado para títulos (template incompatible)
├── llama-3.1-8b-q5.yaml   ← desktop, general
├── qwen2.5-7b-q5.yaml     ← desktop, razonamiento
├── gemma-2-9b-q4.yaml     ← desktop, análisis
├── deepseek-coder-6.7b-q6.yaml ← desktop, código rápido
├── qwen-coder-14b-q4.yaml ← desktop, código complejo
├── qwen2_5-vl-7b-q4.yaml  ← desktop, modelo visual
├── llama-3.2-3b-q4.yaml   ← laptop, rápido (título)
├── llama-3.2-3b-q8.yaml   ← laptop, inteligente
├── qwen2.5-3b-q4.yaml     ← laptop, rápido
├── qwen2.5-3b-q5.yaml     ← laptop, moderado
├── qwen2.5-coder-3b-q8.yaml ← laptop, código y patch
└── llava.yaml             ← laptop, modelo visual
​```

---

## 🧾 Endpoints principales

```text
POST /chat
GET  /chat/history
GET  /chats
POST /chat/create
POST /chat/delete
POST /chat/rename
POST /chat/export        # genera un .md legible del chat en OUTPUTS_DIR/chat-exports/<chatId>/
POST /chat/import        # restaura un chat desde el .md exportado (body JSON: { markdown, projectId })
GET  /projects
POST /project/create
POST /project/delete
POST /project/rename
POST /project/export      # respalda el proyecto entero: .tempestproj + un .md legible por chat
POST /project/import      # restaura un proyecto desde un .tempestproj (body JSON: { data })
POST /title/generate
POST /transcribe          # responde con avance por SSE
GET    /transcribe/vocabulary
PUT    /transcribe/vocabulary
DELETE /transcribe/vocabulary
GET    /project/:projectId/context/items
POST   /project/:projectId/context/upload
PATCH  /project/:projectId/context/item/:id
DELETE /project/:projectId/context/item/:id
GET    /project/:projectId/settings
PATCH  /project/:projectId/settings
POST   /project/:projectId/context/snapshot
GET    /project/:projectId/context/snapshot/status
POST   /project/:projectId/patch/apply
GET  /hardware-profile
GET  /gpu/stats
GET  /localai/metrics
GET    /search/config
PATCH  /search/config
POST   /search/test
```

---

## ⚙️ Tecnologías utilizadas

- Node.js + Express
- llama.cpp (node-llama-cpp, incluido) + modelos GGUF (Hermes-3 Q4/Q5/Q6, LLaMA 3.1 8B Q5, Qwen2.5 7B Q5, Gemma 2 9B Q4, DeepSeek Coder 6.7B Q6, Qwen Coder 14B Q4, Qwen2.5-VL-7B-Q4 para desktop, Llama 3.2 3B / Qwen2.5 3B / LLaVA 1.6 para laptop)
- Motores opcionales desde Configuración → Modelos → Motores: Ollama, LocalAI 5.2.0 (CPU en Windows) y Python (Imagen, Qwen3-VL 2B)
- GPU: RTX 4070 (desktop) con `gpu-layers: 99`
- whisper.cpp (whisper-cli.exe) para transcripción
- ffmpeg para procesamiento de audio
- JavaScript vanilla en frontend
- pdf2json, mammoth, xlsx, unzipper para extracción de documentos
- PDFKit, docx para exportación
- SSE (Server-Sent Events) para streaming

---

## 🚀 Cómo ejecutar el proyecto

### 1. Instalar dependencias

```bash
cd backend
npm install
```

### 2. Motores opcionales (no requeridos)

Tempest ya incluye llama.cpp y no necesita Docker. Los motores opcionales se instalan desde Configuración → Modelos → Motores (solo administrador): LocalAI (descargable; en Windows corre en CPU), Python (para Imagen, unos 6,3 GB) y Ollama (instalador propio).

### 3. Ejecutar backend

```bash
cd backend
node server.js
```

### 4. Abrir frontend
http://localhost:3005

### Alternativa: modo escritorio (Electron, v2.11.0 → v2.17.0)

En lugar de los pasos 1-4 (ya no requiere correr el backend ni Docker/LocalAI por separado):

​```bash
cd <raíz del proyecto>
npm install   # solo la primera vez — instala electron y electron-builder
npm start     # carga el backend en el mismo proceso y abre la ventana de Tempest
​```

Desde v2.11.0, `server.js` corre dentro del propio proceso de Electron (sin `spawn`/proceso hijo) y el frontend se carga directo del disco (`loadFile`), sin depender de que Express esté levantado para mostrar la interfaz. Desde v2.17.0, al arrancar se muestra primero una ventana de splash con el progreso real de carga del modelo en VRAM — la ventana principal recién se abre cuando el modelo está listo. Desde v2.18.0, si falta el modelo de chat default o Whisper `large-v3`, el splash también los descarga automáticamente antes de continuar (ver MODELS.md); el resto de los modelos se descarga a mano desde Configuración → Modelos.

---

## ⚠️ Requisitos

- Node.js v18+
- ffmpeg instalado y en PATH
- GPU NVIDIA con drivers actualizados (para desktop)
- Modelos GGUF en la carpeta `modelos` — el modelo de chat default y Whisper `large-v3` se descargan solos en el primer arranque si faltan (v2.18.0); el resto se baja desde Configuración → Modelos

---

## ⚠️ Antes de modificar LocalAI

Leer `MODELS.md` primero. Contiene los problemas conocidos con Hermes-3 Q4 y lo que NO se debe cambiar. Ignorar este documento causará regresiones que tomaron muchas horas resolver.

---

## 🧠 Estado del proyecto

Versión actual: **v4.1.0**

Tempest cuenta con:

- ✅ **Generar imagen y Crear video (v4.1.0)** — dos funciones con su bloque en los perfiles y su
  motor Python. Imagen: Stable Diffusion 1.5 en Breeze; video: Wan 2.1 1.3B en Breeze. Storm trae
  Z-Image Turbo y Wan 2.2 TI2V-5B como recomendados. Se piden con una frase («crea una imagen
  de…») o con los botones del menú «+», que activan un modo con etiqueta y siempre se pueden
  pulsar: si la función está apagada o sin modelo, Tempest avisa y no inventa. El tamaño, los
  pasos y los fotogramas salen del perfil activo, no del prompt. Probado en laptop, desarrollo.
  Sin probar: escritorio, instalador y cliente contra servidor viejo.
- ✅ **Sonido para video (v4.1.0)** — MMAudio genera el sonido del video. En la laptop es una
  descarga opcional (unos 10,7 GB) y exige un perfil clonado con la función activa; si está
  apagada, falta el modelo o no cabe en memoria, el video sale mudo y Tempest lo avisa. Licencia
  CC BY-NC 4.0 (solo uso no comercial). Probado en laptop: el aviso de sonido apagado. Sin
  probar: video con audio.
- ✅ **Ubicación propia por modelo (v4.1.0)** — cada modelo de datos puede tener su carpeta; el
  cuadro de «Descargar» muestra la ruta, el espacio libre y el necesario. No se mueven archivos
  y se rechazan las rutas de red. Whisper y los programas no se pueden mover. Sin probar en
  pantalla.
- ✅ **Comparar documentos del chat (v4.1.0)** — la comparación se hace en dos pasos (un resumen
  por documento y luego la comparación), con un máximo de 3 documentos por consulta. Probado en
  desarrollo, sin la ventana de Electron.
- ✅ **Descargas más claras (v4.1.0)** — aviso cuando una descarga se queda sin avance, refresco
  del panel de Modelos al reabrir Configuración y Whisper siempre en la carpeta de fábrica.
- ✅ **Motor Python para imágenes (v4.0.1)** — Imagen puede analizarse con Qwen3-VL 2B en un motor
  Python, sin Ollama; se instala desde Configuración → Motores (unos 6,3 GB, solo administrador).
  Si el análisis falla, Tempest avisa y no inventa el contenido. Probado en laptop. Sin probar:
  Instalar, Cancelar y Quitar desde la app, modo paralelo y desktop.
- ✅ **Perfiles más claros (v4.0.1)** — cada función de un perfil propio tiene su motor, los
  parámetros se llenan al poner el primer modelo, las funciones sin modelo descargado salen
  apagadas en los recomendados, los recomendados de otro equipo se ocultan (con interruptor),
  botón Eliminar en la lista, y las pestañas Modelos y Motores solo para administrador. Probado en
  laptop, versión instalada.
- ✅ **Documentos del chat más fiables (v4.0.1)** — corregido el troceo que perdía texto en
  documentos sin líneas en blanco, y reconocimiento de «analiza estos documentos» y «guarda este
  documento». Nuevo `npm run probar` con 11 pruebas contra la app abierta. Ver DECISIONS.md →
  "v4.0.1"
- ✅ **Perfiles de modelo (v4.0.0)** — cada función (General, Código rápido, Código pesado,
  Parche, Explicación, Documentos, Imagen) tiene su modelo, sus parámetros y sus disparadores a la
  vista. Perfiles recomendados Breeze y Storm (bloqueados, con funciones que se pueden apagar),
  clonar, exportar, importar, modelos GGUF propios, semáforo de VRAM y permisos por usuario.
- ✅ **Varios motores (v4.0.0)** — llama.cpp incluido; Ollama como motor de chat y de imagen;
  LocalAI 5.2.0 descargable desde la app (en Windows corre en CPU). NVIDIA NeMo Speech como
  proveedor de voz experimental, sin probar con el binario real.
- ✅ **Servidor y cliente (v4.0.0)** — un equipo puede servir a otros de la red, por turnos sobre
  una sola GPU. **La conexión no va cifrada:** solo para redes de confianza. Probado en un solo
  equipo.
- ✅ **Idioma de respuesta (v4.0.0)** — español o inglés, por usuario y por proyecto.
- Probado en laptop (RTX 4050). Sin probar: desktop (RTX 4070), segundo equipo en red y modelos de
  visión distintos de LLaVA. Ver DECISIONS.md → "v4.0.0"
- ✅ **Transcriptor con destino, avance y vocabulario (v3.2.0)** — eliges dónde guardar antes de
  empezar, ves el avance y el tiempo restante, puedes cancelar y cargar tu propio vocabulario. El
  nombre propuesto no pisa archivos anteriores. Probado en laptop, versión de desarrollo. Sin
  probar: cancelar y abrir ubicación en la app, desktop y versión instalada. Ver DECISIONS.md
- ✅ **Documentos persistentes por chat (v3.1.0)** — un documento adjuntado a un chat (TXT por
  ahora) queda guardado y se reenvía en cada turno mientras esté activo, distinto del adjunto por
  mensaje (temporal) y del context file (por proyecto). Barra de chips para ver, quitar y
  reactivar. Documentos largos se leen por fragmentos elegidos con BM25 en vez de mandar todo el
  texto; preguntas globales (resume, de qué trata) usan el documento completo o su principio y
  final. El encabezado y la interfaz siempre dicen cuántos fragmentos de cuántos llegaron — nunca
  se recorta en silencio. Si ninguna palabra con contenido de la pregunta aparece en los
  documentos activos, Tempest responde sin llamar al modelo. Alias de router propio `doc-read`
  (`qwen2.5-3b-q5` en laptop, `llama-3.1-8b-q5` en desktop). **Limitación conocida:** dos
  documentos largos adjuntados juntos pueden quedar fuera del presupuesto si, ya repartido entre
  los dos, su tamaño combinado sigue sin alcanzar. Probado en laptop y desktop. Ver DECISIONS.md
- ✅ **Avisa cuando el archivo adjunto no llegó completo (v3.0.11)** — un documento largo se
  recorta antes de llegar al modelo y se le quita la parte del medio. Hasta ahora nada lo decía,
  así que una respuesta basada en una fracción del archivo se leía igual que una completa. Ahora
  aparece, arriba de la respuesta, cuántos caracteres llegaron de cuántos, y que el adjunto vale
  solo para ese mensaje. Además: el nombre del archivo conserva los acentos, se pueden pegar
  archivos e imágenes con Ctrl+V, y la pantalla de carga dejó de advertir por modelos que el
  perfil activo no usa. Probado en laptop, versión de desarrollo. Ver DECISIONS.md
- ✅ **El panel de Archivos de contexto avisa cuando la carpeta ya no existe (v3.0.10)** — si la
  carpeta vinculada del proyecto se borró, se movió o cambió de letra de disco, "Escanear
  carpeta" deja visible en rojo el motivo en las filas Código y Documentos. Antes el aviso se
  borraba al instante y el panel mostraba el escaneo viejo como si siguiera vigente. Probado en
  laptop, versión de desarrollo; sin probar en desktop ni en la versión instalable. Ver
  DECISIONS.md
- ✅ **Búsqueda por significado que se puede ver y no se rompe en silencio (v3.0.9)** — los
  embeddings del proyecto (lo que permite pedir un cambio sin nombrar el archivo) dejaron de
  generarse porque el modelo `nomic-embed` no estaba en la carpeta de modelos, y nadie avisaba.
  Ahora el modelo está en el catálogo (se descarga solo), si la generación falla no se pierden
  los anteriores, hay hasta 3 reintentos, el error queda en el log y la ventana de contexto
  del proyecto muestra el estado. Además, si el buscador duda entre dos archivos, ya no edita
  ninguno al azar. Probado en desktop y, en parte, en laptop (arranque, descarga del modelo y escaneo), versión de desarrollo. Ver
  DECISIONS.md
- ✅ **Patch Mode reconoce el archivo por su nombre completo (v3.0.8)** — antes bastaba con que
  una palabra contuviera el nombre de un archivo: "agrega un index a la tabla" activaba Patch
  Mode sobre `index.js`. Ahora el nombre tiene que aparecer como palabra completa, y los nombres
  simples como `index` o `db` necesitan la extensión. Probado en desktop, versión de
  desarrollo; sin probar en laptop. Ver DECISIONS.md
- ✅ **Tarjeta de Patch Mode con solo el cambio (v3.0.7)** — antes, cuando el modelo copiaba
  casi todo el archivo en el bloque, la tarjeta pintaba el archivo entero en rojo y luego en
  verde, y había que buscar a ojo qué cambiaba. Ahora marca solo las líneas que cambian, con un
  par de líneas de contexto y "⋯ N líneas sin cambios" para el resto. Además, si el modelo
  responde con saltos de línea de Windows, el backend los corrige antes de mostrar la tarjeta,
  que antes no se dibujaba en ese caso. Probado en desktop, versión de desarrollo; sin probar en
  laptop. Ver DECISIONS.md
- ✅ **Patch Mode con más verbos (v3.0.6)** — "cambia", "quita", "elimina", "borra" y
  "reemplaza" (y formas como "quítale" o "cámbiale") junto con el nombre de un archivo del
  proyecto ya activan Patch Mode. "agrega", "añade" e "inserta" lo activan solo si el archivo
  nombrado existe en el proyecto: "agrega un archivo helpers.js" sigue respondiendo con código
  normal. Probado en desktop, versión de desarrollo; sin probar en laptop. Ver DECISIONS.md
- ✅ **Patch Mode en archivos grandes (v3.0.5)** — antes, en un archivo de más de 2000
  caracteres el modelo solo veía el principio y la comparación contra el archivo real no
  corría. Ahora Tempest busca la función a la que apunta el pedido ("la función que crea
  tareas") y le pasa al modelo solo esa función (`grounding.window.js`); la respuesta se
  compara contra esa parte y la tarjeta se arma con líneas del disco. Si el modelo olvida la
  línea `Archivo:`, se agrega sola. Además se eliminó el último camino de `apply.service.js`
  que ubicaba el bloque por aproximación (el "ancla de 5 líneas"): coincidencia exacta o
  rechazo. Probado en desktop, versión de desarrollo; ver limitaciones conocidas abajo. Ver
  DECISIONS.md
- ✅ **Patch Mode confiable con modelos chicos (v3.0.4)** — los modelos locales suelen devolver
  el archivo con el cambio ya hecho en vez de un "antes y después". Ahora Tempest compara esa
  respuesta contra el archivo real, arma el bloque SEARCH/REPLACE con líneas del disco, simula
  su aplicación y recién entonces muestra la tarjeta (`reconcile.service.js`). Además,
  `apply.service.js` solo acepta fragmentos que coincidan en líneas completas — si no, rechaza
  en vez de adivinar — y se corrigió un salto de línea duplicado en archivos con saltos de
  Windows. El límite de 2000 caracteres de esta versión se levantó en parte en v3.0.5 (punto
  anterior); ver limitaciones conocidas abajo. Ver DECISIONS.md
- ✅ **Búsqueda web con contexto del chat (v3.0.4)** — una pregunta de seguimiento ("dame su
  nombre completo") ya busca lo que el usuario quiere decir: el modelo cargado escribe la
  consulta a partir de los mensajes anteriores del usuario, con respaldo por palabras clave.
  Un resultado por sitio (hasta 5), más texto por resultado en desktop (800 caracteres; 400 en
  laptop) y presupuesto de historial que descuenta lo que ocupan los resultados. Ver
  DECISIONS.md
- ✅ **Interfaz (v3.0.4)** — pantalla de bienvenida al seleccionar un proyecto (antes quedaba
  en blanco) y botón "Eliminar seleccionados" en rojo
- ✅ **Fix: Patch Mode podía corromper el archivo o dejarlo sin aplicar en silencio ante
  ciertos patches (v3.0.3)** — dos bugs reales en `apply.service.js`: un atajo que escribía una
  respuesta incompleta del modelo como si fuera el archivo entero cuando el SEARCH cubría más
  del 80% del archivo (eliminado), y un matching por `indexOf()` que podía encontrar el SEARCH
  dentro de un comentario en vez de la línea de código real, duplicando declaraciones (corregido
  con `findLineAlignedIndex()`, que descarta coincidencias que no empiezan al margen de la
  línea). Además, intento de afinar el prompt de Patch Mode para el caso "modificar una línea
  existente" — sin confirmar todavía si ayuda, ver limitaciones conocidas abajo y
  `ROADMAP.md` → "🩹 Patch Mode — pendientes". Ver DECISIONS.md
- ✅ **Diagnóstico de presupuesto de historial conversacional en los logs (v3.0.2)** — campos
  `historyMaxTokens`, `historyTokensUsed`, `historyMessagesIncluded`, `historyMessagesTotal` y
  `systemPromptTokens` expuestos en el evento SSE `[DEBUG]` y persistidos en `requests-*.jsonl`;
  el Dev Panel no renderiza estos campos todavía (backend puro, sin UI — ver DECISIONS.md);
  permite ver en vivo cuánto contexto real le queda al historial después de restar system
  prompt y respuesta reservada, y confirmar el recorte cuando supera el cap. Ver DECISIONS.md
- ✅ **Fix: transcripción de audio rota en instalaciones limpias (v3.0.1)** — `ffmpeg-bin/`
  (`ffmpeg.exe` + `ffprobe.exe`) está en `.gitignore` desde siempre; un fix anterior lo había
  copiado a mano al disco de una máquina puntual, pero eso no sobrevivió a un formateo de PC —
  al clonar el proyecto de nuevo la carpeta volvía a no existir y la transcripción moría con
  `ENOENT` antes de tocar Whisper. Ahora se descarga solo, como el resto del catálogo (panel
  Configuración → Modelos, verificado por sha256), y el chequeo de inventario exige `ffmpeg.exe`
  Y `ffprobe.exe` juntos — uno solo ya no cuenta como "instalado". Ver DECISIONS.md
- ✅ **Corrector ortográfico nativo en el input del chat (v2.19.1)** — `spellcheck: true`
  (Chromium, sin librería externa) subraya en rojo las palabras mal escritas; menú contextual
  propio (`webContents.on('context-menu', ...)`, Electron no lo arma solo) muestra las
  sugerencias de `params.dictionarySuggestions` y corrige solo la palabra elegida
  (`replaceMisspelling()`) — nunca autocorrección forzada; incluye "Agregar al diccionario" y
  cortar/copiar/pegar
- ✅ **Patch Mode inteligente + "modo Proyecto" (v2.19.0)** — Patch Mode se activa
  automáticamente sin frase mágica: por verbo de modificación + archivo mencionado
  (`corrige`, `arregla`, `modifica`...), o por relevancia semántica del mensaje contra los
  embeddings del snapshot ("modo Proyecto" — ni siquiera hace falta nombrar el archivo);
  salvaguarda automática ante `InsufficientMemoryError` con reintento de contexto reducido sin
  recargar el modelo; resolución de archivo por búsqueda semántica en vez de fallback ciego al
  primer archivo del snapshot; fix del botón "Aplicar" que nunca funcionaba en Electron (sin
  `BASE_URL` ni JWT); fix del chat placeholder `'default'` que nunca se promovía a un chat real
  dentro de un proyecto. Ver DECISIONS.md para el detalle completo
- ✅ **Instalador real + descarga de modelos + auto-actualizaciones (v2.18.0)** — instalador NSIS (`oneClick`, per-user, sin admin) listo para distribuir al público general; el modelo de chat default (`hermes-q4`) y Whisper `large-v3` se descargan solos en el primer arranque si faltan (checksum sha256 verificado), con splash mostrando progreso real; panel Configuración → Modelos para bajar el resto del catálogo a mano (barra de progreso, cola con máx. 2 descargas simultáneas, "Descargar todos", "Abrir carpeta"); todos los datos escribibles (uploads, data, outputs, logs, modelos) viven en `app.getPath('userData')` — la app funciona sin importar dónde se instale; revisión de actualizaciones 100% manual desde Configuración → Preferencias (`electron-updater` contra GitHub Releases, sin token — repo público), con spinner y modal de confirmación antes de descargar nada. Ver DECISIONS.md para el detalle completo
- ✅ **Perfiles de búsqueda con aislamiento real de credenciales (v2.18.0)** — cada perfil (incluido Perfil Global) y cada usuario "sin perfil" tiene su propia configuración de providers/API keys, 100% independiente; panel Servicios permite crear/eliminar perfiles y reasignar usuarios; un usuario con perfil asignado solo ve una referencia de solo lectura; "Probar conexión" nunca escala por cantidad de usuarios vinculados a un perfil; panel Servicios/Usuarios se refresca al entrar a la pestaña, sin necesitar reiniciar la app. Ver DECISIONS.md para el detalle completo
- ✅ **App de escritorio (Electron Fase 1)** — shell nativo con `shell/main.js`, backend como proceso hijo, Docker/LocalAI sin cambios
- ✅ **App de escritorio real (Electron, v2.11.0)** — backend corre en el main process de Electron (sin proceso hijo), frontend cargado via `loadFile` (sin depender de Express); `BASE_URL` en 7 módulos frontend para que las llamadas API sigan resolviendo correctamente
- ✅ **Splash screen de carga de modelos + chequeo de inventario (v2.17.0)** — ventana de carga con progreso real de VRAM (`onLoadProgress` de node-llama-cpp), diálogo nativo de error si el modelo falla en vez de colgarse, y verificación no bloqueante de que los `.gguf` conocidos existan en disco (`/health.modelsInventory`)
- ✅ **Carpeta vinculada por proyecto (v2.17.0)** — escaneo bajo demanda de una carpeta arbitraria del disco por proyecto (`linked-folder.service.js`), independiente de Context Snapshot (que sigue atado a Patch Mode); indexa PDF/DOCX/PPTX/imágenes además de texto/código reusando el pipeline de extracción y OCR de adjuntos; manifest + contenido cacheado por archivo con diffing por `mtimeMs`/`sizeBytes`; badge "carpeta" propio en Lista de archivos
- ✅ **Fixes de Carpeta del proyecto (v2.17.1)** — el input de ruta ya no comparte valor entre proyectos distintos (se limpiaba al abrir el modal), el selector nativo de carpetas ahora abre en la última ruta de ese campo (`defaultPath`) en vez de recordar una ruta global entre proyectos, `maxFileSize` de la carpeta vinculada subido de 5MB a 100MB para no excluir libros/PDFs grandes, y el log de escaneo truncado ahora reporta la causa real (tamaño / cantidad / límite de recorrido)
- ✅ **Botón detener respuesta** — aborta el stream conservando el texto parcial; UI bloqueada durante la generación para proteger el historial
- ✅ **Historial completo por chat** — la respuesta del asistente se persiste al terminar el stream; cambiar de chat ya no la pierde
- ✅ **Modo Desarrollador (Dev Panel)** — telemetría interna (modelo, modo, tokens estimados, duración, finish reason) visible solo para perfil admin
- ✅ **Renombrado paralelo de chats** — el título se genera al mismo tiempo que la respuesta, no después
- ✅ **Modal de configuración (⚙)** — toggle de debug sin reiniciar el servidor, extensible para futuras opciones
- ✅ **Autenticación JWT** — login real con usuario/contraseña, bcrypt, sliding expiration de 2h
- ✅ **Gestión de usuarios** — crear, listar y eliminar usuarios desde el modal de configuración ⚙, solo visible para admins. Separación HTML en `settings.html`
- ✅ **Cambiar contraseña y rol** — cada usuario cambia su propia contraseña; admin cambia contraseña y rol de cualquier usuario. Revocación inmediata de tokens al cambiar rol
- ✅ **Indicador visual OCR** — badge ⚠ preventivo en adjuntos que requieren OCR, badge rojo en mensajes con error de extracción real
- ✅ **Label de modelo con tipo** — el header muestra el tipo del modelo activo: `[general]`, `[visual]`, `[código]`, `[razonamiento]`, `[análisis]`
- ✅ **Profiling GPU** — sección GPU en Dev Panel con temperatura, VRAM y utilización en tiempo real (polling cada 5s via nvidia-smi)
- ✅ **Métricas LocalAI** — tokens acumulados por modelo desde endpoint Prometheus de LocalAI
- ✅ Chat local funcional con memoria por usuario/proyecto/chat
- ✅ **Streaming de respuesta** — texto aparece palabra por palabra
- ✅ **Router de modos automático** — `coder/strict`, `coder/hybrid`, `explain`, `general`
- ✅ **Sistema de prompts por capas** — global + modo + proyecto, modificables sin tocar código
- ✅ **GPU activa** — RTX 4070 con `gpu-layers: 99`
- ✅ **Estabilización del modelo** — mirostat, temperature correcta, detector de loops, startup buffer
- ✅ **Adjuntos PPTX** — extractor modular con notas del presentador, tablas y tolerancia a fallos
- ✅ **sanitize.js** — capa centralizada de post-procesado de salidas del modelo
- ✅ **Historial limpio** — prefijos internos no se guardan en memoria
- ✅ **Airbag visual** en frontend — capa independiente de limpieza antes de renderizar
- ✅ Sidebar con proyectos y chats
- ✅ Modal propio para renombrar con validación inline
- ✅ Eliminar chats y proyectos con modal de confirmación
- ✅ Generación automática de títulos de chat
- ✅ Transcripción de audio con exportación TXT/PDF/DOCX
- ✅ Renderizado de bloques de código estilo terminal
- ✅ Separación automática de múltiples archivos en bloques individuales
- ✅ Botones de acción por mensaje con íconos SVG
- ✅ Adjuntos funcionales: PDF, DOCX, XLSX, PPTX, TXT, código, imágenes
- ✅ Manejo de errores visual — toast de sistema + burbuja de error en chat
- ✅ **Context files por proyecto** — subida manual, gestión UI, inyección automática en prompt
- ✅ **projectSettings.json** — configuración por proyecto (reglas de contexto, prompts)
- ✅ **Migración automática** de proyectos existentes al nuevo sistema de context files
- ✅ **Router inteligente de modelos** — selección automática por tarea, perfil y hardware
- ✅ **Patch Mode visual** — detección automática, parser agnóstico (Search/Replace + unified diff + merge conflict), renderizado diff rojo/verde
- ✅ **Context Snapshot** — índice incremental del repo por proyecto, hash+mtime, refresh desde UI
- ✅ **Patch Mode funcional** — apply real sobre archivos con backup automático y confirmación visual
- ✅ **Eliminación múltiple de chats por proyecto** — selección aislada por proyecto desde menú ⋯
- ✅ **Configuración inicial al crear proyecto** — modal se abre automáticamente con selectores de modelo y modo
- ✅ **Configuración persistente por proyecto** — `defaultModel` y `defaultMode` por proyecto, override suave en el controller, reflejo visual en el header
- ✅ **Router inteligente por tipo de contexto** — distingue proyectos de código vs documentos, evita elegir modelos de código para proyectos con .docx/.pdf
- ✅ **Label de modelo automático en tiempo real** — muestra el modelo elegido por el router al inicio del stream
- ✅ **Toggle de Context Snapshot** — activar/desactivar sin borrar el snapshot
- ✅ **Explorador de carpetas para snapshot root** — autocompletado via backend, navegación por directorios
- ✅ **Drag & drop en context files** — arrastrar archivos directamente al modal del proyecto
- ✅ **Modularización frontend** — `contextFiles.js`, `projectConfig.js`, `transcription.js`, `modals.js`, `chat.js`, `streaming.js`, `autoRename.js`, `patchRenderer.js`, `codeRenderer.js`, `messageRenderer.js` separados como módulos independientes
- ✅ **Patch Mode grounding fix** — archivo relevante del snapshot inyectado en el mensaje del usuario, context files omitidos en patch mode, parser y renderer extendidos para formato `SEARCH:/REPLACE:`
- ✅ **OCR de imágenes** — extracción de texto con Tesseract.js, preprocesado con jimp, cache SHA-1
- ✅ **OCR PDF escaneado** — rasterización con `pdfjs-dist` + `@napi-rs/canvas` (sin dependencias del SO, v2.11.x), OCR página por página
- ✅ **OCR DOCX con imágenes embebidas** — extracción de word/media/*, combinación con mammoth
- ✅ **Análisis visual con Qwen2.5-VL-7B** — fallback automático cuando OCR es insuficiente, `vision.service.js` como interfaz reemplazable
- ✅ **Docker `master-gpu-nvidia-cuda-12`** — volumen persistente para backends, sin re-descargas en reinicio
- ✅ **Perfil laptop con LLaVA** — análisis visual con LLaVA 1.6 en RTX 4050, `qwen2.5-coder-3b-q8` para código, `HARDWARE_PROFILE` propagado via `process.env`
- ✅ **`getVisionModel()`** — selección dinámica de modelo visual según `HARDWARE_PROFILE`, sin hardcodear por máquina
- ✅ **`/hardware-profile` endpoint** — el frontend detecta automáticamente el perfil de hardware al arrancar, sin necesidad de cambiar `models.js`
- ✅ **`initHardwareProfile()`** — `models.js` inicializa `HARDWARE_PROFILE` consultando el backend, solo se toca `chat.controller.js` al cambiar de máquina
- ✅ **Renombrado asíncrono con timeout** — `tryAutoRename` corre en segundo plano con timeout de 30s, el usuario puede seguir usando Tempest mientras se renombra
- ✅ **`getVisionParams()`** — parámetros de visión separados por perfil: laptop usa `max_tokens:512, repeat_penalty:2.0`; desktop usa `max_tokens:1024, repeat_penalty:1.8`
- ✅ **`skipContextFiles` en modo visual** — context files omitidos en modo visual para evitar saturar LocalAI con payload demasiado grande
- ✅ **Limpieza de modelos laptop** — eliminados GGUFs y YAMLs de desktop de la laptop, tiempo de arranque Docker reducido de ~20min a ~8min
- ✅ **Endpoint `/hardware-profile`** — sincronización automática de perfil entre backend y frontend
- ✅ **`initHardwareProfile()`** — `models.js` detecta perfil al arrancar sin tocar código
- ✅ **Renombrado asíncrono con timeout 30s** — UI no bloqueada durante generación de título
- ✅ **`getVisionParams()` por perfil** — laptop usa parámetros anti-loop, desktop usa tokens extendidos
- ✅ **`skipContextFiles` en modo visual** — evita saturar LocalAI con context files + imagen
- ✅ **Limpieza de modelos laptop** — GGUFs y YAMLs de desktop eliminados, arranque ~8min
- ✅ **`.gitignore` con YAMLs de desktop** — no se propagan eliminaciones entre máquinas
- ✅ **Streaming visual** — descripción de imagen aparece palabra por palabra en lugar de todo de golpe
- ✅ **Timeout de renombrado por perfil** — 30s en laptop, 60s en desktop
- ✅ **Búsqueda web con SearXNG + Tavily** — botón 🌐 en el chat, SearXNG (local/Docker, sin límites) + Tavily (IA-optimized, 1,000/mes gratis), configuración por roles (admin configura URL/keys, usuario elige provider), anti prompt-injection, rate limiting
- ✅ **Permisos de búsqueda por usuario/perfil (v2.9.0)** — panel Settings rediseñado (navegación lateral), permisos individuales por usuario, Perfil Global para grupos, `searchEnabled` por usuario, selector de provider solo visible con múltiples opciones disponibles
- ✅ **Pipeline visual + búsqueda web** — cuando hay imagen + 🌐 activo, la descripción del modelo visual se usa como query de búsqueda; segundo pase con modelo de texto identifica juegos, lugares y productos
- ✅ **Privacidad por usuario** — cada usuario tiene sus propios chats, proyectos, context files y memoria. `data/users/{userId}/` aislado por JWT. Un usuario nunca ve datos de otro
---

## ⚠️ Limitaciones conocidas

Documentadas a propósito: son límites reales de la versión actual, no defectos ocultos.

### Patch Mode — fiabilidad del formato

Generar un cambio de código exige que el modelo **reproduzca texto del archivo carácter por
carácter** dentro de un bloque `SEARCH/REPLACE`. Eso es de las tareas más difíciles para un
modelo chico: no razonar, sino copiar sin equivocarse.

Con `deepseek-coder-6.7b` corriendo en local, las pruebas manuales preliminares muestran
fallos repetidos en algunos pedidos. Aún no existe una batería de pruebas suficientemente amplia
para publicar una tasa de acierto fiable. Los fallos observados son de formato, no siempre de
comprensión: el modelo puede entender qué hay que cambiar, pero devolver el bloque con marcadores
distintos a los esperados, o alterar el texto que debía copiar literal (por ejemplo, cambiar
comillas invertidas por simples en un *template literal*).

**Cuando detecta un fallo antes de escribir, no modifica el archivo.** Tempest valida que el
fragmento buscado exista literalmente en el archivo antes de escribir. Si no coincide:

- no modifica el archivo,
- muestra qué fragmento buscó y por qué no lo encontró,
- deja el botón marcado como "no se aplicó".

Cuando sí aplica un cambio, guarda una copia de seguridad previa en
`<datos>/projects/<proyecto>/backups/`.

**Corregido en v3.0.3:** dos causas de corrupción silenciosa en el matching interno —
una respuesta incompleta del modelo podía escribirse igual como archivo completo cuando el
fragmento buscado cubría la mayor parte del archivo, y el buscador de coincidencias podía
encontrar el fragmento dentro de un comentario en vez de la línea de código real, duplicando
declaraciones. Ninguna de las dos pasaba la validación silenciosamente — Tempest ya detectaba el
resultado inválido y no escribía — pero ambas causas de fondo están corregidas ahora. Ver
DECISIONS.md.

**Sigue sin confirmarse:** un ajuste al prompt para el caso "modificar una línea que ya existe"
(en vez de solo insertar una línea nueva) está escrito, pero el único ejemplo usado puede actuar
como "distractor" si se parece demasiado a la tarea real — el modelo puede copiar el ejemplo en
vez de generalizar el patrón. Detalle completo en `ROADMAP.md` → "🩹 Patch Mode — pendientes".

**Mejorado en v3.0.4:** Tempest ya no depende de que el modelo copie bien. La respuesta se
compara contra el archivo real y el bloque se arma con líneas tomadas del disco; antes de
mostrar la tarjeta se simula la aplicación. Y al aplicar, el fragmento tiene que coincidir en
líneas completas: los caminos que ubicaban el bloque "por aproximación" se eliminaron. El
Ejemplo 2 del prompt ya usa un dominio sin relación con la tarea (verificado en disco), aunque
no está medido si ayuda. Ver DECISIONS.md.

**Mejorado en v3.0.5:** la comparación ya no se limita a archivos de hasta 2000 caracteres.
En archivos más grandes Tempest le pasa al modelo solo la función a la que apunta el pedido y
compara la respuesta contra esa parte. También se eliminó el camino del "ancla de 5 líneas",
que podía reemplazar una línea intermedia por la variante que escribió el modelo sin que la
tarjeta lo mostrara. Ver DECISIONS.md.

**Lo que sigue limitado en v3.0.5:**

- **Archivos grandes: solo cuando el pedido apunta a una función y esa función entra en el
  tope** (2300 caracteres en desktop, 2000 en laptop). Si la función es más larga, o el pedido
  no describe ninguna, el modelo ve solo una parte, la comparación no corre y todo depende de
  que copie el fragmento exacto; si no coincide, el patch se rechaza sin escribir nada.
- **La función se elige por las palabras del pedido**, comparadas con su nombre ("crea tareas"
  → `crearTarea`). Una descripción con otras palabras puede no encontrarla.
- **El modelo a veces cambia cosas que nadie pidió** dentro del bloque (reescribe un mensaje,
  cambia una condición cercana) o agrega código que usa algo que no existe. La tarjeta siempre
  muestra el cambio completo antes de aplicarlo: conviene leerla.
- **Para que se active sola hace falta un verbo como "modifica", "corrige" o "actualiza" y el
  nombre del archivo** (o una frase explícita como "dame el diff"). Con "agrega" o "cambia"
  la respuesta sale en modo código normal, sin tarjeta.
- **Si el modelo responde sin ningún marcador** `<<<<<<<` y con dos bloques de código, la
  comparación puede elegir el bloque equivocado y proponer un cambio que nadie pidió. La
  tarjeta siempre muestra el cambio antes de aplicarlo.
- **El modelo no siempre coloca el cambio donde se le pidió**, y se rechazan borrados de más de
  3 líneas.
- **Probado solo en desktop** (RTX 4070), en la versión de desarrollo.

**Qué la hace fallar más:** archivos con *template literals* (`` `texto ${variable}` ``) y
pedidos que implican reordenar o agregar lógica nueva. **Qué sale mejor:** inserciones simples en
archivos sin comillas invertidas.

Las direcciones de arreglo evaluadas —ejemplo literal en el prompt, validación con reintento en
el backend, y reemplazar `SEARCH/REPLACE` por referencias a número de línea para que el modelo no
tenga que copiar nada— están documentadas en `ROADMAP.md`, sección "🩹 Patch Mode — pendientes".

### Generación de documentos — exactitud factual

Pedirle a Tempest que **redacte un documento sobre un tema** (no que resuma un archivo adjunto)
produce texto bien estructurado pero con **errores de dato**: fechas correctas y nombres o
atribuciones equivocados, escritos con el mismo tono seguro que el resto.

El modelo escribe de memoria, sin ninguna fuente: `generateDocumentContent()` no pasa por
búsqueda web. Verificado con modelos de 3B y de 8B — **subir el tamaño del modelo no lo
resuelve**.

Para contenido que ya conocés y solo querés formatear, el riesgo es bajo. Para temas que no podés
verificar, tratá el resultado como un borrador. El plan de corrección (inyectar resultados de
búsqueda antes de generar) está en `ROADMAP.md`.

---

### Imagen, video, sonido y comparación de documentos

- La calidad de imagen y video sale del perfil activo, no del prompt. Los topes del editor son
  fijos (imagen hasta 1024 px; video hasta 1280 px y 121 fotogramas) y limitan a equipos con más
  memoria de video que Storm.
- Stable Diffusion 1.5 y Wan 2.1 con 6 GB rinden poco: los detalles salen deformados y los
  movimientos rápidos fallan. En imagen, el prompt en inglés suele funcionar mejor.
- Detener una imagen en curso no la cancela de verdad (el video sí se cancela).
- «Sonido para video» no cabe con margen en 6 GB: en Breeze viene apagado y puede salir mudo.
- Comparar documentos admite 3 como máximo, y un modelo de 3B aún puede inventar detalles en los
  resúmenes.
- Cliente y servidor deben actualizarse a la vez: la versión de la API pasó de 1 a 2.

---

## 👨‍💻 Autor

**Rogelio Peña López**

Backend Developer enfocado en Node.js, IA local, automatización y sistemas conversacionales.