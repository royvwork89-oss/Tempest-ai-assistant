Versión en curso: v3.2.1

# Avance v3.2.1 — Pendientes de Documentos persistentes por chat

## Estado

- **Versión en curso:** v3.2.1 (los 7 pendientes de Documentos persistentes, antes asignados a v3.1.1).
- **Último cierre:** v3.2.0, transcriptor (14/12/2026). Documentación en DECISIONS.md → "v3.2.0",
  ROADMAP.md, FLOW.md, ARCHITECTURE.md y `claude/contratos.md`. Commit `3856b16`, tag `v3.2.0` y merge `9ac0e47`
  con los guardados del desktop, ya en GitHub (14/12). Release sin publicar.
- **Sin probar de v3.2.0:** cancelar, clic en abrir ubicación, vocabulario de 9 reemplazos en el instalado y desktop.
  Instalador 3.2.0 probado en laptop el 15/12: transcribe de punta a punta (ver pruebas.md, sección v3.1.1).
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
| LocalAI como segundo motor de chat (adaptador + registro de motores + selector en el editor) | pasó con servidor y ejecutable simulados en laptop (15/12) | sin probar | Hecho por subagente y verificado por mí: sintaxis, 28/28 en `backend/tests`, 23/23 en su script simulado y regresión de chat completa con el motor por defecto (respuesta, título, etiqueta, `/engine/list`). Nuevos: `engine/localai.engine.js`, `engine/engine.registry.js`; `model.lifecycle.js` acepta `engineId` y descarga el motor anterior antes de cargar el nuevo; `GET /engine/list` y `PUT /engine/localai` (admin); ajustes `localAiExePath` y `localAiPort`. LocalAI solo arranca si el sha256 del exe coincide con un `*checksums*.txt` a su lado. Añadidos `--disable-web-ui`, clave de API por arranque y `--context-size` (24/24 simulado; el lifecycle aún no pasa `contextSize`). **Sin probar:** el binario real (los flags `run --address --models-path` y `LOCALAI_BACKENDS_PATH` coinciden con el código fuente v5.2.0, pero el listado de .gguf sueltos y `repeat_penalty` son suposiciones), Electron, `server.js` con LocalAI activo. Limitaciones: con LocalAI activo `/health.ai` queda en 'error' y los títulos usan el respaldo; gpuLayers y contextSize no se aplican; el PUT guarda la ruta antes de validar el puerto. Pendiente de contrato en `claude/contratos.md` |
| Ollama como tercer motor de chat (adaptador `ollama.engine.js`, registro, selector, `keep_alive`, `ollama create` del GGUF) | pasó con servidor simulado (24/24) y con Ollama real en laptop (15/12) | sin probar | Hecho por subagente. Real: qwen2.5-3b q4 con `load`, generate, stream, abort y unload; servidor ajeno no se cierra. Sin probar: servidor iniciado con el binario real, selector en la ventana, desktop. Ver pruebas.md |
| Modo paralelo opcional por perfil (`parallel`, `engine/gpu.residency.js`, semáforo con suma, degradación, `engineId` por alias, `getVisionModel` por perfil) | pasó en laptop (15/12): 48/48 en `backend/tests`, 20 pruebas nuevas con motores simulados, backend real con Ollama y llava | sin probar | Hecho por subagente. Modo apagado: antes de describir una imagen se libera el chat (`lifecycle.unload`, espera de 10 s; si vence o el modelo es `nemotron_h` en node-llama-cpp, la imagen sigue solo con OCR y el aviso llega en `[DONE].residencyNotice`) y después se descarga llava con `POST /api/generate keep_alive 0`; el siguiente turno recarga General con `[SWITCHING_MODEL]`. Real en laptop: chat descargado (VRAM 73 MiB), llava ~5,5 GiB, recarga completa en 19 s con la imagen en caché (78,5 s con llava fría). Perfil parallel true en 6 GB: suma 125 % → rojo → `parallelDegraded: true` y se comporta en serie. `GET /engine/status` suma `parallel`, `parallelDegraded`, `parallelDegradedReason`, `residents`. Esta versión de Ollama (0.40.22) respeta `keep_alive` también en `/v1/chat/completions`. **Sin probar:** modo paralelo conviviendo de verdad (desktop), tiempo vencido con la app real (solo simulado), interruptor en el navegador/Electron, `residents` con Visión residente. Limitaciones: el aviso solo sale en el camino normal del [DONE]; `localai.test.js` 23/24 porque ahora existe `localai-bin/` con el exe real. Ver pruebas.md |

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
9. **Exportar/importar perfiles (15/12, laptop NEXUS, sin probar en la interfaz):** el archivo lleva solo nombres de archivo (nunca rutas absolutas); al importar se busca cada .gguf en la carpeta de modelos y, si falta, se rechaza con 422 `MODEL_MISSING`. Nombre repetido → "Nombre 2", "Nombre 3" (resuelve el "por definir" de nombres duplicados). Solo admin. Probado el servicio con datos temporales (export sin rutas, importar dos veces, ruta de modelo, archivo faltante, `../` rechazado, formato inválido); botones "Exportar" e "Importar perfil" en la lista (solo sintaxis).

