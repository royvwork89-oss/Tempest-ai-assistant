Versión en curso: v3.2.1

# Avance v3.2.1 — Pendientes de Documentos persistentes por chat

## Estado

- **Versión en curso:** v3.2.1 (los 7 pendientes de Documentos persistentes, antes asignados a v3.1.1).
- **Último cierre:** v3.2.0, transcriptor (14/12/2026). Documentación en DECISIONS.md → "v3.2.0",
  ROADMAP.md, FLOW.md, ARCHITECTURE.md y `claude/contratos.md`. Commit `3856b16`, tag `v3.2.0` y merge `9ac0e47`
  con los guardados del desktop, ya en GitHub (14/12). Release sin publicar.
- **Sin probar de v3.2.0:** cancelar y abrir ubicación en la app, desktop y versión instalada.
- **Evidencia para el release:** capturas del "después" (preguntas con "¿", "d.C." en una línea,
  nombres con el vocabulario). Falta el "antes" de la carpeta de Preferencias en el instalado.

## v4.0 parte 1 — Perfiles de modelo sobre node-llama-cpp (rama `v4-perfiles`, desde `work`, 14/12)

Plan aprobado por el usuario (opción A: perfiles sobre node-llama-cpp, sin llama-server todavía). La Etapa A
del ROADMAP (experimento con llama-server) se salta por decisión del usuario. Requisitos nuevos que no estaban
en la documentación: modo básico/avanzado, estados inactivo/cargando/listo/error, volver al último perfil que
funcionó, cola serial (un cambio de perfil a la vez), nunca dos modelos de chat cargados. Fases: F1 motor y
detección → F2 gestor de ciclo de vida → F3 perfiles en backend → F4 API → F5 interfaz → F6 rutas libres → F7 docs.
Pendientes v3.2.1 de abajo siguen sin tocar en esta rama.

