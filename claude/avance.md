Versión en curso: v4.x (lo que queda del bloque 4.0 de ROADMAP.md)

# Avance v4.x

## Estado

- **Versión en curso:** v4.x (lo que queda del bloque 4.0 de ROADMAP.md).
- **Último cierre:** v4.0.0, perfiles de modelo, multi-motor y servidor/cliente (17/12/2026).
  Documentación en DECISIONS.md → "v4.0.0", ROADMAP.md, README.md, FLOW.md, ARCHITECTURE.md,
  MODELS.md y `claude/contratos.md`.
- El release de v3.2.0 quedó sin publicar.

## Hecho

- 17/12 (NEXUS, instalada): prueba con usuarios no administradores: ven solo sus perfiles y sin botones de gestión. Falla encontrada por el usuario: la subpestaña «Modelos» era visible para ellos. Corregido en `settings.html` y `modelProfiles.js` (queda oculta, igual que Motores). Sin probar tras el cambio.

- 17/12 (NEXUS, instalada): instalada la compilación con v4.0.0.20 y verificado en pantalla: funciones sin modelo apagadas con nota en Storm (chat e Imagen), Breeze normal, Storm oculto con interruptor, Eliminar del tamaño correcto. Pendiente de probar: clic en la fila para activar un perfil y usuario no administrador. Pendiente de decidir: investigar el `[CONFIG] hardwareProfile: 'desktop'` del log.

- 17/12 (NEXUS, dev): pedido del usuario: ocultar en la lista de perfiles (modo Avanzado) los recomendados de otro equipo (Storm en la laptop), con un interruptor «Mostrar todos los recomendados»; el perfil activo nunca se oculta. El resumen de `/model-profiles` ahora trae `hardwareClass` de los automáticos. Sin probar en pantalla.

- 17/12 (NEXUS, dev): pasaron modelo vacío al activar y parámetros conservados al cambiar de modelo. Ajuste pedido: activar perfil pulsando cualquier parte de su fila y botón Eliminar del mismo tamaño. Siguiente: compilar e instalar.

- 17/12 (NEXUS, dev): verificado por el usuario: motores independientes (la consulta de código usó Código rápido con su motor), llenado con el primer modelo y botón Eliminar. Falta: modelo vacío al activar, recomendados con modelo faltante, Imagen y la app instalada. Observación sin investigar: el log imprime `[CONFIG] hardwareProfile: 'desktop'` en la laptop.

- 17/12 (NEXUS, instalada): el usuario confirmó que los motores ya no se mueven con General y que los parámetros se llenan solo con el primer modelo. Ajustes pedidos: al activar una función el modelo arranca vacío (antes conservaba el guardado) y botón «Eliminar» en la lista de perfiles y dentro del editor (deshabilitado en el perfil activo). Sin probar en pantalla.

- 17/12 (NEXUS, dev): Imagen en los recomendados aparece apagada, con interruptor deshabilitado y nota, cuando el modelo de visión del perfil (Ollama) no está en la biblioteca; solo se aplica para administrador, porque la biblioteca solo se carga para él. Sin probar en pantalla.

- 17/12 (NEXUS, dev): en los perfiles recomendados, una función de chat cuyo modelo no está descargado se muestra apagada, con el interruptor deshabilitado y la nota «Modelo no descargado… la atiende General» (solo frontend, `functionSection`). Imagen no se tocó. Decisión del usuario: activar una función sin modelo en perfil propio se queda como está (pide elegir modelo).

- 17/12 (NEXUS, dev): ajuste del usuario: los parámetros se llenan solo la primera vez que una función recibe modelo; al cambiar de modelo después se conservan (sustituye el llenado en cada cambio). Sin probar en pantalla.

- 17/12 (NEXUS, dev): decisión del usuario: motores independientes por función en perfiles propios (sin avisos) y llenado automático de parámetros al elegir modelo, también propios, reemplazando lo editado; los recomendados no cambian. 110/110; falta probar el editor en la app.

- 17/12 (NEXUS, app instalada con Breeze clon): `npm run probar` 11/11.

- 17/12 (NEXUS): compilada e instalada la app local con los arreglos de documentos y el fragmentado; sin abrir ni probar todavía.

- 17/12 (NEXUS, app dev con «Prueba LocalAI»): `npm run probar` 10 pasan, 1 omitida (imagen).

- 17/12 (NEXUS, dev): `npm run probar` suma 5 pruebas con archivos reales leídos de la carpeta indicada en TEMPEST_PRUEBAS y sus esperados en `esperados.json` (fuera del repo); 11/11 en dev.