## v4.0 — Modelos propios, perfiles recomendados, instalador y bloqueo sin perfil (aprobado por el usuario el 15/12/2026)

Análisis con Claude Opus 5.5. Decisiones aprobadas (recomendaciones incluidas):
- El instalador solo guarda la elección (perfil, motores, descargar General); la app descarga al primer arranque con avance.
- Las páginas del instalador se ocultan al actualizar (reemplaza el pedido anterior de mostrar Breeze/Storm siempre).
- Vendaval y Tempestad ocultos hasta tener modelos propios. LocalAI: casilla en el instalador, descarga desde la app.
- Backend en 127.0.0.1: se decide junto con Servidor/Cliente.
- Sin perfil que pueda cargar: Configuración no se cierra; General obligatorio; automáticos de solo lectura con "Personalizar".

Orden: (1) instalador sin borrar ajustes; (2) abrir sin modelo; (3) bloqueo y avisos; (4) Personalizar; (5) pestaña Modelos; (6) tarjetas de perfiles; (7) páginas del instalador; (8) visión con mmproj propio.
- Entrega 1 (instalador sin borrar ajustes): aplicada el 15/12 (captura "antes": installer.nsh líneas 189-193). Lectura de install-choice.json probada en laptop NEXUS con carpeta temporal; el instalador compilado, sin probar. Falta la captura "después".
- Entrega 2 (abrir sin modelo General): aplicada el 15/12, incluye no contar el límite de 5 min mientras hay descarga (deducido del código, no reproducido). Backend probado en NEXUS con carpetas temporales (sin archivo y archivo dañado). Ventana de Electron, sin probar.
- Entrega 3 (bloqueo y avisos): aplicada el 15/12 y probada en NEXUS en el navegador con carpetas temporales. Sin probar: ventana de Electron, usuario no administrador, descarga completa del recomendado.
- Entrega 4 (Personalizar): aplicada el 15/12; automáticos de solo lectura y copia editable. Probada en NEXUS en el navegador con datos temporales; npm test de residencia 20/20. Sin probar en Electron.
- Entrega 5 (pestaña Modelos, «Agregar modelo»): aplicada el 15/12; incluye no descargar el recomendado si el perfil usa otro modelo y no fallar el arranque si falta un archivo propio. Probada en NEXUS en el navegador con datos temporales. Sin probar: «Examinar…» en Electron, un GGUF de otra familia, mmproj.
- Entrega 6 (tarjetas de perfiles): aplicada el 15/12; dos tarjetas (Breeze 6 GB, Storm 12 GB), Vendaval y Tempestad ocultos. Probada en NEXUS en el navegador; residencia 20/20. Sin probar: activar Storm, descargar desde la tarjeta, desktop, Electron. Pendiente de decisión: nombres en pantalla Breeze/Storm o Brisa/Tormenta.
- Entrega 7 (páginas del instalador): escrita el 15/12; compila con avisos como error en las dos pasadas (makensis de la caché). En silencio no escribe; detecta 6141 MiB en NEXUS. Sin probar: aspecto y clics de las páginas (vista previa en dist/Tempest-vista-previa-instalador.exe), instalador completo, actualización y desktop. LocalAI quedó como texto informativo, sin casilla (la app no lo descarga todavía): pendiente de decisión.
- Entrega 8 (modelo de imagen y mmproj propios): aplicada el 15/12; probada en NEXUS con los archivos de llava como modelo propio (perfil, registro en Ollama y descripción de una imagen). Sin probar: otro modelo de visión, imagen adjuntada desde el chat, desktop, Electron. Las 8 entregas están escritas; faltan las pruebas en Electron, el instalador compilado y el desktop.
- Carpeta de modelos renombrada a `modelos` con migración automática (15/12, NEXUS): 76 archivos y mismo tamaño; arranque OK; pruebas 23/23. Sin probar: app instalada con `%APPDATA%` anterior, desktop al traer los cambios, build. Los modelos `tempest-…` de Ollama se registrarán de nuevo.
- Revisión de código de las entregas (15/12): 7 hallazgos SIN corregir. 1) `build.files` empaqueta `backend/localai/` (chats) y `localai-bin/`: no hacer build. 2) Ollama como chat: liberar la GPU cierra `ollama serve` antes de la visión. 3) «Usar el recomendado» usa el modelo del perfil activo. 4) Guardar reactiva Código desactivado. 5) LocalAI copia con `copyFileSync` entre discos. 6) Imagen ofrece modelos de texto. 7) Modelo propio faltante fuera de `modelos` da error genérico. 2 a 5 salen de leer el código, sin reproducir.
- Hallazgos 1 a 5 corregidos (15/12, NEXUS): exclusiones de build (incluye también `backend/backend/`, con caché OCR, y los `.env`), Ollama mantiene el servidor al liberar el chat, `setupModelId` es el del automático, el editor respeta Código desactivado y LocalAI copia sin bloquear. 52/52. Sin probar: build real, imagen en el chat con Ollama como motor, LocalAI real con modelo de otro disco. Quedan 6 y 7 (menores).
- Detectado (ya existía): el perfil Breeze muestra General = qwen2.5-3b-q5 pero el router carga qwen2.5-3b-q4 (`general-fast`); pendiente de decisión del usuario.

