Versión en curso: v4.x (lo que queda del bloque 4.0 de ROADMAP.md)

# Avance v4.x

## Estado

- **Versión en curso:** v4.x (lo que queda del bloque 4.0 de ROADMAP.md).
- **Último cierre:** v4.0.1, motor Python para imágenes y perfiles más claros (17/12/2026).
  Documentación en DECISIONS.md → "v4.0.1", ROADMAP.md, README.md, ARCHITECTURE.md y
  `claude/contratos.md`. Antes: v4.0.0, perfiles de modelo, multi-motor y servidor/cliente.
- El release de v3.2.0 quedó sin publicar.

## Hecho

- 17/12 (NEXUS): `CLAUDE.md`, `ARCHITECTURE.md` y `README.md` corregidos para describir los motores actuales (llama.cpp, Ollama, LocalAI y Python); la sesión de imágenes había supuesto que LocalAI no existía por el texto viejo de `CLAUDE.md`. `claude/contratos.md` suma el contrato de la lista de perfiles (`hardwareClass`, filtro de pantalla y pestañas solo para administrador). Pendiente de permiso: `MODELS.md` aún dice «Ollama — solo para visión».

**Generar imagen con Stable Diffusion 1.5 (en curso, sin versión asignada; lo decide el usuario).** Plan aprobado el 17/12/2026. Modelo copiado a `modelos/v1-5-pruned-emaonly-fp16.safetensors` (ignorado por git).
- Hecho (backend): función `imageGen` (registro, `kind: 'image'`, solo motor Python, disparadores por frases en `TRIGGERS.imageGen`); tarea `image-gen` en el detector (sin adjuntos y fuera del modo código); `validateModelFile` acepta otra extensión; validación de `imageGen` en `profile.store.js` (.safetensors, pasos, CFG, ancho y alto múltiplos de 8, semilla, scheduler); sidecar con `POST /v1/image/generate` (diffusers, fp16, sin safety checker, salida solo bajo `TEMPEST_IMAGE_OUTPUT_DIR`) y `/v1/unload` que libera los dos modelos; `generateImage` y `ensureRunning(needsVision)` en `python.sidecar.js`; `runImageTask` en `gpu.residency.js`; `image.generation.service.js`; cortocircuito en `chat.controller.js` (texto + enlace a `/outputs/images/<chat>/img-<ms>.png`, `[DONE].imageGen`, `trace.imageGen`); `diffusers==0.43.0` y 7 dependencias pequeñas en `requirements.txt` (marca del venv de dev actualizada a mano).
- Hecho (interfaz y documentos, 17/12): tarjeta «Generar imagen» en el editor (interruptor, modelo de `modelos/`, pasos, CFG, tamaño, semilla, muestreador), imagen en el mensaje con permiso de archivo, `.safetensors` de `modelos/` en la biblioteca, ARCHITECTURE.md (paso a paso de «cómo añadir una función») y `claude/contratos.md` → «GENERAR IMAGEN». Visto en pantalla el 17/12 (laptop, dev).
- Hecho (17/12, autorizado): descarga y verificación de los 11 JSON/txt de SD 1.5 y generación real en la laptop en dev (faro 512x512, 5,3 s, VRAM pico 2,8 GB; ver `claude/pruebas.md`). Error resuelto: `load_safety_checker=False` seguía pidiendo el feature extractor a la red.
- Hecho (17/12, autorizado): prueba en pantalla con `npm start` en la laptop (dev): imagen en el chat y al reabrirlo, chat normal tras generar, tarjeta del editor. Errores resueltos: la frase «genera una imagen…» caía en modo código automático; la imagen salía con la URL vacía por una captura en el bucle del renderizador. Breeze volvió a ser el activo y, con permiso del usuario, se borraron el perfil «Prueba imagen», los tres chats de prueba y sus imágenes de los datos de desarrollo.
- Hecho (17/12): función apagada y Python sin instalar probadas en pantalla (laptop, dev), ver pruebas.md.
- Hecho (17/12, autorizado): usuario sin permisos probado en pantalla y por API (laptop, dev): ve solo su perfil asignado, lo activa, genera y ve la imagen, y recibe 403 en todo lo de administrador. Se creó y se borró un usuario de prueba, su perfil clonado, su carpeta de datos y su imagen; Breeze quedó activo.
- Error resuelto (17/12): importar un perfil con «Generar imagen» daba MODEL_MISSING (solo buscaba .gguf); ahora busca .safetensors para esa función. Falta que el usuario repita la importación y tome las capturas del «después».
- Hecho (17/12, autorizado): modo cliente probado (laptop, dev): un cliente Electron real genera y ve la imagen. **Fallo abierto:** el enlace del chat usa el host de la petición (`req.get('host')`) y `fileLinks._privateUrl` solo redirige localhost/127.0.0.1:3005, así que un chat generado desde otro host (probado con `[::1]`, o una IP de red) sale con la imagen rota al abrirlo desde otra dirección. Propuesta: guardar siempre `http://localhost:3005` como `document.service.js` y `transcription.service.js`. Capturas del «antes» tomadas por Claude a pedido del usuario: 54A y 55A en `captura de pruebas\` (consulta: genera una imagen de a lighthouse at sunrise, photo; generada desde `[::1]` y abierta desde `localhost`); «Después» 54D y 55D tomadas con la misma consulta tras corregir. Para la Parte B se usó un cliente con puerto de depuración porque el control de escritorio no corrió (pantalla bloqueada).
- Error resuelto (17/12): el enlace del chat usaba el host de la petición; ahora siempre `http://localhost:3005/outputs/images/...` (chat.controller.js), que `fileLinks` redirige al servidor actual. Los chats guardados antes con otro host siguen rotos (sin migración).
- Decisión (17/12, revertida el mismo día): se renombró la tarjeta de visión a «Analizar imagen» y el usuario pidió dejarla como «Imagen», como estaba. Error de fondo: la tarjeta «Generar imagen» estaba oculta en los perfiles recomendados (`if (readOnly()) return null` en imageGenSection), por eso el usuario no la veía bajo «Imagen» en Breeze. Corregido: en solo lectura se muestra apagada y deshabilitada, con la nota de que se clona el perfil para activarla y elegir el modelo; alternativa no hecha: permitir activarla en el automático (cambiaría la regla de solo lectura). Sin probar en pantalla.
- Decisión (17/12): los disparadores de «Generar imagen» pasan de frases fijas a patrón verbo (crea, genera, realiza, pinta, haz, produce y sus formas con «me» o infinitivo) + hasta 2 palabras + imagen/foto/ilustración (singular o plural); «dibuja» y «dibújame» siguen como frases fijas. Descartado: solo ampliar la lista de frases (menos flexible). Límite conocido: «haz algo con la imagen» (2 palabras entre verbo y sustantivo) sí dispara; con 3 o más palabras en medio no. Probado solo con pruebas automáticas (119 + las nuevas); sin probar en pantalla.
- Decisión (17/12, aprobada por el usuario, solo Breeze): Stable Diffusion 1.5 (`sd15-fp16`, v1-5-pruned-emaonly-fp16.safetensors, 2.132.696.762 bytes) entra al perfil recomendado Breeze como `functions.imageGen` apagada, motor Python. Origen: Comfy-Org/stable-diffusion-1.5 con revisión fija 9cfd069101959ca3828bf9c04a4419870832b74f; el sha256 e9476a13728cd75d8279f6ec8bad753a66a1957ca375a1464dc63b37db6e3916 y el tamaño salen de las cabeceras X-Linked-ETag y X-Linked-Size (solo metadatos, sin descargar) y coinciden con la copia local. Cambios: models.catalog.js (EXTRA_MODELS, DOWNLOAD_INFO, etiqueta, perfil laptop), profile.service.js (_autoImageGen, _userImageGen, _keepSwitches, _withAutoImageGen para migrar perfiles ya guardados, duplicar y crear desde descargas convierten el id en ruta), image.generation.service.js (resuelve la ruta por catálogo; estado nuevo `model-missing`; aviso de apagada ya no dice que los recomendados no la incluyen), modelProfiles.js (tarjeta activable en Breeze si el modelo está descargado; lista propia de modelos de imagen `_libraryImages`). Storm no la trae (el usuario pidió solo Breeze). Contrato cambiado: los recomendados dejan de ser solo llama.cpp/Ollama; `imageGen` va por Python (prueba profile.engines.test.js actualizada). Descartado: permitir elegir otro modelo dentro del recomendado (los recomendados no se modifican; el avanzado clona o crea su perfil). Límite: otro modelo solo sirve si es de la familia SD 1.5 (SDXL, SD3.5, FLUX y Z-Image no, el sidecar solo carga StableDiffusionPipeline). «Descargar todos» en la laptop ahora incluye este modelo (2,13 GB). Errores: (1) el editor excluía de la lista de modelos de imagen los que tienen catalogId, y al entrar al catálogo el .safetensors dejó de aparecer en el clon: lista nueva `_libraryImages`; (2) la tarjeta decía «Modelo no descargado» con el archivo presente por el mismo motivo.
- Decisión (17/12, pedido del usuario): la función de visión se llama «Visión», no «Imagen» (function.registry.js, modelProfiles.js y el tipo de modelo en modelLibrary.js); revierte el intento de «Analizar imagen». La tarjeta «Generar imagen» en un perfil recomendado se pinta como las demás funciones: casilla (activable si el modelo está descargado), Motor, Modelo y parámetros visibles pero bloqueados; para eso `_autoImageGen` trae los parámetros por defecto (pasos 20, CFG 7.5, 512×512, semilla -1, muestreador del modelo) y `_withAutoImageGen` rellena los de perfiles ya guardados. Error: la primera versión de la tarjeta en Breeze solo mostraba una nota, sin parámetros; el usuario lo reportó con captura (antes: captura del usuario, tarjeta con nota y sin parámetros; falta el «después»). El interruptor de Generar imagen en Breeze quedó encendido porque el usuario lo encendió desde la ventana de prueba; no se revirtió.
- Decisión (17/12, aprobada por el usuario tras leer las reglas nuevas de CLAUDE.md «Añadir una función nueva»): (1) Storm también trae Generar imagen con su modelo recomendado; (2) un clon de un recomendado, un perfil creado desde descargas y un perfil nuevo nacen sin la función (apagada y sin modelo). El modelo recomendado vive ahora en capability.matrix.js (alias `image-gen`, provider python, ambos hardware; `resolve` lo salta como último recurso de chat), `buildAutoProfile` lo lee de ahí y se quitó la etiqueta fija de perfil laptop en el catálogo (queda «both» por la matriz). Selector del editor marca «(recomendado)» el modelo del catálogo. ARCHITECTURE.md ya traía las reglas (lo editó la otra sesión); no se tocó. Pendiente de decidir: el aviso de «apagada» manda a Configuración, que un usuario sin permisos no puede usar.
- Decisión (17/12, aprobada por el usuario): «+ Agregar modelo» acepta también .safetensors (tipo `image`, con comprobación de la cabecera safetensors en `model.library.js`; no se comprueba la familia SD 1.5, solo la leyenda «solo funcionan modelos SD 1.5»). La pestaña Modelos muestra «Mis modelos» en tres bloques con título y mensaje vacío: GGUF (chat y visión), mmproj e imagen (.safetensors); mmproj sigue reconociéndose por la arquitectura `clip` del GGUF. Visión e Imagen usan el formato de los demás bloques (interruptor, Motor, Modelo, y mmproj en Visión): la lista de Visión es plana y trae todos los GGUF que no son mmproj ni imagen (sin «Sin modelo de imagen» ni grupos; para apagarla se usa el interruptor); el mmproj se elige en su propia lista y el modelo con su mmproj tienen que ser pareja (leyenda; si se elige mal falla). El filtro de «Examinar…» de Electron (shell/main.js) incluye .safetensors: sin probar (la prueba fue en navegador, no en la ventana de Electron). Sin cambios en los recomendados.
- Decisión (18/12, aprobada por el usuario; capturas del «antes»: las dos que envió con Visión en Python sin modelo ni parámetros, pendiente anotar la consulta): Visión con el motor Python muestra el modelo («Qwen3-VL 2B (recomendado)», el único que el sidecar carga; no es elegible) y sus propios parámetros: tokens máximos (`maxNewTokens`, 1-2048), temperatura (0-2, 0 = determinista) y penalización de repetición (0.5-2); vacíos los decide Tempest (tokens según el equipo, temperatura 0, penalización 1.05). Los de llama.cpp/Ollama (capas en GPU, contexto, flash attention, KV cache) se rechazan en Python y `maxNewTokens` solo vale en Visión con Python (`profile.store.js`). El sidecar acepta `temperature` y `repetition_penalty` (`do_sample` solo si temperatura > 0); `vision.service.js` los toma de la función Visión del perfil de usuario activo cuando el origen es «editado». Elegir otros modelos para Python (carpetas de Hugging Face) queda fuera: no se propuso aún como versión.
- Incidencia (18/12): la prueba en pantalla pegó contra la app del usuario (Electron `npm start` ya abierta, dueña del puerto 3005 y con código viejo) y no contra mi backend, porque el puerto está fijo; ahí se vio el diseño bien pero el guardado falló con «parámetro desconocido». Borré el clon de prueba que creé por la API y el almacén quedó igual que antes; detuve mis dos backends por PID. Falta probar el guardado en pantalla con el código nuevo.
- Incidencia abierta (18/12): el usuario reporta que en el editor de perfiles, al cambiar un modelo, la vista vuelve arriba (a General). No se reprodujo con un navegador Edge aislado (1583x992, NEXUS, dev, backend propio, clon de Breeze): la posición del scroll (`.settings-content`) se mantuvo al cambiar el motor de Explicación, apagar y encender Documentos, y al cambiar el modelo en General, Código pesado, Documentos y Explicación; además un cambio de modelo con la función ya configurada no redibuja el editor (solo lo hace al elegir el primer modelo, `loadInfo(..., true)`). No se tomaron capturas del «antes» porque no hay salto que mostrar; no se editó código. Falta que el usuario indique la acción exacta (función, qué cambia y si es en la app de escritorio Electron o en el navegador) para reproducirlo; el arreglo propuesto (guardar y restaurar el scroll en `renderEditor()`, como ya hace `sidebar.js`) sigue sin aplicarse.
- Error resuelto (18/12): el selector de mmproj del editor de perfiles salía vacío («No hay ningún archivo mmproj») aunque el archivo ya estaba en la lista de modelos. Causa: el editor carga la biblioteca una sola vez en `openEditor` y, al volver a la pestaña Perfiles con el editor abierto (`showSubtab`), se redibujaba con esa lista vieja; el usuario había agregado el mmproj desde la pestaña Modelos con el editor abierto. Arreglo (`modelProfiles.js`): `loadLibrary()` extraída de `openEditor` y, al volver a Perfiles en vista de edición, se recarga la biblioteca (si la recarga falla o llega vacía se conserva la anterior) y se redibuja el editor conservando el borrador sin guardar. Capturas: «antes» = captura del usuario del selector mmproj vacío en un perfil con `Llava 1.6 7B Q4`; falta la del «después» con la misma vista (consulta: ninguna de chat, pantalla de Configuración → Modelos → Perfiles → Visión). Visto también: «Quitar de la lista» en un modelo de la carpeta de Tempest solo lo oculta y no hay botón para restaurarlo (se recupera con «+ Agregar modelo»); propuesta pendiente de decisión del usuario.
- Error resuelto (18/12): con Visión por Ollama y modelo propio (GGUF + mmproj), adjuntar una imagen mostraba la tarjeta genérica «Análisis de imágenes no disponible… instala Ollama» aunque Ollama estaba instalado. Causa: el modelo `tempest-vision-<hash>` (sale de las rutas y tamaños de la pareja) no estaba registrado en Ollama (`getMissingVisionRequirement()` = `registration`) y la tarjeta usaba el mismo texto para `registration`, `files`, `ollama` y `none`; el registro es manual (botón en Configuración). Arreglo: tarjeta propia para `registration` y `files` (`frontend/ui.js`), mismo texto en el aviso guardado del servidor (`chat.controller.js`) y bloque «Registrar en Ollama» en el editor de Visión del perfil activo, solo administrador (`modelProfiles.js`: `visionRegisterBlock`, `refreshVisionRegister`, consulta cada 3 s mientras registra). Capturas: «antes» = las dos del usuario (tarjeta genérica y editor con Llava 1.6 7B Q4 + llava-1.6-mmproj); consulta: «analiza la imagen dime qué ves» con una imagen PNG adjunta, perfil Breeze (clon); falta el «después» del usuario. Nota: el usuario registró el modelo mientras tanto (`ollama list` ya muestra `tempest-vision-…`), así que el estado real hoy es «Registrado».
- Cambio (18/12) por petición del usuario: el editor de perfiles conserva el scroll al redibujarse (`renderEditor`, `modelProfiles.js`: guarda el `scrollTop` de `.settings-content` antes de `replaceChildren` y lo restaura, otra vez en el siguiente cuadro). El usuario reporta que al añadir o cambiar un modelo vuelve hasta General; no se pudo reproducir en el navegador aislado (ni antes ni después del cambio hubo salto), así que no hay capturas del «antes» propias y el cambio es preventivo. El usuario debe confirmar en su app (ventana Electron) y tomar «antes/después» si sigue ocurriendo.
- 18/12: enviadas por Remote Control a la sesión nueva del escritorio las instrucciones (actualizar `work` hasta `093e548`, actualizar el motor Python, pruebas de desktop, pendientes de la 4.0 y descarga con permiso de los modelos de imagen y video); sin respuesta ni confirmación de lectura. Video (revisado solo lectura en NEXUS): diffusers 0.43.0 trae `WanPipeline` y carga transformer y VAE sueltos; el umt5 `fp8_scaled` de ComfyUI probablemente no cargue (sin probar), falta `ftfy`, y Tempest no tiene función de video.
- Cambio (18/12) pedido por el usuario y aprobado: carpeta de modelos movible desde Configuración → Modelos → Modelos (solo administrador): revisar, usar, restablecer y reiniciar. Decisiones aprobadas: Configuración gana a `MODELS_DIR`; con carpeta propia no se descarga nada solo; la app solo apunta, no mueve archivos; carpeta no disponible solo avisa; los modelos ocultos siguen ocultos. Se aplica al reiniciar (modelos cargados y descargas en curso). Análisis previo con Claude Opus 5.5. Sin probar: ventana de Electron (selector de carpeta y «Reiniciar ahora»), registro en Ollama tras cambiar, disco desconectado en pantalla, modo cliente, usuario sin administrador en pantalla, desktop e instalador. El texto «se descargan solos en el primer arranque» de «Modelos locales» no menciona la carpeta propia. `modelos/video-wan2.1/*.part` aparece en git como sin seguimiento: no incluir en commits.
- 18/12 NEXUS: laptop actualizada a `fb5666a` (v4.0.1.24, hecho en indomita): el modelo de chat solo se descarga al arrancar si se eligió en el instalador. Verificado en la laptop: con carpeta vacía y sin esa elección no se descarga nada al arrancar. Whisper y nomic tampoco (están en el grupo `general` del catálogo, así que el filtro de `server.js` ya los excluía; lo dicho antes sobre que bajaban solos estaba mal). Siguen desactualizados el texto de «Modelos locales» («se descargan solos en el primer arranque») y, por revisar, `claude/contratos.md`.
- 18/12 NEXUS: fase 1 de «Crear video» (viabilidad, script suelto): Wan 2.1 1.3B genera video en la laptop (512×288, 17 fotogramas, 10 pasos, 55 s, VRAM pico 2.80 GiB). `umt5` fp8_scaled funciona con una capa propia. Configuración y tokenizer (21 MB) de `Wan-AI/Wan2.1-T2V-1.3B-Diffusers`, revisión `0fad780a`. Modelos en `E:\\Proyectos\\IA\\modelos\\video-wan2.1`. La app sigue sin la función; versión sin asignar. Segunda prueba: 33 fotogramas y 25 pasos, 125 s, VRAM 2.91 GiB, aspecto fotográfico.
- 18/12 NEXUS: fase 2 de video (motor): `video_jobs.py` y endpoints de trabajos (crear, estado, cancelar) en el sidecar, `videoConfig` en `python.release.js`, descarga y `videoConfigReady` en `python.runtime.js`, `startVideo`/`videoStatus`/`cancelVideo` en `python.sidecar.js`. Probado desde Node. Corregido de paso: una ruta de salida en otro disco daba 500 (también en imagen). Pendiente: fases 3 a 6 (perfiles, chat, editor, descargas, pruebas); ARCHITECTURE.md con permiso.
- Decisión (18/12, del usuario): Z-Image entra como recomendado solo en Storm, apagado, y va antes de la fase 3 de video; lo integra el escritorio. Hasta que suba a work, en la laptop no se editan el sidecar, profile.*, image.generation.service.js ni modelProfiles.js. Falta su commit.
- Decisión (18/12, del usuario): cada equipo usa solo sus modelos. Storm (desktop): Z-Image (imagen) y Wan 2.2 TI2V-5B (video). Breeze (laptop): SD 1.5 (imagen) y Wan 2.1 1.3B (video). Wan 2.2 aún no está soportado en el motor; va después de Z-Image.
- 18/12 NEXUS: adelantado de la fase 3b de video, sin tocar los archivos del escritorio: `video.generation.service.js` con sus pruebas, `[PROGRESS]` en `api.js` y `chat.js`, reproductor en `messageRenderer.js`, `fileLinks.js` y `chat.css`. Falta conectarlo a `chat.controller.js`, que necesita la fase 3a (espera a Z-Image).
- Pendiente: probar desktop e instalador, botones Instalar/Cancelar, servidor en red con IP real y un usuario sin perfil asignado; repetir en pantalla exportar e importar con «Generar imagen» (capturas del «después» del usuario); FLOW.md y MODELS.md (solo con permiso); documentos de cierre y versión (la decide el usuario).
- Decisiones: generar siempre en serie (sin modo paralelo, 6 GB); el chat guarda texto + enlace absoluto y `messageRenderer.js` dibuja la imagen debajo de cualquier enlace a `/outputs/images/<chat>/*.png`, también al recargar el historial; `safety_checker` desactivado (uso local, modelo propio); Stable Diffusion rinde mejor con prompts en inglés (el mensaje se pasa tal cual, sin traducir).