- 17/12 (NEXUS, dev): comando `npm run probar` (backend/scripts/probar.js, fuera del instalador) para correr 6 pruebas contra la app abierta, sin gastar tokens; 6/6 en dev.

- 17/12 (NEXUS, dev): arreglados cinco pendientes chicos de v3.2.1 («fue», alias en el log, nombre fijo, «guarda este documento», «analiza estos documentos»); falta probarlos en la app. «Inactivo» tras una imagen es el comportamiento esperado; observado: la respuesta visual se rotula con el modelo de chat aunque la escribe el modelo de visión.
- 17/12 (NEXUS, instalado): LocalAI y Python viven en `%APPDATA%\tempest\motores`; venv y modelo copiados sin descargar y probados. La app instalada es un build local (dice 4.0.0 pero trae Python; el release publicado no).
- 17/12 (NEXUS, dev): pasan el aviso de Python no instalado, el cierre sin procesos de Python y el contenido del paquete. Falta: Instalar/Cancelar/Quitar (gastan datos) y la app empaquetada. Revisar la cabecera «Inactivo» tras analizar una imagen.
- 17/12: v4.0.0 cerrada, con tag y release «Latest» publicado (instalador, blockmap y latest.yml). Desktop sin probar.
- **Motor Python, primer incremento (17/12, sección `## v4.0.1` de `claude/pruebas.md`):** visión sin
  Ollama con Qwen3-VL-2B-Instruct en un sidecar FastAPI (127.0.0.1, puerto libre, token Bearer).
  Nuevos: `engine/python.runtime.js`, `engine/python.release.js`, `engine/python.sidecar.js`,
  `backend/python/sidecar/tempest_sidecar.py`, `backend/python/requirements*.txt` y 3 tests. Fila
  «Python» en Motores con instalar/cancelar/quitar (solo admin), selector de motor en Imagen del
  editor de perfiles, rama Python en `vision.service.js` y en `gpu.residency.js`, tarjeta del chat
  «El motor Python no está instalado». Los perfiles existentes siguen con Ollama. Contrato en
  `claude/contratos.md` → "MOTOR PYTHON Y VISIÓN SIN OLLAMA"; módulos en ARCHITECTURE.md.
- **Test aislado:** `vision.request.test.js` escribía en `backend/data` de dev; ahora usa una carpeta
  temporal.
- **Visión fallida no inventa (Ollama y Python):** si el análisis de una imagen visual/híbrida falla,
  no se genera respuesta y sale la tarjeta «No se pudo analizar la imagen» (`visionMissing: 'failed'`,
  `visionError` en el log). Antes el chat respondía con un aviso de texto y podía inventar.
- **Probado en laptop NEXUS (dev):** instalación real (6,33 GB), descripción correcta de una imagen
  generada en la RTX 4050, falla y recuperación, interfaz. Detalle en `claude/pruebas.md` → v4.0.1.

## Dónde se probó (motor Python, v4.0.1)

| Prueba | Desktop (indomita) | Laptop (NEXUS) |
|---|---|---|
| Instalación del motor (venv, PyPI, torch cu130, modelo verificado) | sin probar | pasó (dev, por script) |
| Describir imagen con Qwen3-VL 2B en GPU (frío 14 s, tibio 9,5 s, pico 4,37 GB) | sin probar | pasó (dev) |
| Visión fallida: aviso sin generar y recuperación | sin probar | pasó (dev) |
| Sidecar: token, errores, cierre al morir el backend, PID huérfano | sin probar | pasó (dev) |
| Motores y editor de Imagen en pantalla | sin probar | pasó (dev, navegador) |
| Botones Instalar/Cancelar/Quitar, reanudar, modo paralelo, app empaquetada | sin probar | sin probar |

## Pendiente

- 17/12: 53D guardada (fragmentado corregido, dato y repregunta pasan en «Prueba LocalAI»). Falta repetir `npm run probar` en ese perfil para ver si «Analizar dos documentos» se acepta por el aviso de documento omitido.

- Corregido en código `splitIntoChunks` (17/12); falta la captura 53D: reiniciar `npm start`, correr `npm run probar` con el perfil «Prueba LocalAI». Capturas 53A guardadas.

- Error de v3.1.0 hallado el 17/12: `splitIntoChunks` (chat-docs.retriever.js) descarta casi todo el texto de un documento sin líneas en blanco, así que con ventana pequeña (perfil LocalAI) no encuentra nada. Falta: captura 53A, corrección y captura 53D.