## v4.1 — Rerank en Node y sidecar FastAPI (plan aprobado por el usuario el 15/12/2026; se trabaja después de cerrar la v4.0)
- **Decisión del usuario:** el plan del FastAPI va en la v4.1, no dentro de la 4.0. Sin código escrito todavía. Falta pasarlo a ROADMAP.md (con permiso, ANTES/DESPUÉS).
- **Plan (Opus 5.5):** rerank en Node con `createRankingContext` como base; sidecar Python+FastAPI opcional solo CPU (llama-cpp-python, venv en `APP_DATA_DIR/rag-sidecar/`, contrato HTTP v1 en 127.0.0.1 con Bearer); evaluación en Python (recall@k, MRR de BM25 contra BM25+rerank). `rerankProvider` por defecto `none`; cualquier fallo vuelve al orden BM25. Fases: 1) `rerankOrder` en `pickFragments` + selector `none`; 2) proveedor Node con modelo real y puesto auxiliar en el gestor; 3) sidecar FastAPI + Configuración; 4) evaluación y, solo si se justifica, híbrido con embeddings.
- **Verificación previa (15/12, laptop NEXUS, solo lectura de cabeceras GGUF con `readGgufFileInfo`):** el reranker `llama-nemotron-rerank-1b-v2.Q4_K_M.gguf` trae `cls.output.weight` y `pooling_type` 4 (rank), arquitectura `llama-embed`: **sí tiene cabeza de ranking**. Falta comprobar que node-llama-cpp 3.18.1 lo cargue. `nemotron-3-embed` es `mistral3` (pooling 1). `nemotron-parse` es `nemotron_parse`: probablemente sin soporte, queda fuera.
- **Sin probar:** carga y puntaje real del reranker, latencia en CPU en la laptop, ruedas de PyPI sin firma frente a la regla de binarios sin firmar.

## Hecho