| Fase | Estado | Desktop (indomita) | Laptop (NEXUS) |
|---|---|---|---|
| F1 interfaz de motor + detección de VRAM | pasó en laptop (14/12) | sin probar | pasó: log `[engine]` al arrancar (RTX 4050, 6,0 GiB), `/health` ready, adaptador load/unload/generate OK. Sin probar: chat en la interfaz y `npm start` |
| F2 gestor del ciclo de vida (`model.lifecycle.js`) | pasó en laptop (14/12) | sin probar | pasó con dos modelos reales: cola serial, préstamos (no libera un modelo en uso), `MODEL_BUSY` a los 120 s, carga fallida conserva el anterior, `/health.engine`. Sin probar: chat/título/documentos/búsqueda en la interfaz y `npm start` |
| F3 perfiles en backend (`model-profiles.json`, detección, tabla del router) | pasó en laptop (14/12) | sin probar | pasó: 33 comprobaciones con datos temporales + backend real (RTX 4050 6,0 GiB → Breeze). Pendiente: los parámetros del perfil no se aplican hasta F6; un modelo solo con ruta no entra en la tabla del router hasta F6; sin probar instalador pisando `app-settings.json`, Vulkan, desktop |
| F4 API (`/model-profiles`, `/engine/status`, `/model-files/inspect`, activación con rollback) | pasó en laptop (15/12) | sin probar | pasó: 40 comprobaciones HTTP con admin y usuario normal (403/401), inspección GGUF, estimación de VRAM (verde/rojo/unknown/off), activación 202 con rollback al último que funcionó, última activación gana. Decisiones: `POST /hardware-profile` ahora exige admin (antes público, la UI actual lo llama con sesión; la sección sigue visible para no-admin hasta F5); `/models/:id/download` queda sin cambio (el ROADMAP lo deja "por definir"); crear/editar/borrar no se bloquean por modo básico (lo decide la UI en F5). Sin probar: rollback ante un fallo real de carga (GGUF corrupto, falta de VRAM) porque exige rutas libres de F6, y precisión de la estimación frente a un `InsufficientMemoryError` real |
| F5 interfaz (Configuración → Modelos: Perfiles / Modelos descargados / Motores; chip de estado en el chat) | pasó en laptop (15/12), navegador del panel | sin probar | pasó: estado, detección, modo básico/avanzado, editor con lectura del GGUF y semáforo de VRAM, aviso rojo al guardar, activación con **fallo real de carga** del 9B ("Not enough VRAM") y vuelta a Breeze con el motivo visible. Decisiones: el modelo de cada función se elige de la lista del catálogo (`GET /model-profiles/options`; `/model-files/inspect` acepta `modelId`); la ruta libre y el selector de archivos (IPC `select-model-file`) pasan a F6; la sección Breeze/Storm de Preferencias quedó solo informativa (el botón que daba 403 a no-admin se quitó); Visión se muestra solo lectura. Sin probar: desktop, Electron (`npm start`), usuario no admin en la interfaz, perfil con función Código, restaurar automático desde la UI |
| NVIDIA F1 modelos de chat Nemotron (catálogo sin URL, copia local en `models-localai/`) | parcial en laptop (15/12) | sin probar | Nano-4B (`nemotron_h`): carga, genera y hace stream en GPU, pero **liberar el modelo de la GPU mata el proceso (código 139)**; en CPU se libera bien. Bolt-E2B (`gemma4`): no carga, `unknown model architecture` en node-llama-cpp 3.18.1; se quitó del registro. Nano quedó registrado en catálogo, nombre de archivo y tokens, pero **fuera del menú del chat** hasta resolverlo. Pendiente de decisión: probar node-llama-cpp 3.22.4 (hoy 3.18.1) en carpeta temporal |
| NVIDIA F2 proveedor de transcripción (whisper por defecto + `nemo-speech`, sin UI) | pasó con `execFile` simulado en laptop (15/12) | sin probar | Hecho por subagente y verificado: `node --check` en 5 archivos, 10/10 en su script simulado y 24/24 en `tests/transcription-*.test.js`. Nuevos: `transcription/provider.whisper.js`, `provider.nemo.js`, `provider.selector.js`; editados `transcription.service.js` y `settings.service.js` (ajustes `transcriptionProvider`, `nemoSpeechExePath`, `nemoSpeechModelPath`). Contrato nuevo: el motor ya no se invoca en `transcription.service.js` y el resultado `done` trae `transcriptionProvider`. **Sin probar:** el binario real de nemo-speech (nunca ejecutado), el formato JSON real de su salida (supuesto), la detección de falta de memoria de GPU, whisper real tras el cambio, hardware real. Pendiente de decisión: idioma configurable (hoy fijo 'es'), variable de entorno de respaldo para las rutas |
| NVIDIA F3 ajustes de voz (pestaña Motores + `GET/PUT /transcription/provider`) | pasó en laptop (15/12), HTTP y navegador del panel | sin probar | Hecho por subagente y verificado en sintaxis por mí: 401/403/400/409/200 correctos, fila "NVIDIA NeMo Speech (voz)" y bloque de proveedor solo admin con aviso de experimental. Nuevos: `routes/transcriptionProvider.routes.js` (montada en `server.js`); editados `modelProfiles.js` y `settings.css`. Decisiones menores abiertas: el PUT guarda las rutas aunque devuelva 409, no hay validación atómica exe+modelo y no se puede borrar una ruta desde la UI. Sin probar: vista de no-admin en el navegador, nemo-speech real, desktop. `claude/contratos.md` actualizado (transcripción y sección nueva de perfiles v4.0). **Retomar:** resultado de node-llama-cpp 3.22.4 en `%TEMP%\nlc4` (¿arregla el fallo 139 de Nemotron en GPU y carga `gemma4`?), prueba de la app completa con `npm start`, F6 y F7 |
| F6 parámetros del perfil y modelos por ruta libre | pasó en laptop (15/12), HTTP con GPU real | sin probar | Hecho por subagente y verificado por mí (sintaxis y 28/28 en `backend/tests/*.test.js`). Los perfiles de usuario aplican contextSize, temperatura, repeatPenalty y gpuLayers (si gpuLayers cambia, recarga; el contexto es por petición y no recarga); los automáticos quedan idénticos (8192, 99 capas, 0.3, 1.18); patch mode conserva 0.2/1.0. Rutas libres a .gguf validadas en backend (relativa, `..`, UNC, no .gguf, inexistente → 400). Probado: 20 capas bajó la VRAM de 1929 a 1181 MiB, Phi-3-mini fuera del catálogo respondió con wrapper por plantilla. Nuevos: `localai/model.paths.js`, `profiles/profile.params.js`. Sin probar: patch mode por HTTP, desktop, build empaquetado, interfaz de F6, Visión por ruta (no soportada), modelos grandes. Efecto colateral: renombrar un perfil cuyo archivo ya no existe se rechaza |
| Menú del chat por perfiles (en lugar de elegir modelo) | pasó en laptop (15/12), navegador del panel | sin probar | Pedido del usuario: desde la 4.0 se elige qué perfil trabaja, no un modelo. El botón del menú dice "perfil local" y lista los perfiles (activo marcado); activarlo llama a `POST /model-profiles/:id/activate` (solo admin; los demás ven la lista sin poder cambiar). La etiqueta muestra "perfil: <nombre>" y, tras responder, el modelo que eligió el router. `primaryModel` queda en 'auto'. Probado: activar Storm desde el chat mostró "Cargando 0%" → "Listo · Storm" y la etiqueta cambió. Editados `app.js`, `modules/models.js`, `index.html`, `styles/chat.css`. Sin probar: usuario no admin, perfil de usuario desde el menú, rollback desde el menú, Electron, desktop. Efecto: ya no hay selección manual de modelo por mensaje (la de 3.2.0 y anteriores); si se quiere forzar un modelo, se crea un perfil con él |
| Arranque con `npm start` (Electron) | parcial en laptop (15/12) | sin probar | Arranca, `/health` ready, perfiles migrados, UI con perfil y estado correctos; sin clics dentro de la ventana de Electron (captura negra, sin permiso de control de pantalla) ni chat en Electron. Detalle en pruebas.md |
| LocalAI como segundo motor de chat (adaptador + registro de motores + selector en el editor) | pasó con servidor y ejecutable simulados en laptop (15/12) | sin probar | Hecho por subagente y verificado por mí: sintaxis, 28/28 en `backend/tests`, 23/23 en su script simulado y regresión de chat completa con el motor por defecto (respuesta, título, etiqueta, `/engine/list`). Nuevos: `engine/localai.engine.js`, `engine/engine.registry.js`; `model.lifecycle.js` acepta `engineId` y descarga el motor anterior antes de cargar el nuevo; `GET /engine/list` y `PUT /engine/localai` (admin); ajustes `localAiExePath` y `localAiPort`. LocalAI solo arranca si el sha256 del exe coincide con un `*checksums*.txt` a su lado. Añadidos `--disable-webui`, clave de API por arranque y `--context-size` (24/24 simulado; el lifecycle aún no pasa `contextSize`). **Sin probar:** el binario real (los flags `run --address --models-path` y `LOCALAI_BACKENDS_PATH` coinciden con el código fuente v5.2.0, pero el listado de .gguf sueltos y `repeat_penalty` son suposiciones), Electron, `server.js` con LocalAI activo. Limitaciones: con LocalAI activo `/health.ai` queda en 'error' y los títulos usan el respaldo; gpuLayers y contextSize no se aplican; el PUT guarda la ruta antes de validar el puerto. Pendiente de contrato en `claude/contratos.md` |