- 18/12 NEXUS: «Crear video» conectada (fases 3 a 6): disparadores, perfiles (Breeze con Wan 2.1 apagada; Storm sin modelo de video hasta que haya Wan 2.2), piezas en la biblioteca, descarga opcional de 9,8 GB, chat y editor. Probado en la app de desarrollo (navegador), 143/143. Sin probar: ventana de Electron, instalador, desktop, descarga real de las piezas, cancelar desde el botón Detener, modo cliente. ARCHITECTURE.md pendiente de permiso.
- 18/12 NEXUS: tras traer v4.0.1.31 a .34, Wan 2.1 y SD 1.5 siguen generando desde el chat (dev, sin pantalla): video 164 s, imagen 4,9 s, 147/147.
- 18/12 NEXUS, pendiente para otro día: probar en la laptop «Sonido para video» (MMAudio, 10,7 GB; copiar `audio-mmaudio` del escritorio a la carpeta de modelos para no gastar datos; 5,84 GB de VRAM medidos en desktop, la laptop tiene 6) y el botón de bocina. Sin probar.
- 21/12 NEXUS (aprobado por el usuario, análisis con Claude Opus 5.5): MMAudio sale como descarga opcional en Modelos de la laptop (campo `optional` en `models.catalog.js`, sección propia en `settings.js`, excluido de «Descargar todos»). Breeze sigue sin modelo de sonido; para usarlo hay que clonar el perfil y activar «Sonido para video». Whisper pasó a carpeta fija de fábrica con respaldo en la elegida. Sin probar en pantalla.
- 18/12 NEXUS, revisión de código de v4.0.1.31 a .34 (solo lectura, sin reproducir en la app, sin el código de terceros): (1) con el motor Python listo no hay botón para actualizarlo, así que «Actualiza el motor Python» no se puede cumplir sin quitarlo; (2) los paquetes del sonido solo se instalan con el motor si además está Z-Image o Wan 2.2, y no se instalan si MMAudio se descarga antes que el motor; (3) mezclar piezas de Wan 2.1 y 2.2 falla después de generar varios minutos; (4) el editor acepta tamaños múltiplos de 16 y Wan 2.2 exige 32; (5) la voz de la bocina sigue al cambiar de chat. Ninguno corregido.
- 18/12 NEXUS: documentos. Los cinco arreglos de v3.2.1 ya están en v4.0.0.4 (ROADMAP.md aún los lista). Sigue abierto, reproducido hoy: pedir análisis con «lee… analisalo», «analisa…», «revisa…» o «explícame el pdf que te mandé» respondía «No encontré…». Corregido el mismo día (plan con Claude Opus 5.5, aprobado): 7 de 7 en dev sin pantalla, 149/149. Consulta para las capturas antes/después: «lee el documento y analisalo». Probado después en la ventana de Tempest (NEXUS, dev): pasó; hay captura del después. Sin probar: instalador, desktop.
  - Fallo nuevo (NEXUS, dev, sin corregir): con un segundo documento largo, «ahora explícame que habla este documento» no cuenta como global y el 3B repite la respuesta anterior sobre el otro documento. Capturas del antes tomadas. Detección corregida (151/151); respuesta en la app sin probar. Causa del historial reproducida el 19/12 con los archivos reales y corregida (sin historial al adjuntar un documento nuevo tras otro): 3 de 3 en dev sin pantalla, 152/152. Sin probar en la ventana. Consulta antes/después: «ahora explícame que habla este documento».
  - Comparar documentos (pedido como crucial): al pedir comparación entran los dos; 154/154, probado en dev sin pantalla. Consulta: «compáralo con el anterior». Sin probar en la ventana.
  - Comparación en dos pasos (resumen por documento y luego comparar) para que el 3B no mezcle: probado en dev sin pantalla, 156/156, 29–36 s. Sin probar en la ventana.