- 17/12 (NEXUS, instalado): pasan los cuatro cambios, usuario sin admin, transcripción (reemplazos y cancelación) y documento adjunto. El usuario pidió cerrar 4.0.0 y publicar el release.
- 16/12 (NEXUS, dev): texto «El lector de imagen está deshabilitado», selectores de modelo de visión y mmproj, error al guardar con doble clic y nota de q4/q5 en recomendados. Falta instalar. Observado: al clonar un recomendado, General queda solo con q5.
- 16/12 (NEXUS, dev): con Imagen apagada el aviso dice que está apagada en el perfil, en vez de pedir Ollama. Falta instalar.
- 16/12 (NEXUS, instalado): chat con LocalAI en Código rápido respondió (31.9 s). Pendiente menor: el log muestra parámetros que LocalAI no usa.
- 16/12 (NEXUS, dev): los logs se nombran y fechan con la hora local (con diferencia UTC). Falta instalar.
- 16/12 (NEXUS, dev): los recomendados permiten apagar y encender funciones (no General); parámetros bloqueados. Falta instalar. Observado sin corregir: el recomendado muestra General q5 y al activarlo se carga q4.
- 16/12 (NEXUS, dev): «Personalizar» pasó a «Clonar» (todos los perfiles, pide solo el nombre); los recomendados se ven bloqueados en ámbar. Falta instalar.
- 16/12 (NEXUS, instalado): el usuario hizo la descarga real de LocalAI desde Motores: instalado y verificado, y elegible en Código rápido. Falta el chat con LocalAI.
- 16/12 (NEXUS): corregido «Error cargando el modelo» al abrir con General en Ollama o LocalAI (`/health` solo miraba llama.cpp). Verificado en la app instalada con Ollama.
- 16/12 (NEXUS, dev): Motores → «Descargar e instalar» LocalAI 5.2.0 (~291 MB, huella fija en `localai.release.js`), con reanudar, cancelar y quitar. Falta probar la descarga real y en la app instalada; desktop sin probar.

- 16/12 (pedido del usuario): en el editor el motor se muestra solo por su nombre («llama.cpp», «Ollama», «LocalAI») y la lista de modelos solo trae los detectados, sin «(sin descargar)».