### Decisiones tomadas por Claude (usuario dormido, 15/12) — REVISAR al retomar

Cada una se puede cambiar; se indica cómo revertirla.
1. **node-llama-cpp se queda en 3.18.1 con CUDA.** Medido en NEXUS (RTX 4050), qwen2.5-3b-q4 y Hermes 3B Q8: generación casi igual (CUDA 60 y 38 tok/s; Vulkan 3.22.4 58-61 y 40 tok/s), primer token igual con caché (0,2-0,5 s). Pero Vulkan tarda 10-58 s en el primer uso (compila shaders) y **reporta 18 GiB de VRAM libre en una tarjeta de 6 GiB** (cuenta memoria compartida), lo que rompe el semáforo de VRAM y el rollback (un modelo grande ya no falla rápido: se desborda a RAM). El binario CUDA de la 3.22.4 no está disponible en esta máquina. Descartado: actualizar a 3.22.4. Revertir/cambiar: reabrir cuando haya binario CUDA funcional o se arregle la liberación de `nemotron_h`.
2. **(Dato nuevo 15/12: en una comparación de 6 preguntas Nano rindió igual o mejor que qwen2.5-3b y Hermes 3B; ver pruebas.md.)** **Nemotron Nano 4B queda registrado (catálogo, nombre de archivo, tokens) pero fuera del menú del chat**, porque liberarlo de la GPU mata el proceso (código 139) con 3.18.1. Descartado: ofrecerlo solo en CPU (72 s de carga). Para exponerlo: agregar la línea en `MODEL_PROFILES` de `frontend/modules/models.js`.
3. **Bolt-E2B (`gemma4`) sin registrar**: no carga con 3.18.1. Con 3.22.4 sí carga, pero respondió vacío (sin investigar).
4. **`nemo-speech` es un proveedor de transcripción, no un motor de chat**, junto a whisper (análisis con Opus 5.5). Descartado: adaptador en `engine.interface.js` (el contrato es de chat). Se descartaron `nemotron-parse` (sin runtime) y embed/rerank (cambiar nomic obliga a reindexar).
5. **Nunca se ejecutó `nemo-speech.exe`** (binario descargado sin verificar): lo ejecuta el usuario. El formato JSON de su salida es un supuesto.
6. **Idioma de transcripción fijo en 'es'** y **sin variable de entorno de respaldo** para las rutas de nemo (propuestas del subagente, sin cambiar).
7. **`PUT /transcription/provider` guarda las rutas aunque devuelva 409** y no hay validación atómica ni forma de borrar una ruta desde la interfaz (abierto, menor).
8. **Nano se registró sin URL de descarga** (sha256 y tamaño del archivo local), sin inventar enlaces de Hugging Face.