- 18/12: comparación de Tempest con las 7 funciones «empresariales» y con otras apps (análisis con Claude Opus 5.5). Con permiso del usuario, las ideas nuevas pasaron a `ROADMAP.md` → vX.x «Uso profesional», sin versión asignada. Hallazgo sin reproducir: `userId`, `projectId` y `chatId` se usan como rutas sin validar (riesgo en modo servidor). Sin código tocado.

- Ubicación propia por modelo (21/12, NEXUS, dev): implementada con las respuestas 1A 2A 3A 4A (todos los modelos de datos, sin rutas de red, aviso en cada «Descargar», la ubicación se conserva al cancelar; margen libre 1 GB). 170/170 pruebas automáticas; en pantalla **sin probar**.

- Botones Crear imagen y Crear video (21/12, NEXUS, dev): implementados con `config.forceFunction`, siempre pulsables con aviso del servidor, API_VERSION 2. 177/177 pruebas automáticas; en pantalla **sin probar**. Falta documentar en contratos.md y ARCHITECTURE.md (con permiso).

- Crear video con el botón (21/12, NEXUS, dev): generó el video y avisó que «Sonido para video» está apagada en Breeze (comportamiento esperado). Falta probar el video con audio en un perfil clonado con MMAudio.

- Doblaje de voz (21/12, NEXUS, solo diseño, sin código): será la siguiente función tras el cierre. Decisiones del usuario sobre la interfaz: entrada «Doblar audio» en el menú «+»; panel en tres pasos (configurar, revisar traducción opcional, resultado) como el del transcriptor; varios idiomas destino a la vez, limitados a los que habla el modelo de voz; voz original (clonada) como predeterminada, más voz de biblioteca y muestra subida, con «Escuchar muestra» antes de elegir; al pulsar «Continuar» se abre el explorador para elegir el destino; salida video con la pista nueva o solo audio; nombre igual al original y, si existe, número estilo Windows « (2)»; con varios idiomas, una subcarpeta por idioma; el trabajo sigue en segundo plano con barra, minimizar y cancelar. Sin decidir: si el chat queda usable con cola mientras dobla (recomendado) y si la revisión es una pestaña por idioma. Riesgo anotado: clonar voces sin permiso.