- 16/12: motor propio por función (entregas 1-4) implementado y probado en dev en NEXUS; instalador compilado el 16/12; falta instalar y probar. Pendiente de decidir: entrega 5 (contexto a Ollama/LocalAI, títulos con cualquier motor, aviso de motor no disponible) e Imagen con LocalAI.
- 2026-12-16 · Decisión del usuario (de vacaciones): por ahora solo se prueba en laptop; las pruebas del desktop quedan para más adelante, sin cambiar de versión.
- 2026-12-16 · NEXUS (instalado): el menú del chat lista y activa el perfil propio. Sin probar: usuario sin admin en la instalada.
- 2026-12-16 · NEXUS (dev): menú de perfiles del chat corregido (se actualiza al abrirlo) y probado con usuario normal; pendiente de compilar e instalar. Requisito del usuario: menú, asignación y permisos usan la misma lógica (en contratos.md).
- 2026-12-16 · NEXUS (instalado): chat con perfil propio muestra «Función usada: Código rápido» y usa su modelo. Pendiente de decisión: el menú del chat no lista un perfil recién creado; la etiqueta del chat no dice por qué palabra.
- 2026-12-16 · NEXUS (instalado): editor con funciones y «Probar frase» pasan. Sin probar chat con etiqueta, guardar/reabrir ni imagen.
- 2026-12-16 · NEXUS (instalado): actualización con el instalador nuevo: conserva sesión, chats y perfil. Capturas 13A (antes) y 15D (después). Sin probar las funciones separadas en la instalada.
- 2026-12-15 noche · NEXUS: funciones separadas, entregas 1 a 6 (v3.2.0.35–40): siete funciones con disparadores, modelo y parámetros propios; router, flash attention, KV cache, editor, «Probar frase» y etiqueta en chat. Probado con datos temporales y navegador, 77/77; sin probar instalada ni desktop. Fallo abierto: una vez de ocho, la tarjeta dio «CUDA error» con KV Q8_0 y se cerró el servidor (no repetido en 6 mensajes).
- 2026-12-15 · Decisión del usuario: rápido/balanceado/calidad deja de importar; la velocidad o inteligencia se elige con perfiles. La interfaz no tiene selector: envía siempre balanceado (chat.js:172), así que no hay nada que quitar de la pantalla.
- 2026-12-15 · Visión del usuario para perfiles: cada tarea (código rápido, pesado, parche, etc.) con su interruptor, su modelo y sus parámetros completos; General siempre activa; las tareas futuras (p. ej. matemáticas, crear imagen o video) siguen la misma regla. El perfil recomendado descarga solo General. Reglas aprobadas y escritas en CLAUDE.md. Pendiente: análisis con Opus antes del plan.
- 2026-12-15 · NEXUS: entrega 4 de «nada impuesto»: si un perfil no carga se vuelve solo al último que funcionó (no al automático); un perfil propio no se sustituye por otro modelo; documentos y respaldo del router usan la tabla del perfil. Probado en backend dev con datos temporales; sin probar instalada ni desktop. Los automáticos siguen usando uno instalado si falta el suyo.
- 2026-12-15 · NEXUS: entrega 1 de «nada impuesto» (imagen): un perfil de usuario sin modelo de imagen solo lee el texto, el editor ofrece «Sin modelo de imagen» y todos los GGUF. Sin probar en desktop, instalada ni con una imagen desde el chat. Siguen: E4 (arranque y respaldos), E2 (parámetros de imagen), E3 (flash attention y KV cache).
- 2026-12-15 · NEXUS: opción «Ninguno» en el instalador (decisión del usuario): sin modelo ni tarjetas, bloqueo en Modelos hasta activar un perfil propio. Compila; probado con vista previa, backend dev y app sin empaquetar; sin probar instalada ni desktop.
- 2026-12-15 · Pedido del usuario: ningún modelo impuesto y la función Imagen con las mismas opciones que General (incluido KV cache). Analizado con Opus: plan E1 (imagen sin imposición), E4 (arranque y respaldos), E2 (parámetros de imagen), E3 (flash attention y KV cache). Pendiente de aprobación y respuestas.
- 2026-12-15 · NEXUS: las tarjetas muestran solo el perfil elegido (y el activo); admin en Avanzado ve todos (decisión del usuario). Probado llamando a la ruta con datos temporales y npm de pruebas 72/72; sin probar en la app ni en desktop.
- 2026-12-15 · NEXUS (instalado): instalador probado, actualización desde 3.0.11 y desde cero pasan. Descarga real del modelo recomendado: pasa. Laptop (instalado): usuario sin admin, Ollama como motor, modelo propio, cola, transcriptor y servidor/cliente en un equipo pasan. Sin probar: segundo equipo, desktop.
- Decisión del usuario (15/12): esta versión se cierra como **4.0.0**, no como 3.2.0, al terminar sus pruebas. Hasta entonces package.json sigue en 3.2.0.
- Errores (15/12): en automático, si falta el modelo se usa uno instalado; un perfil que baja el contexto ya no salta a la ventana ampliada. «Error · Breeze» sin reproducir (pendiente).

- Instalador (15/12, vista previa): pantalla de perfil del boceto, ventana original de Ollama y aviso de CUDA. Decisión del usuario: lista desplegable con el perfil recomendado por VRAM preseleccionado. Sin probar el instalador completo.

- Instalador sin documentos internos (15/12): pasó en el paquete.
- Fallo abierto: equipo nuevo con solo el modelo recomendado no puede chatear (el router pide q5 y llama q8). Pendiente de aprobación.
- Decisión del usuario: nombres de perfiles en inglés (Breeze, Gale por Vendaval, Storm; Tempest por Tempestad, propuesto).

- Avance de descargas en vivo (15/12, laptop, descarga simulada): pasó. Voz, usuario sin permisos y paquete sin instalar: pasaron. Corregida la tarjeta «Activo» del bloqueo. Por decidir: el paquete lleva los .md internos y archivos de prueba.

- Recorrido en Electron (15/12, laptop): pasó. Detalle visual por decidir: tarjeta «Activo» con estado «Inactivo» en el bloqueo. Sin probar app instalada ni desktop.

- Umbral de fragmentos según el contexto del modelo (15/12, laptop): pasó. Por decidir: la ventana ampliada de documentos (16384) ignora el contexto del perfil de usuario.

- Selector de idioma (15/12, laptop): por usuario y por proyecto, pasó con modelo real; el texto libre del proyecto no basta para cambiar de idioma. Patch Mode sigue activándose. Sin probar desktop ni instalado.