- **Motor Python (siguiente):** probar en pantalla Instalar/Cancelar/reanudar/Quitar, el build
  empaquetado (que no lleve venv ni modelos y que los `.py` sí vayan), el cierre normal de Electron
  con el sidecar vivo y el desktop. Margen de VRAM justo en 6 GB (5,9 de 6,1 GiB usados en el pico):
  vigilar imágenes grandes. OCR alternativo en Python, fuera de este incremento.
- **Encargo del usuario (17/12):** después del cierre de 4.0.0, trabajar el motor Python (descargas
  de menos de 10 GB, solo de fuentes oficiales). Las pruebas del desktop las hace él al volver.
- **Lista del bloque 4.0:** ROADMAP.md → "v4.0" (motor Python y visión sin Ollama, OCR alternativo,
  TLS, Tempest Cliente, app para celular, perfiles por especialidad, Vendaval y Tempestad, y demás).
- **Por decidir (motor por función):** pasar el contexto a Ollama y LocalAI, títulos con cualquier
  motor, aviso de motor no disponible e Imagen con LocalAI.
- **Abiertos sin reproducir:** "CUDA error" con KV cache Q8_0 (una de ocho) y estado "Error · Breeze".
- **Menores:** el log muestra parámetros que LocalAI no usa; en Modelos, un usuario sin admin ve el
  botón "Abrir carpeta".

## Dónde se probó (v4.0.0)

| Prueba | Desktop (indomita) | Laptop (NEXUS) |
|---|---|---|
| Perfiles, editor, clonar, activar y desactivar funciones | sin probar | pasó (instalado) |
| LocalAI (descarga y uso) y Ollama como motor | sin probar | pasó (instalado) |
| Aviso de lector de imagen deshabilitado | sin probar | pasó (instalado) |
| Usuario sin administrador y documento adjunto | sin probar | pasó (instalado) |
| Transcripción: vocabulario, cancelar, destino y abrir ubicación | sin probar | pasó (instalado) |
| Instalación limpia y actualización | sin probar | pasó |
| Servidor/cliente | sin probar | pasó en un solo equipo |

Sin probar: todo el desktop, segundo equipo en red y firewall, un modelo de visión distinto de
llava, modo paralelo conviviendo de verdad y el binario real de NeMo Speech.

## v4.1 — Rerank en Node y sidecar FastAPI (plan aprobado por el usuario el 15/12/2026; se trabaja después de cerrar la v4.0)
- **Decisión del usuario:** el plan del FastAPI va en la v4.1, no dentro de la 4.0. Sin código escrito todavía. Ya está en ROADMAP.md → "v4.1".
- **Plan (Opus 5.5):** rerank en Node con `createRankingContext` como base; sidecar Python+FastAPI opcional solo CPU (llama-cpp-python, venv en `APP_DATA_DIR/rag-sidecar/`, contrato HTTP v1 en 127.0.0.1 con Bearer); evaluación en Python (recall@k, MRR de BM25 contra BM25+rerank). `rerankProvider` por defecto `none`; cualquier fallo vuelve al orden BM25. Fases: 1) `rerankOrder` en `pickFragments` + selector `none`; 2) proveedor Node con modelo real y puesto auxiliar en el gestor; 3) sidecar FastAPI + Configuración; 4) evaluación y, solo si se justifica, híbrido con embeddings.
- **Verificación previa (15/12, laptop NEXUS, solo lectura de cabeceras GGUF con `readGgufFileInfo`):** el reranker `llama-nemotron-rerank-1b-v2.Q4_K_M.gguf` trae `cls.output.weight` y `pooling_type` 4 (rank), arquitectura `llama-embed`: **sí tiene cabeza de ranking**. Falta comprobar que node-llama-cpp 3.18.1 lo cargue. `nemotron-3-embed` es `mistral3` (pooling 1). `nemotron-parse` es `nemotron_parse`: probablemente sin soporte, queda fuera.
- **Sin probar:** carga y puntaje real del reranker, latencia en CPU en la laptop, ruedas de PyPI sin firma frente a la regla de binarios sin firmar.

## Pendientes de v3.2.1

Asignados a v3.1.1 el 03/12 y pasados a v3.2.1 el 14/12 por el usuario (detalle completo de cada
uno en DECISIONS.md → "v3.1.0" y ROADMAP.md → "🩹 v3.2.1 — Pendientes de Documentos persistentes por chat"):