## Hecho

Nada todavía en esta versión.

## Pendiente

Asignados a v3.1.1 el 03/12 y pasados a v3.2.1 el 14/12 por el usuario (detalle completo de cada
uno en DECISIONS.md → "v3.1.0" y ROADMAP.md → "🩹 v3.2.1 — Pendientes de Documentos persistentes por chat"):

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
   **13/12 (laptop):** el hueco es más amplio: "lee el documento y analisalo" y "analisa el documento
   que te di" activan la compuerta (`no_match`) y responden «No encontré "analisa"…». No se reconocen
   la falta s/z, el pronombre pegado ni otros verbos ("lee"). Detalle en `claude/pruebas.md` → v3.1.1.
   **14/12, investigación (Opus, sin editar código):** se revisaron Locally Uncensored (AGPL-3.0, RAG
   híbrido 0.7 coseno + 0.3 BM25, top 5 fijo, sin detección de intención, sin compuerta, sin resumen)
   y Amuse AI (Apache-2.0, sin RAG: documento completo + contexto que crece + lectura paginada por
   herramienta). Ninguna resuelve los pedidos globales mejor que Tempest. Ideas candidatas, sin decidir:
   quitar verbos de tarea con tolerancia s/z antes de la compuerta (pendiente 6); muestreo repartido por
   todo el documento en vez de principio y final; cortos completos primero en el reparto de varios
   documentos; la "ficha" precalculada por secciones (Etapa 2); a futuro, búsqueda híbrida con RRF.
   **15/12:** con permiso del usuario, esas ideas pasaron a `ROADMAP.md` líneas 2124-2154 (v5.0 →
   "Documentos largos — el arreglo de fondo"). El pendiente 6 NO se movió de v3.2.1. Segunda
   investigación (otras apps y foros) en curso; sus hallazgos se sumarán al mismo lugar.
   **15/12, segunda investigación (Opus, sin editar código):** apps leídas en código: AnythingLLM
   (MIT), GPT4All (MIT), Open WebUI (licencia propia), Khoj (AGPL), Kotaemon, PrivateGPT, RAGFlow
   (Apache-2.0). Jan, ChatRTX, Reor, AMD Chat, h2oGPT y LibreChat no se estudiaron. No se hallaron
   hilos de r/LocalLLaMA ni Hacker News; lo "de foro" viene de GitHub, OpenAI y blogs.
   - **Comprobado por mí en el código de Tempest:** `list[aeo]\w*` en `GLOBAL_QUESTION_RE` también
     atrapa el sustantivo "lista" ("¿qué dice la lista de precios?" se trata como global);
     `packToBudget` mete siempre el primer documento y los demás mientras quepan
     (`chat-docs.selector.js:65`); `transcription.service.js` llama a whisper-cli sin `-nf`, `-sns`
     ni `--vad`, y el binario sí los trae.
   - **Ideas nuevas, sin decidir:** (a) resumen secuencial por secciones al estilo AnythingLLM
     (reemplazó el map-reduce porque se trababa con ventanas chicas) como forma de la "ficha";
     (b) fusión RRF k=60 como GPT4All, con bonus por frase exacta; (c) enriquecer el índice BM25
     con nombre de archivo y encabezados (Open WebUI); (d) reranker multilingüe con
     `createRankingContext` de node-llama-cpp (bge-reranker-v2-m3 GGUF, ~440 MB) sobre los
     20 mejores de BM25; (e) embeddings multilingües (Qwen3-Embedding-0.6B) calculados al subir,
     sin benchmark en español, sin medir VRAM; (f) fragmentos en orden del documento con
     encabezado y la pregunta al final; (g) comprobación determinista: los números de la
     respuesta deben aparecer en el texto enviado (idea propia, no vista en otra app);
     (h) Whisper: `-nf`, `-sns` y `--vad -vm` (requiere bajar el modelo silero, pide permiso) y
     filtro posterior con una lista de frases inventadas, borrando solo líneas aisladas o repetidas.
   - **Descartado y por qué:** GraphRAG/LightRAG y RAPTOR con agrupación por embeddings (el 3B
     extrae mal entidades y son muchas llamadas), HyDE (con modelos chicos desvía la búsqueda),
     late chunking (no es directo en node-llama-cpp), reescritura de la pregunta en cada turno
     (una llamada extra al 3B; solo valdría cuando BM25 no encuentra nada).
   - **Sin medir:** tiempo de generar la ficha en la 4050, VRAM de reranker/embeddings junto al
     3B con ventana 16384, calidad en español de cualquier modelo de embeddings.