- Errores 6 y 7 de la revisión (15/12, laptop): 7 corregido; 6 resuelto agrupando la lista, sin ocultar modelos propios. Selector de idioma: analizado (Opus), pendiente de decisiones del usuario; propuesta B = preferencia por usuario + override por proyecto.

- Arreglo de imágenes (15/12, laptop): `repeat_penalty` 1.1 por la API nativa de Ollama y la pregunta llega a visión; parcial (ver pruebas.md). Capturas antes/después en `localai-bin/evidencia/`.

- Diagnóstico de imágenes (15/12, laptop): la causa es `repeat_penalty` 1.8 del modelo registrado en Ollama, y la pregunta del usuario no llega a visión. Arreglo pendiente de aprobación y de la captura del «antes» (consulta: «Describe la imagen: qué figuras y colores hay, y qué texto aparece»).

- Servidor/Cliente con modelo real (15/12, laptop): cola, chat desde cliente y documento pasaron; imagen parcial (descripción inexacta de llava-1.6). Detalle en pruebas.md.

- Servidor/Cliente, entrega 7 (instalador) (15/12, laptop, vista previa): pasó el recorrido; sin probar firewall, build real ni instalación. Las 7 entregas están escritas.

- Servidor/Cliente, entrega 5 (versión cliente/servidor) y corrección de la caída al arrancar como cliente con servidor rápido (15/12, laptop Electron, servidor simulado): pasó; sin probar botones del aviso ni segundo equipo.

- Servidor/Cliente, entrega 6 (turnos y aviso de cola; hecha por un agente y revisada) (15/12, laptop, motor simulado): sin probar con modelo real, en la app ni con dos usuarios.

- Servidor/Cliente, entrega 4 (modo cliente) (15/12, laptop, dos procesos en un equipo): pasó el arranque e inicio de sesión; sin probar el diálogo sin servidor, chat, segundo equipo ni desktop. Limitación: exportar deja el archivo en el servidor.

- Servidor/Cliente, entrega 3 (dirección de servidor configurable) (15/12, laptop Electron): pasó contra un puente local; sin probar chat por esa vía, segundo equipo ni desktop. El arranque sin backend local queda en la entrega 4.

- Servidor/Cliente, entrega 2 (modo servidor, `/version`, orígenes) (15/12, laptop dev y Electron): pasó en un equipo; sin probar desde otro equipo, firewall, desktop ni instalado.

- Servidor/Cliente, entrega 1 (cerrar accesos sin sesión) (15/12, laptop dev): pasó por API y navegador; sin probar Electron, desktop ni instalado. Plan de 7 entregas aprobado.

- Permisos de perfiles de modelo por usuario / perfil de usuario (15/12, laptop dev): pasó por API y en pantalla; sin probar Electron, desktop ni instalado.


Nada todavía en esta versión.

## Decisiones (15/12) — apps cliente

- **Decisión del usuario:** dos instaladores del mismo código: «Tempest» (todo) y «Tempest Cliente» (interfaz y conexión). Va en la 4.0. Sin código.
- Descartado: separar en «solo servidor» + app (quien usa una PC instalaría dos) y una app espejo en otro proyecto (cambios dobles).
- Pendiente nuevo: app cliente para celular, también en la 4.0 (decisión del usuario; antes en vX.x). Ambos en ROADMAP.md.

## Pendiente

**17/12 00:40, encargo del usuario detenido por límite semanal (3 % libre).** En orden: (1) laptop instalada: cuatro cambios en pantalla, usuario sin admin, transcripción (documento adjunto ya pasó); (2) si pasan, cerrar 4.0.0 (commit, tag, push; documentación; sin release salvo que lo pida; desktop queda sin probar, lo hará al volver); (3) motor Python, descargas < 10 GB, solo fuentes oficiales; (4) apagar la PC. La cuenta de prueba local está en la memoria del asistente.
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
- Propuesta para ARCHITECTURE.md (sin aplicar, esperando permiso). ANTES, línea 56: «Router inteligente de modelos en services/model.router/ … fallback en fallback.manager.js». DESPUÉS, añadir al final: «Las funciones de un perfil (General, Código rápido, Código pesado, Parche, Explicación, Documentos, Imagen), sus disparadores y sus alias se definen en function.registry.js; una función apagada la atiende General. profile.params.js aplica los parámetros de la función que atiende la petición.»
- Funciones de modelo y disparadores (reglas en CLAUDE.md, aprobadas 2026-12-15): al cerrar la versión, proponer su documentación en DECISIONS.md y ARCHITECTURE.md.