1. **Historial limitado en turnos con documentos.** Revertido en v3.1.0 (la línea "Preguntas
   anteriores..." rompía al 3B). Probar opción D (sin historial cuando hay documentos), junto
   con el punto 2.
2. **Quitar "fue" de `STOPWORDS`** (`chat-docs.retriever.js:21`) — faltan formas verbales
   comunes ("fue", "era", "fueron"). Con evidencia antes/después, probando también la compuerta.
3. **Agregar el alias del router al `debugPayload`** (`chat.controller.js`) para que quede en
   `requests-*.jsonl` — hoy solo sale en la consola (`[MODEL ROUTER]`).
4. **Nombre de usuario fijo en el código** (`localai.service.js`, saludo de respaldo) — rompe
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
   **16/12:** con permiso del usuario, pasaron a `ROADMAP.md` (v5.0) el bloque «Reducir inventos en
   documentos» y los hallazgos de la segunda investigación ("lista", Whisper, reranker y BM25,
   forma de la ficha, pruebas sin hacer). Sin código tocado.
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
- `build.files` ya excluye `backend/outputs/`, los `.md` de la raíz, `test-patch/`, `backend/test_llava.json` y
  `backend/backend/` (v4.0.0).
- Los instaladores ya publicados pueden llevar logs de desarrollo (3.0.11 comprobado, 3.1.0 sin
  comprobar). Qué hacer con esos releases lo decide el usuario.
- Test de "era"/"fue" cuando se haga el pendiente 2.

## Módulos relevantes

Ver ARCHITECTURE.md → "Documentos persistentes por chat (v3.1.0)" y `claude/contratos.md` →
"DOCUMENTOS DEL CHAT (v3.1.0)".

## Borrador para DECISIONS.md

- **Carpeta `motores`:** elegida para lo que Tempest descarga y administra (LocalAI, Python), en datos de usuario y no en la carpeta del programa (se reemplaza al actualizar). Descartado mover llama.cpp (viene con la app) y Ollama (instalador propio). Error: la ruta absoluta del ejecutable de LocalAI guardada en ajustes quedaba vieja; se traduce al leerla.
### Motor Python: visión sin Ollama (primer incremento)

- **Opciones evaluadas:** seguir solo con Ollama; llama.cpp multimodal dentro de Node; un sidecar
  Python con transformers.
- **Elegida:** sidecar FastAPI con Qwen3-VL-2B-Instruct (transformers 5.27.1, torch 2.14.1+cu130),
  bajo demanda, en 127.0.0.1 con puerto libre y token aleatorio por variable de entorno. Por qué:
  abre la puerta a modelos que solo existen en Python sin instalar programas externos; el modelo de
  2B cabe en 6 GB junto con el turno del chat (el chat sale de la GPU mientras analiza).
- **Instalación:** venv con el Python del sistema (3.12 a 3.14), solo ruedas (`--only-binary=:all:`),
  45 versiones fijas de PyPI y luego torch/torchvision con `--no-deps` desde el índice CUDA 13.0 de
  PyTorch (así ningún paquete que no sea torch sale de otro índice); `pip check` al final. El modelo
  se baja con Node desde huggingface.co, revisión fija, con Range y verificación por sha256 (pesos)
  o sha1 de git (archivos chicos). Sin `trust_remote_code`; el sidecar corre con `HF_HUB_OFFLINE=1`.
- **Descartadas:** `snapshot_download` de huggingface_hub (progreso difícil de leer y la caché de
  xet podía duplicar espacio); `--extra-index-url` para torch (mezcla índices); pins puestos a mano
  sin resolver.
- **Errores y cómo se resolvieron:** la primera lista fijaba tokenizers 1.0.0 y transformers 5.27.1
  pide <0.24 (`ResolutionImpossible`): se resolvió con `pip install --dry-run --report` y se fijaron
  todas las dependencias resueltas. El test `vision.request.test.js` tocaba `backend/data` de dev:
  se aisló con `APP_DATA_DIR` temporal. `from_pretrained(..., device_map=...)` exige `accelerate`:
  se carga en CPU y se mueve con `.to(device)` (un paquete menos). Con la visión fallida el chat
  inventaba el contenido de la imagen: ahora se corta la respuesta y se avisa, igual que cuando falta
  un requisito (cambia también el camino de Ollama).
- **Medido (laptop NEXUS, RTX 4050):** descarga 6,33 GB (torch 2,0, PyPI 0,06, modelo 4,27); frío
  14 s y tibio 9,5 s de punta a punta; carga 5,3 a 8,9 s, generación ~2,6 s; pico de torch 4,37 GB.