- Modelos para el doblaje (21/12, NEXUS): Chatterbox Multilingual V3 (MIT) descargado por el usuario en `D:\Descargas\voz\chatterbox-v3\` (8 archivos, 3,1 GB; tamaños y sha256 de los 4 grandes verificados contra Hugging Face); no se verificó que `s3gen_v3` sea el par del T3 v3. Candidato de traducción: TranslateGemma 4B Q4_K_M de `42ailab` (2375 MB, licencia Gemma, sha256 `7f7357c14abd…`), aún sin descargar ni integrar. Qwen3-TTS 0.6B queda como alternativa. Todo sin probar con `node-llama-cpp` ni con Python.

## Dónde se probó (v4.0.1)

| Prueba | Desktop (indomita) | Laptop (NEXUS) |
|---|---|---|
| Motor Python: instalación, imagen en GPU, fallo y recuperación, sidecar | sin probar | pasó (dev) |
| Perfiles: motor por función, parámetros con el primer modelo, modelo vacío al activar | sin probar | pasó (dev e instalada) |
| Recomendados con modelo faltante (Storm), interruptor de recomendados de otro equipo, Eliminar | sin probar | pasó (instalada) |
| Usuarios sin administrador: perfiles asignados y sin botones de gestión | sin probar | pasó (instalada) |
| Pestaña Modelos solo para administrador; clic en la fila para activar un perfil | sin probar | sin probar (corregido, no visto en pantalla) |
| Documentos: troceo corregido (53A → 53D) y `npm run probar` 11/11 | sin probar | pasó (dev e instalada) |
| Botones Instalar/Cancelar/Quitar del motor Python, modo paralelo, build empaquetado con Python | sin probar | sin probar |
| Pruebas automáticas (`node --test` en backend, 18/12, v4.0.1.22) | pasó, 133 de 133 (dev) | sin dato en esta tabla |
| Arranque y migración de `models-localai/` a `modelos/` (18/12, `npm start`) | parcial: arranca; no migra porque `.env` fija `MODELS_DIR` a la carpeta vieja | sin dato en esta tabla |
| Sin descarga obligada del modelo de chat al arrancar (18/12) | sin probar en pantalla (`node --test` 133 de 133) | sin probar |
| Instalación del motor Python (18/12) | pasó (dev) | pasó (17/12, dev) |
| Z-Image Turbo Q8 con guion suelto (18/12, fuera de Tempest) | pasó: 1024x1024, 160,9 s, VRAM pico 7,75 GiB | sin probar |
| Z-Image por el motor Python editado (18/12, sin Tempest) | pasó: 45,2 s la primera y 26,9 s la segunda | sin probar |
| Z-Image integrado: catálogo, recomendado Storm, editor (18/12) | `node --test` 138/138; en pantalla sin probar | sin probar |
| Orden en desktop (18/12): 1) traer `d5b05d3` (hecho) · 2) `gguf`/`accelerate` y prueba de Z-Image en pantalla · 3) guardado · 4) Wan 2.2 fuera de Tempest | en curso | sin probar |
| Z-Image en pantalla, Storm: botón de descarga (cancelado) e imagen desde el chat (18/12) | pasó (dev) | sin probar |
| Wan 2.2 TI2V-5B fuera de Tempest, 832×480×49: 201 s, 6,81 GiB (18/12) | pasó (guion suelto) | no aplica |
| Wan 2.2 TI2V-5B fuera de Tempest, 1280×704×49: 391 s, 7,97 GiB (18/12) | pasó (guion suelto) | no aplica |
| Wan 2.2 integrado, Storm: botón de descarga (cancelado) y video desde el chat, 372 s (18/12) | pasó (dev) | Wan 2.1 sin probar tras el cambio |
| Wan 2.2, 832×480×121 desde la app: genera (694 s) pero el chat da «aborted due to timeout» y no lo muestra (18/12) | parcial · pendiente de corregir | sin probar |
| MMAudio fuera de Tempest sobre video de 2 s: 71 s, 5,84 GB (18/12) | pasó (guion suelto; falta que el usuario lo escuche) | no aplica |
| «Sonido para video» en la app, Storm, 49 fotogramas: video con audio, 391 s (18/12) | pasó (dev; escuchado por el usuario) | sin probar |
| Botón de bocina (leer respuestas) (18/12) | pasó (dev; confirmado por el usuario) | sin probar |
| Video de 121 fotogramas 832x480 con sonido, perfil clonado: 5 s, 400 s (18/12) | pasó (dev) | sin probar |

Sin probar: en desktop, todo lo de pantalla y GPU; segundo equipo en red y firewall, modelo de visión distinto de llava y el
binario real de NeMo Speech.

## Pendiente

- **Motor Python (siguiente):** probar en pantalla Instalar/Cancelar/reanudar/Quitar, el cierre normal de
  Electron con el sidecar vivo y el desktop. Margen de VRAM justo en 6 GB (5,9 de 6,1 GiB usados en el
  pico): vigilar imágenes grandes. OCR alternativo en Python, fuera de este incremento.
- **Lista del bloque 4.0:** ROADMAP.md → "v4.0" (OCR alternativo, TLS, Tempest Cliente, app para
  celular, perfiles por especialidad, Vendaval y Tempestad, y demás).
- **Por decidir (motor por función):** pasar el contexto a Ollama y LocalAI, títulos con cualquier motor,
  aviso de motor no disponible e Imagen con LocalAI (17/12: LocalAI no publica backend de difusión para Windows, ver Borrador para DECISIONS.md).
- **Abiertos sin reproducir:** "CUDA error" con KV cache Q8_0 (una de ocho) y estado "Error · Breeze".
- **Ofertas sin respuesta del usuario (17/12), sin mover a ninguna versión:** (1) que `npm test`
  ejecute las 110 pruebas de `backend/tests` (hoy imprime «no test specified»); (2) sumar a
  `esperados.json` tres preguntas más sobre el podcast y el documento largo; (3) renombrar la cabecera
  «Inactivo» a «En espera» tras analizar una imagen; (4) incluir los datos de idioma de Tesseract
  (`eng.traineddata`, `spa.traineddata`) de forma ordenada en vez de depender de la carpeta de
  trabajo; (5) aviso de actualización del motor (falta elegir versión); (6) fusionar
  `chat-docs.pending.test.js` en `chat-docs.test.js`; (7) la descarga a medias
  `llava-v1.6-mistral-7b.Q4_K_M.gguf.part` en la carpeta de modelos instalada, que puede sobrar.
- **Menores:** el log muestra parámetros que LocalAI no usa; el log imprime
  `[CONFIG] hardwareProfile: 'desktop'` en la laptop (sin investigar); la nota de Imagen sin modelo en
  los recomendados solo sale con sesión de administrador; la respuesta visual se rotula con el modelo
  de chat y la cabecera dice «Inactivo» tras analizar una imagen.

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

### Ubicación propia por modelo (v4.0.1.43)
- Elegida: mapa `modelLocations` en `app-settings.json`, resuelto en un solo módulo (`model.locations.js`). Prioridad propia > elegida > fábrica; los mmproj heredan la del modelo principal; Whisper y los programas no se mueven.
- Descartadas: reutilizar `model-library` (mezcla modelos libres con los del catálogo) y enlaces de Windows (junction), porque requieren permisos y ocultan dónde están los archivos.
- Decisiones del usuario: todos los modelos de datos, sin rutas de red, aviso en cada «Descargar», ubicación conservada al cancelar; margen de 1 GB libre.
- Límites: cambiar la ubicación solo afecta a lecturas nuevas (no a un modelo ya cargado o registrado en Ollama); un disco desconectado deja el modelo «no disponible»; un perfil clonado de Breeze nace sin modelo de sonido.

### Botones Crear imagen y Crear video: modo forzado (v4.0.1.44)
- Contexto: los dos botones del menú «+» eran marcadores desactivados; imagen y video solo salían con la frase disparadora.
- Elegida (análisis con Claude Opus 5.6): campo opcional `config.forceFunction: imageGen | videoGen` en `POST /chat`, validado en `FORCEABLE_KEYS` (`function.registry.js`) y resuelto en `pickMediaFunction` (`task.detector.js`) desde `chat.controller.js`. Gana al modo código, salta memoria de datos, parches de proyecto y documentos del chat, y respeta los avisos de función apagada o sin modelo (nunca cae en General). Botones siempre pulsables (decisión del usuario): el aviso sale del servidor al enviar. Con el modo activo el texto va literal: la frase disparadora solo se quita si está al inicio. `API_VERSION` pasa de 1 a 2 para que un cliente nuevo no use un servidor viejo que ignoraría el campo.
- Descartadas: anteponer «crea una imagen de» desde el frontend (altera el historial y falla en modo código), campo suelto en el cuerpo (obliga a tocar las dos ramas de `api.js`), endpoint propio (duplica SSE, historial y cancelación), forzar dentro de `detect()` (el controlador decide antes) y botones grises según el estado (el usuario eligió pulsables con aviso).
- Límites: 400 `force_function_invalid` y `force_function_files` (solo texto); usuarios sin administrador ven «Actívala…» aunque solo un administrador puede; Reintentar y Editar siguen desactivados; detener la generación de imagen no la cancela de verdad. La calidad (tamaño, pasos, fotogramas) sale del perfil activo, no del prompt; sus topes del editor son fijos (imagen hasta 1024, video hasta 1280 y 121 fotogramas) y limitan a equipos mayores: pendiente de backlog.
- Prueba (21/12, NEXUS, dev): el botón de video generó con el perfil Breeze y avisó que «Sonido para video» estaba apagada. Sin probar: video con audio, escritorio, instalador y cliente contra servidor viejo.

### Comparación de documentos en dos pasos (v4.0.1.40 a .42)
- Elegida: un resumen por documento (`summarizeForCompare`, sin historial ni memoria, 450 tokens) y luego la comparación de los resúmenes, con eventos de progreso `docs-compare`. Si un resumen falla, se compara en un paso. Reconoce «los 3» y «tres».
- Motivo: un modelo de 3B mezclaba los documentos al compararlos de una vez. Límite actual: `MAX_COMPARE_DOCS=3`, fijo; pendiente decidir si se calcula desde el contexto real del equipo. El 3B aún inventa detalles en los resúmenes.
- Sin probar: Ollama y LocalAI, botón de detener durante los resúmenes y comparar 3 escribiendo «los 3» en ventana.

### Whisper en carpeta fija y MMAudio opcional (v4.0.1.41)
- Elegida: `getWhisperModelPath()` busca primero en la carpeta de fábrica y luego en la elegida; Whisper no sigue la ubicación propia. MMAudio pasa a descarga opcional fuera del escritorio (`OPTIONAL_ELSEWHERE`, `isDownloadAllCandidate`), fuera de «Descargar todos»; se usa en un perfil clonado con «Sonido para video». Licencia CC BY-NC 4.0 (solo uso no comercial).
- Error resuelto: se supuso que Whisper dejó de leerse por un cambio de nombre; en realidad la laptop leía otra carpeta.

### Aviso de descarga parada y refresco del panel de Modelos (v4.0.1.42)
- Elegida: tras 20 s sin avance se muestra «sin avance desde hace N s, comprobando…» en amarillo y se re-consulta el catálogo cada 5 s; al reabrir Configuración con Modelos visible se reactiva el refresco. Causa del «congelado»: al cerrar se detenía el refresco y al reabrir nadie lo reactivaba. Sin probar cortando la red.

### Crear video y Sonido para video (v4.0.1.26 a .35; completar contra el código al cerrar)
- Elegida: Wan 2.1 1.3B en el motor Python (trabajos con progreso y cancelación en el sidecar), función `videoGen` con perfiles, editor, descarga opcional de 9,8 GB y reproductor en el chat; Wan 2.2 TI2V-5B recomendado de Storm; «Sonido para video» con MMAudio (5,84 GB de VRAM medidos en el escritorio; la laptop tiene 6).
- Decisión del usuario: cada equipo usa solo sus modelos. Medido en la laptop: 512×288, 17 fotogramas, 10 pasos, 55 s y VRAM pico 2,80 GiB; en pantalla 33 fotogramas en 129 s y 164 s en otra prueba.
- Sin probar: video con audio en la laptop, escritorio con Wan 2.2 y sonido en el instalador.

### Generar imagen con Stable Diffusion 1.5 (sin versión asignada)

- **Contexto:** el usuario descargó `v1-5-pruned-emaonly-fp16.safetensors` y quiso que Tempest cree imágenes con el mismo esquema de perfiles de v4.0 (función nueva con su motor, modelo y parámetros propios).
- **Elegida:** función `imageGen` en `function.registry.js` (`kind: 'image'`, solo motor Python, sin alias, `whenOff: 'notice'`); el sidecar FastAPI genera con `diffusers` 0.43.0 (`StableDiffusionPipeline.from_single_file`, fp16, attention slicing, sin safety checker). Disparador por frases en el mensaje (decisión del usuario). Los 11 archivos de configuración de SD 1.5 (~1,6 MB) se bajan de huggingface.co con revisión fija y sha (decisión del usuario, opción A). Siempre en serie: el chat sale de la GPU mientras se genera (`gpu.residency.runImageTask`).
- **Descartado / no hecho:** modo paralelo (6 GB no alcanza); traducir el prompt al inglés (se pasa tal cual); LocalAI como motor de imagen: consultado el registro `quay.io/go-skynet/local-ai-backends` el 17/12 (solo metadatos, sin descargar), para Windows solo hay `llama-cpp` (~77 MiB) y `localai-proxy`; `stablediffusion-ggml` y `diffusers` existen solo para Linux (CPU, CUDA 12, ROCm, Intel, l4t) y el backend de difusión usa GGUF, no .safetensors. Con LocalAI 5.2.0 en Windows no se pueden generar imágenes; quedaría reabrirlo si publican el backend para Windows; recomendados sin la función (Breeze/Storm no la incluyen, el aviso de apagada manda a clonar).
- **Ollama como motor de imagen (17/12):** descartado por ahora. Las notas de versiones de Ollama muestran generación de imágenes experimental desde la v0.14.0 (enero 2026, macOS y Linux con CUDA, sin Windows) y la v0.32.6 (4/8/2026) la quitó "temporalmente"; la instalada es la 0.40.23. Reabrir si la vuelven a publicar para Windows.
- **Modelos de imagen mayores para el desktop (12 GB), cifras aproximadas de la web del 17/12, sin medir y sin descargar nada:** Z-Image Turbo 6B (bf16 ~12,3 GB y ~13,5-16 GB de VRAM, no cabe; fp8 ~6 GB y GGUF Q5_K_M ~5,5 GB sí; pide además Qwen3-4B ~8 GB en bf16); FLUX.2 Klein 4B (~8 GB, Apache 2.0, cómodo) y 9B (16 GB mínimo en fp16, GGUF Q4 ~5 GB y Q8 ~10 GB, licencia no comercial); SD 3.5 Large ~8B (fp8 ~11 GB según NVIDIA, GGUF Q4 5,1 GB, Q5 6,1 GB, Q8 9,1 GB, más T5 ~2,75 GB en Q4). Lo prudente para el desktop sería Z-Image Turbo en fp8/GGUF o FLUX.2 Klein 4B. Habría que añadir el pipeline de cada modelo al sidecar y su tarjeta de parámetros; cada descarga de 5 a 15 GB exige permiso del usuario y su límite de datos. SD 1.5 sigue sin probarse en el desktop.
- **Reglas del usuario para esta línea:** no desinstalar ni borrar el motor Python/venv (costoso con datos móviles); LocalAI ya está instalado como motor (v5.2.0), no suponer lo contrario; el menú de perfiles no se toca más allá de lo necesario; leer `CLAUDE.md` al inicio y documentar aquí al mismo tiempo que se implementa.
- **Errores y cómo se resolvieron:** (1) `load_safety_checker=False` seguía pidiendo el feature extractor a la red: se carga con `safety_checker=None, feature_extractor=None, requires_safety_checker=False`. (2) La frase «genera una imagen…» caía en modo código automático: el controlador ahora solo se salta la función si el usuario fijó el modo código (`effectiveConfigMode`). (3) El enlace del chat era relativo y el renderizador solo enlaza `https?://`: se hizo absoluto con el host de la petición, y eso rompía la imagen al abrir el chat desde otro host (`fileLinks._privateUrl` solo redirige localhost/127.0.0.1:3005): ahora siempre `http://localhost:3005`, como `document.service.js` y `transcription.service.js`. (4) La imagen no se veía al reabrir el chat: el renderizador la dibuja desde el enlace; quedó fuera `addGeneratedImage`. (5) La imagen salía con `src` vacío por capturar `parts[i + 1]` dentro de una promesa en un bucle: se guarda en una constante. (6) La marca de requirements del venv de dev hacía `isInstalled()` falso tras añadir dependencias: se actualizó a mano (el usuario instala desde la app). (7) Importar un perfil con la función daba MODEL_MISSING porque `_findInModelsDir` solo aceptaba .gguf: ahora recibe la extensión.
- **Limitaciones conocidas:** Stable Diffusion 1.5 rinde mejor con prompts en inglés; sin safety checker; un tamaño mayor a 1024x1024 o falta de VRAM devuelve error (422/507); el modelo `.safetensors` solo se lista si está suelto en `modelos/`; en el desktop (RTX 4070) todo sigue sin probar.