### Modelo faltante en perfiles automáticos
- Opciones: usar uno instalado; descargar los tres modelos de Breeze (~5 GB más). Elegida la primera (sin descargas; el usuario pidió arreglarlo). No se sustituye el modelo elegido a mano ni el de visión; sin ninguno instalado se mantiene el aviso de descarga.

### Ventana ampliada y contexto del perfil
- Elegido: desactivarla solo si el perfil bajó el contexto de ese modelo. Descartado: desactivarla en todo perfil de usuario (los valores sugeridos guardan 8192 y perderían los 16384).


### Modo Servidor/Cliente (v4.0)
- **Arquitectura elegida:** cliente delgado con su propia interfaz; datos y modelo solo en el servidor.
- **Descartadas:** cargar la interfaz del servidor (una página remota tendría acceso a IPC); backend local que reenvía la inferencia (duplica datos y usuarios).
- **Decisiones del usuario:** carpeta vinculada, modelos propios y parches solo en el servidor; bloquear versiones incompatibles; TLS después; el servidor se usa también como equipo normal; cola actual y medir.
- **Entrega 1, errores y solución:** clave de sesión fija en el código, documentos sin sesión, carpetas visibles a cualquier usuario y sin límite de intentos. Los enlaces no envían cabeceras → permiso de un minuto por archivo.


### Permisos de perfiles de modelo por usuario (v4.0)
- **Opciones:** autorizar por perfil de modelo, por usuario / perfil de usuario, o con un rol nuevo.
- **Elegida:** perfil de usuario (los de búsqueda) o, si no tiene, la lista propia del usuario; el admin usa todos. Aprovecha los perfiles que ya existen.
- **Descartadas:** lista de usuarios dentro del perfil de modelo (al exportar filtraría nombres); rol nuevo (no permite elegir perfiles).
- **Decisiones del usuario:** Breeze y Storm se autorizan como los demás; cambio rechazado si hay una respuesta en curso; cada quien ve solo sus perfiles.
- **Errores y solución:** un usuario degradado o borrado conservaba el acceso → `authMiddleware` lee `users.json`. `changeRole` anulaba la sesión del admin que hacía el cambio → se quitó.


Nada todavía en esta versión.

### Motor por función (v4.0)
- Opciones evaluadas: todas las funciones con el motor de General; motor propio opcional por función; dos motores cargados a la vez.
- Elegida: motor propio opcional (`ownEngine`), «Igual que General» por defecto: los perfiles guardados no cambian y el costo de cambiar de motor solo lo paga quien lo pide.
- Descartadas: dos motores cargados a la vez (no cabe en 6 GB y rompe el contrato de un solo modelo); guardar `engine: 'general'` (rompe a quien lee `fn.engine`).
- Errores y solución: documentos, arranque, modelo a mano y respaldo del router usaban el último motor cargado; ahora reciben el de General.
- Limitaciones: Ollama y LocalAI no reciben el tamaño de contexto; la activación solo comprueba el motor de General; la estimación de VRAM sale «desconocida» en esos motores; Imagen sigue solo con Ollama.

### Descargar LocalAI desde la app (v4.0)

- Opciones: que Tempest baje y verifique el motor llama.cpp; o que LocalAI lo baje con `backends install`.
- Elegida: Tempest. Versión 5.2.0 fija, huellas y digest en el código; se extrae con el tar de Windows (sin librerías nuevas); se guarda en APP_DATA_DIR/localai/bin.
- Descartadas: `latest` (la etiqueta se mueve), checksums bajados del mismo sitio (no protegen), Docker, incluirlo en el instalador (+214 MB).
- Limitaciones: ejecutable sin firma; el formato de `metadata.json` es interno de LocalAI y habrá que revisarlo al cambiar de versión; desinstalar Tempest no lo borra.
- Error previo resuelto: sin el motor, LocalAI lo descargaba solo en el primer chat; ahora `load` falla con aviso.
- Pendiente de permiso: documentar `localai.installer.js` y `localai.release.js` en ARCHITECTURE.md.