7. **Visión abortada con LLaVA en laptop / error de VRAM en la primera consulta tras
   reiniciar** (laptop y desktop) — patrón de poca VRAM libre justo después del arranque o tras
   usar visión. Sin cambio de código propuesto todavía.

**Sin asignar a ninguna versión** (issues de GitHub, los crea el usuario — ver DECISIONS.md y
`claude/contratos.md` para el detalle):
8. Bug: `contextFileTypes` no llega a `detect()` (`model.router/index.js`).
9. Bug de Patch Mode: el router decide con una regex en vez de `findItemNamedInMessage()`
   (`mode.router.js:235`).
10. **Instalador (03/12, desktop):** la pantalla "Análisis de imágenes con IA Opcional" (NSIS) ofrece
    descargar Ollama pero no menciona CUDA. Sin CUDA, Ollama puede correr visión en CPU sin que quede
    claro por qué es lento. Evaluar agregar una sugerencia de instalar CUDA junto al enlace.

**Hallazgo sin asignar a versión** (07/12, laptop, lo decide el usuario): el detector de la hora
(`getCurrentTimeAnswer`, `memory.answers.js`) busca "que hora" dentro de cualquier palabra
("aunque horas") y revisa el mensaje con el texto del adjunto incluido; en 3.0.11 respondía la hora
con el podcast adjunto. Detalle en `claude/pruebas.md` → v3.1.1.

**Observación sin investigar** (03/12, laptop): la línea `[CONFIG]` de la consola dice
`hardwareProfile: 'desktop'` aunque el servidor y el router usan `laptop`.

**Cabos sueltos que siguen abiertos**

- `fragmentTokens: 20` en el test es artificial; no prueba el umbral real de Breeze ni de Storm.
- `build.files` ya excluye `backend/outputs/` (14/12, decisión del usuario; build `--dir` del 14/12 en
  laptop lo confirma, app sin abrir). Siguen entrando `CLAUDE.md` y los demás `.md` de la raíz, `test-patch/`,
  `backend/test_llava.json` y `backend/backend/`.
- Los instaladores ya publicados pueden llevar logs de desarrollo (3.0.11 comprobado, 3.1.0 sin
  comprobar). Qué hacer con esos releases lo decide el usuario.
- Test de "era"/"fue" cuando se haga el pendiente 2.

## Dónde se probó

Build 3.1.0 en laptop (07/12): dos documentos pasó; seguimientos como en dev. Detalle en
`claude/pruebas.md`. Pendiente 6 (13/12, laptop): falló.

| Prueba | Desktop | Laptop |
|---|---|---|
| "lee el documento y analisalo" con documento largo (pendiente 6) | sin probar | falló (13/12) |

## Módulos relevantes

Ver ARCHITECTURE.md → "Documentos persistentes por chat (v3.1.0)" y `claude/contratos.md` →
"DOCUMENTOS DEL CHAT (v3.1.0)".

## Borrador para DECISIONS.md

Nada todavía en esta versión.
