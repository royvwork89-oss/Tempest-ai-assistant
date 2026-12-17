Versión en curso: v4.x (lo que queda del bloque 4.0 de ROADMAP.md)

# Avance v4.x

## Estado

- **Versión en curso:** v4.x (lo que queda del bloque 4.0 de ROADMAP.md).
- **Último cierre:** v4.0.0, perfiles de modelo, multi-motor y servidor/cliente (17/12/2026).
  Documentación en DECISIONS.md → "v4.0.0", ROADMAP.md, README.md, FLOW.md, ARCHITECTURE.md,
  MODELS.md y `claude/contratos.md`.
- El release de v3.2.0 quedó sin publicar.

## Hecho

Nada todavía en esta versión.

## Pendiente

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

Nada todavía en esta versión.
