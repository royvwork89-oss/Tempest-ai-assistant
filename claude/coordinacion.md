# Coordinación de chats (coordina: chat «Tempest funcionalidades»)

## Reglas
- Antes de editar, comprobar la tabla de reservas. Un archivo reservado no se toca: se pide al coordinador.
- Archivos compartidos (chat.controller.js, server.js, frontend/app.js, api.js, index.html, apiVersion.js,
  models.catalog.js, contratos.md): anotar la reserva aquí antes de editar y liberarla al terminar.
- avance.md y pruebas.md: solo ediciones puntuales en la propia entrada, nunca reescribir.
- Un solo chat a la vez usa GPU, puerto 3005, la app abierta o el venv de Python. Anotar el turno.
- Git: solo si el usuario lo pide, un chat a la vez, por ruta y solo archivos propios.
- Datos móviles (23/12): no descargar nada pesado; 1 GB ya es pesado. Ninguna descarga sin permiso, indicando el tamaño.
- Informar al coordinador (mensaje corto) cuando el usuario decida o apruebe algo en el chat, al terminar una entrega y al quedar bloqueado.
- Solo NEXUS. Lo de desktop (indomita) va a la cola hasta que el usuario avise.

## Responsables
| Chat | Área | Archivos propios |
|---|---|---|
| Pendientes de análisis de documento | documentos y archivos de contexto | services/chatdocs/, services/context/, context.controller.js, attachment.service.js |
| Integración modelo generación de imágenes | doblaje | services/dubbing/, python/sidecar/, dubbing.js, profiles/, model.downloader |
| Nuevo (sin crear) | cliente-servidor y seguridad | routes/, middleware/, network.service.js, auth, memory.service.js, shell/ |
| Nuevo (sin crear) | QA: pruebas y capturas; no edita código | claude/pruebas.md, `captura de pruebas/` |

- Usuario: decide alcance y aprueba. Coordinador: orden, reservas, turnos y conflictos.
- Cada desarrollador entrega a QA: qué cambió, cómo probarlo y la consulta del antes/después.
- El «antes» se captura antes de editar. Si QA falla algo, vuelve al desarrollador dueño del archivo.
- Revisor: subagente que lanza el coordinador antes de cada guardado; informa, no edita.

## Orden
1. Guardado intermedio del doblaje (cuando el usuario lo pida); hasta entonces nadie toca sus archivos.
2. Documentos: fase 1 de contexto.
3. Cliente-servidor/seguridad: puede ir en paralelo con 2 desde que 1 esté hecho, sin context.controller.js.
   Decisión del usuario (23/12): no edita código hasta el paso 1.

## Reservas
| Archivo | Chat | Desde | Liberado |
|---|---|---|---|
| frontend/modules/messageRenderer.js | Documentos (respuesta vacía, aprobado) | 23/12 | 23/12 (sin commit) |
| backend/controllers/chat.controller.js | Documentos (fase 1 aplicada, en QA) | 23/12 | 23/12 (sin commit; 304 pruebas) |
| backend/services/localai.service.js | Documentos (fase 1 aplicada, en QA) | 23/12 | 23/12 (sin commit; 304 pruebas) |
| backend/config/buildSystemPrompt.js | Documentos (fase 1 aplicada, en QA) | 23/12 | 23/12 (sin commit; 304 pruebas) |
| frontend/ui.js | Documentos (fase 1 aplicada, en QA) | 23/12 | 23/12 (sin commit; 304 pruebas) |
| claude/contratos.md | Documentos (fase 1 aplicada, en QA) | 23/12 | 23/12 (sin commit; 304 pruebas) |
| backend/middleware/ (localOnly, validateIds, projectImport), utils/pathSegment.js, services/fileOwner.service.js, tests/security.* | cliente-servidor/seguridad (nuevos, sin conectar) | 23/12 | 23/12 (sin commit; 314 pruebas; falta «después» de QA) |
| chat.controller.js, claude/contratos.md (en espera: entra cuando Documentos libere) | cliente-servidor/seguridad | 23/12 | 23/12 (sin commit; 312 pruebas; falta «después» de QA) |
| chat.routes.js, context.routes.js, auth.routes.js, document.routes.js, transcription.controller.js, document.controller.js, fileAccess.middleware.js, memory.service.js, auth.service.js (fallos 3-5) | cliente-servidor/seguridad | 23/12 | 23/12 (sin commit; 312 pruebas; falta «después» de QA) |
| context.routes.js, chat.routes.js, localOnly.middleware.js, contratos.md, tests/security.* (fallos 1-2) | cliente-servidor/seguridad | 23/12 | 23/12 (sin commit; 314 pruebas; falta «después» de QA) |
| memory.service.js, chat.controller.js, fileOwner.service.js, frontend/modules/modals.js, contratos.md, tests/security.* (pérdida de datos) | cliente-servidor/seguridad | 23/12 | 23/12 (sin commit; 317 pruebas; falta «después» de QA) |
| utils/pathSegment.js, memory.service.js, chat.controller.js, frontend/api.js, app.js, modules/modals.js, contratos.md, tests/security.* (chat dañado y General) | cliente-servidor/seguridad | 23/12 | 23/12 (sin commit; 320 pruebas; falta «después» de QA) |
| frontend/modules/chat.js, frontend/api.js, chat.controller.js, tests/security.* (aviso al enviar en chat dañado) | cliente-servidor/seguridad | 23/12 | 23/12 (sin commit; 320 pruebas; falta «después» de QA) |
| backend/server.js, config/apiVersion.js, services/localai/models.catalog.js, frontend/api.js, app.js, index.html, modules/modelProfiles.js, shell/main.js, preload.js | doblaje | 23/12 | 23/12 (v4.1.0.5) |
| services/dubbing/, routes/dubbing.routes.js, python/sidecar/, frontend/modules/dubbing.js, services/profiles/, tests/dubbing.*, shell/dubbing.delivery.js | doblaje | 23/12 | 23/12 (v4.1.0.5) |
| backend/services/dubbing/dubbing.service.js, backend/tests/dubbing.service.test.js, frontend/modules/dubbing.js (arreglo del doble clic en «Remezclar») | doblaje | 23/12 | 23/12 (sin commit; 306 pruebas; falta «después» de QA) |
| chat.controller.js, memory.service.js, frontend/api.js, app.js, modules/chat.js, modules/analysisView.js, styles/chat.css, services/tables/, tests/tables.test.js, contratos.md (solo «ANÁLISIS DE TABLAS») | análisis Excel/CSV (fase 1) | 23/12 | 23/12 (sin commit; 341 pruebas; falta «después» de QA) |
| backend/services/tables/, tests/tables.test.js, tests/tables.correccion.test.js | análisis Excel/CSV (corrección fase 1, aprobada) | 23/12 | 23/12 (sin commit; 353 pruebas; falta «después» de QA) |
| backend/services/tables/, tests/tables.correccion.test.js | Excel: cuatro fallos graves (autorización nocturna) | 23/12 | 23/12 (sin commit; 357 pruebas; falta «después» de QA y revisor) |
| frontend/modules/chartSvg.js (nuevo), analysisView.js, backend/tests/chart.svg.test.js (nuevo) | Excel: fase 2, gráficas | 23/12 | 23/12 (sin commit; 361 pruebas; sin probar en la app) |
| backend/services/tables/, tests/tables.correccion.test.js | Excel: dos regresiones del revisor | 23/12 | 23/12 (sin commit; 364 pruebas) |
| backend/services/tables/, tests/tables.correccion.test.js | Excel: bloqueo del repaso (total ambiguo) | 23/12 | 23/12 (sin commit; 367 pruebas) |

| localai.service.js, localai/model.input.js, routes/ (engine, transcriptionProvider, models, modelProfiles, context, chat, transcription, dubbing, document), middleware/, settings.service.js, services/profiles/ (estimate, import), document.controller.js, server.js, network.service.js, shell/main.js, preload.js, sidebar.js (solo exportar), contextFiles.js, tests/security.*, contratos.md; chat.controller.js cuando lo libere Hora y router | cliente-servidor/seguridad (segunda vuelta) | 24/12 | 24/12 (sin commit; 378 pruebas; falta «después» de QA) |

Pendientes del chat de doblaje que pedirán reserva y turno al activarse: Pocket TTS por CPU (function.registry.js, capability.matrix.js, profiles/, modelProfiles.js, models.catalog.js, api.js, index.html, contratos.md) y prueba de Parakeet (espera la descarga del usuario).
| backend/services/mode.router.js | hora y router (99D, aplicado) | 23/12 | 23/12 (sin commit; 343 pruebas; falta «después» de QA) |
| backend/controllers/chat.controller.js | hora y router (99D, aplicado) | 23/12 | 23/12 (sin commit; 343 pruebas; falta «después» de QA) |

| frontend/modules/sidebar.js, modals.js, chat.js, index.html, styles/sidebar.css, memory.service.js, chat.controller.js | barra lateral (6 pendientes) y contratos.md (solo «BARRA LATERAL») | 23/12 | 23/12 (sin commit; 343 pruebas; falta «después» de QA) |

| frontend/modules/messageActions.js (nuevo), messageRenderer.js, chat.js, ui.js, app.js, styles/chat.css | barra lateral: acciones por mensaje (y contratos.md, solo «ACCIONES POR MENSAJE») | 23/12 | 23/12 (sin commit; sin probar) |
| frontend/modules/devPanel.js, chat.controller.js (solo error de VRAM), utils/vramError.js, tests/vram.error.test.js | Pendientes (v3.2.1 y Dev Panel) | 23/12 | 23/12 (sin commit; 361 pruebas; sin probar) |

| chatState.js, modals.js, sidebar.js, chat.js, autoRename.js, app.js, messageActions.js, api.js, validateIds.middleware.js, chat.routes.js, tests/security.*, contratos.md | barra lateral: proyecto que reaparece (capturas 122A-126A) | 23/12 | 23/12 (sin commit; 366 pruebas; falta «después» de QA) |

Excel (noche, gráfica de líneas): frontend/modules/chartSvg.js, tests/chart.svg.test.js, contratos.md (solo «ANÁLISIS DE TABLAS») y table.service.js: liberados el 24/12 (sin commit; 388 pruebas; sin probar en la app).

## Turno de pruebas (laptop)
| Chat | Recurso | Desde | Liberado |
|---|---|---|---|
| QA pruebas y capturas | app abierta (npm start), puerto 3005, GPU: doblaje en pantalla | 23/12 | 23/12 (app cerrada, GPU libre) |
| QA pruebas y capturas | app abierta (npm start), puerto 3005, GPU: «antes» de documentos fase 1 (seguridad espera permiso para cuentas de prueba) | 23/12 | 23/12 (app cerrada, GPU libre) |
| Documentos | turno 6: app, 3005, GPU (respuesta vacía) | 23/12 | 23/12 (app cerrada) |
| Documentos | turno 13: app con datos de prueba aparte, 3005, GPU (aviso de recorte) | 23/12 | 23/12 (app cerrada) |
| Doblaje | venv de Python (pip speechbrain+demucs y pesos ≈165 MB, el usuario autorizó descargar; sin GPU) | 24/12 | 24/12 (instalado y probado por CPU) |
| Doblaje | venv de Python (pip torchmetrics+sherpa-onnx; descarga Parakeet v2 ≈683 MB y pesos NISQA ≈2 MB, autorizado por el usuario; CPU, sin GPU) | 24/12 | 24/12 (Parakeet y NISQA listos; Cohere detenida a 71 MB) |

## Cola de pruebas (orden que fija el coordinador, 23/12)
El usuario autorizó de antemano a las sesiones a probar; el coordinador decide el orden. No incluye commits, descargas, borrados, leer backend/data/ ni activar el modo servidor.
1. QA: doblaje en pantalla (turno actual).
2. Capturas del «antes» de seguridad (cliente-servidor las pide, QA las toma).
3. Capturas del «antes» de la fase 1 de documentos.
4. QA: «después» de la fase 1 de documentos (turno asignado el 23/12; seguridad sigue esperando permiso de cuentas).
Al terminar cada turno, anotar «Liberado» y avisar al coordinador.
Turno 4 (QA, app abierta, puerto 3005, GPU): liberado 23/12 (app cerrada, GPU libre).
Turno 5 (QA, app abierta, puerto 3005, GPU: doblaje, maxTempo y «Remezclar»): liberado 23/12 (app cerrada, GPU libre).
Turno 7 (QA, app abierta, puerto 3005, sin GPU: maxTempo del Breeze): liberado 23/12 (app cerrada).
Turno de seguridad (QA, servidor aislado en el puerto 3005 con datos temporales, sin app; aprobado por el usuario en el chat de QA): liberado 23/12 (servidor detenido, datos temporales borrados).
Turno de seguridad 1-2 (QA, servidor aislado en el 3005 con modo servidor y datos temporales; el usuario pidió seguir sin esperar): liberado 23/12 (servidor detenido, la IP local ya no responde, datos borrados).
Turno 8 (QA, servidor aislado en el 3005: «después» de seguridad 3-5): liberado 23/12 (servidor detenido, datos borrados).
Turno 9 (QA, servidor aislado en el 3005 con modo servidor: «después» de seguridad 1-2 e importación): liberado 23/12 (servidor detenido, la IP local ya no responde, datos borrados).
Turno 10 (QA, app abierta, puerto 3005, GPU: seguridad en la app real, solo datos de prueba propios): liberado 23/12; app cerrada, puertos libres.
Turno 11 (QA, puerto 3005, servidor aislado sin app ni GPU: «antes» de los dos fallos de pérdida de datos): liberado 23/12; puerto 3005 libre.
Turno 12 (QA, puerto 3005: «después» de pérdida de datos en servidor aislado y avisos en la app real con proyectos de prueba propios): liberado 23/12; app cerrada, puertos libres.
Regla para QA (coordinador, 23/12): preguntar antes de abrir la app real.
Turno 14 (QA, puerto 3005, servidor aislado sin app ni GPU: «antes» de chat dañado y proyecto General): liberado 23/12; puerto 3005 libre.
Turno 15 (QA, puerto 3005, servidor aislado sin app ni GPU: «después» de chat dañado y proyecto General): liberado 23/12; puerto 3005 libre.
Turno 16 (QA, app abierta con datos temporales aparte, puertos 3005 y 9222, GPU: «antes» de hora/router, barra lateral y Excel): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.
Turno 17 (QA, app abierta con datos temporales, puertos 3005 y 9222: avisos de chat dañado y «General»): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.
Turno 18 (QA, app abierta con datos temporales, puertos 3005 y 9222: «después» de 103A): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.
Turno 19 (QA, app abierta con datos temporales, puertos 3005 y 9222, GPU: «después» de hora/router y Excel fase 1): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.
Turno 20 (QA, app abierta con datos temporales, puertos 3005 y 9222, GPU: repetir 99D y el aviso de 100D): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.
Turno 21 (QA, app abierta con datos temporales, puertos 3005 y 9222, GPU: «después» de barra lateral y «antes» de corrección de Excel): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.
Turno 22 (QA, app abierta con datos temporales, puertos 3005 y 9222, GPU: «después» de Excel): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.
Turno 23 (QA, app abierta con datos temporales, puertos 3005 y 9222, GPU: «antes» de los cuatro fallos de Excel): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.
Turno 24 (QA, app abierta con datos temporales, puertos 3005 y 9222, GPU: «antes» de renombrado o borrado que reaparece): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.
Turno 25 (QA, app con datos temporales, puertos 3005 y 9222, GPU: «antes» del router, «después» de Excel y de la barra): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.
Turno 26 (QA, puerto 3005, servidor aislado sin app ni GPU: «antes» de seguridad): liberado 23/12; puerto 3005 libre, datos temporales borrados.
Turno 27 (QA, app con datos temporales, puertos 3005 y 9222, GPU: «después» del router y de 136D): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.
Turno 28 (QA, puertos 3005 y 9222, datos temporales: «después» de seguridad, servidor aislado y luego app): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.
Turno 29 (QA, app con datos temporales, puertos 3005 y 9222, GPU: router repetido y seguridad): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.
Turno 30 (QA, app con datos temporales: turno final del router): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.
Turno 31 (QA, app con datos temporales: documento Word, gráficas y Dev Panel): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.

Turno 32 (QA, app con datos temporales: borrar chat generando, suma por mes y 3 frases): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.

Turno 33 (QA, app con datos temporales sin ADMIN_MODE: dos «antes», búsqueda web en Servicios y Dev Mode): liberado 23/12; app cerrada, puertos libres, datos temporales borrados.

Turno 34 (QA, app con datos temporales sin ADMIN_MODE: «después» de búsqueda web y Dev Mode): liberado 24/12; app cerrada, puertos libres, datos temporales borrados.

Turno 35 (QA, app con datos temporales: tabla y script sin cortes, renombrar generando y tres «antes» de memoria y sitios): liberado 24/12; app cerrada, puertos libres, datos temporales borrados.

Turno 36 (QA, app con datos temporales: «después» de memoria): liberado 24/12; app cerrada, puertos libres, datos temporales borrados.

## Cola para desktop
- Pruebas de desktop de documentos, doblaje y cliente-servidor.

Regla (pedida por el usuario, 23/12): todos los chats hacen sus planes y analisis de diseno con Opus (subagente con model "opus", como en CLAUDE.md -> "Analisis"), sin pedir permiso.

## Autorizacion nocturna (vence el 24/12 a las 7:00, hora de Mazatlan)
Pregunta al usuario: "Autorizas ese plan y esos tres permisos hasta manana a las 7:00?" Respuesta textual: "Si, autorizo".
- QA abre la app con datos temporales sin preguntar cada vez.
- Los chats editan en cuanto exista la captura del antes; el usuario las revisa despues.
- El coordinador guarda y sube a work lo que pase QA y revisor.
- Prohibido: descargar, borrar datos del usuario, tocar main/dev, publicar versiones. Documentacion oficial: solo con aprobacion.
Orden, de dos en dos: (1) cuatro fallos de Excel, (2) proyecto/chat renombrado o borrado que reaparece, (3) "escribe un correo" va a modo Codigo, (4) plan de TLS sin editar.

## Ampliacion de la noche (23/12)
Pedido textual del usuario: "ahora implementaciones lo mas posible para quemar los tokenst antes que se reinicie y ya manana las prueba que queden en escritorio se hacen". Mismos limites de la Autorizacion nocturna. Se puede guardar con pruebas automaticas + revisor aunque falte probar en la app, marcandolo "sin probar" en el commit.
| Chat | Trabajo | Archivos propios |
|---|---|---|
| Excel | 4 fallos y despues fase 2 (graficas, ya aprobada) | services/tables/, analysisView.js |
| Barra lateral | proyecto que reaparece y despues acciones por mensaje (ROADMAP ~610-613) | sidebar.js, modals.js, chat.js, ui.js |
| Hora y router | "escribe un correo" y triggers del router (ROADMAP ~1658-1662) | mode.router.js, model.router/ |
| Pendientes (reserva) | ROADMAP v3.2.1 (~1448-1461) y filas del Dev Panel (~1691) | chatdocs/, devPanel.js, localai.service.js |
| Seguridad | puntos "(Antes)" de cliente-servidor (~1560-1563); TLS solo plan | routes/, middleware/, shell/ |
chat.controller.js: reservar, editar y liberar enseguida.

Reserva de Hora y router («escribe un correo», 23/12, plan listo, en espera del «antes» de QA): services/mode.router.js, model.router/function.registry.js, model.router/task.detector.js, tests/router.context.test.js, contratos.md (sección del router). En chat.controller.js solo dos líneas (import y llamada a detectMode), al editar.
En edición desde la liberación del turno 25 (se amplía): model.router/index.js, localai/token.profiles.js, prompts/modes/general.txt, chat.controller.js, frontend/modules/chat.js + documentRequest.js (136D).
Hora y router: reservas liberadas 23/12 (sin commit; 372 pruebas; falta «después» de QA y revisor).

Regla (usuario: "Si, agregala", 23/12): en cambios delicados (seguridad, perdida de datos, calculos, varios modulos) un segundo subagente Opus revisa el PLAN antes de implementar: que rompe en otras partes, que caso falta y si hay una via mas simple. No aplica a textos ni botones.

Sin preguntas hasta las 7:00 (usuario, textual: "si autoriso y nesesito que ya no me pida mas autorisacion de qui asta las 7am que se reinicia"): ningun chat pregunta al usuario; decide lo prudente y lo anota en avance.md. Lo que siga prohibido (descargar, borrar datos, main/dev, publicar, documentacion oficial) no se pide: se omite y se anota como pendiente para despues de las 7:00.

Regla (sugerida por QA, 23/12): mientras un turno de QA esta "en curso", nadie edita frontend/ ni backend/ (cada recarga o reinicio toma el codigo del disco).

## Lista para desktop (indomita), preparada el 23/12
Antes: traer origin/work, confirmar con hostname que es indomita, leer claude/avance.md y este tablero, reiniciar npm start. Usar solo datos de prueba; adjuntar de nuevo los Excel/CSV.
1. Hora: "aunque horas despues llego" no responde la hora. Memoria: "porque quiero aprender" no responde los objetivos.
2. Router, proyecto solo con PDF: "refactoriza el temario" va a Explicacion, no a Codigo.
3. Excel/CSV: "suma el monto por ciudad" (xlsx y csv), "del grupo B", "de enero a marzo", "mayor a -30", "mayor a 0.125", subtotales, celdas combinadas, columna en %, "cual es el mayor monto", "la media del monto".
4. Graficas (sin probar en ninguna parte): "suma el monto por ciudad" y "suma el monto por mes".
5. Barra lateral: orden, proyectos abiertos tras Ctrl+R, renombrar o borrar el chat abierto y enviar.
6. Acciones por mensaje: copiar, citar, editar, compartir, reintentar.
7. Dev Panel: tres filas de historial (sin probar).
8. Doblaje, documentos por chat y perfil Storm con sus modelos.
9. Instalador: generarlo e instalarlo desde cero.
10. Cliente-servidor desde un segundo equipo, solo si esta en la misma red.

## Cola de trabajo hasta las 7:00 (usuario: "quiero aprovechar para avanzar, que no se queden sin hacer nada")
Ahora (limite de 5 h al 83 %): [hora] documento word con lo anterior del chat; [barra] documento pedido en chat borrado sin aviso.
Barra lateral: documento pedido en chat borrado (23/12): document.routes.js y api.js editados y liberados; chat.js sin tocar. Sin commit.
Desde las 23:46, al quedar libre cada chat toma lo siguiente de su fila:
- Excel: total en lineas del mes sin huecos y "(vacio)" en graficas de lineas; limites menores del revisor; documentar en contratos.md.
- Barra: comprobacion de chat existente durante la respuesta y en /chat/documents; ROADMAP vX/v4.0 de interfaz sin decisiones (buscar en todos los chats).
- Hora/router: ROADMAP ~1658-1662 restantes; loop_detected (~1675) solo analisis.
- Pendientes: ROADMAP ~1627-1631 memoria (duplicados); ~1646-1651 busqueda web (recordar interruptor, dominios iguales, consentimiento en el log).
- Seguridad: TLS opcional, apagado por defecto, segun la nota del plan; sin certificados descargados.
- QA: graficas, filas del Dev Panel y lo que entreguen.
Nada de descargas, GPU pesada fuera de QA, decisiones de producto grandes ni documentacion oficial.
Barra lateral (23/12): chat.controller.js, memory.service.js, chat.routes.js y chatDocuments.js editados y liberados (chat borrado durante la respuesta). 384 pruebas, sin commit. «Buscar en todos los chats» no esta en ROADMAP: no se hace.
Pendientes (23/12 23:50): reservados memory.service.js (duplicados del perfil), chat.controller.js (solo searchQuery del log) y services/query.rewriter.js; tests/memory.profile.test.js nuevo.
Pendientes: LIBERADOS los tres anteriores (394 pruebas, sin commit, sin probar en la app).
Seguridad TLS opcional (23/12, 23:55), RESERVADOS: services/tls.service.js (nuevo), network.service.js, routes/server.routes.js, settings.service.js, server.js (solo arranque de red), shell/main.js, shell/certPin.js (nuevo), shell/versionCheck.js, frontend/settings.html y modules/settings.js (solo Modo servidor), tests/tls.test.js (nuevo), contratos.md (solo MODO SERVIDOR).
Seguridad TLS: reservas liberadas (23/12, sin commit; 401 pruebas; sin probar en la app). No se tocó build/installer.nsh.
Pendientes (24/12 00:00): RESERVADOS frontend/modules/webSearch.js, modules/settings.js (solo interruptor Debug), frontend/settings.html (solo su aviso), routes/dev.routes.js, tests/webSearch.toggle.test.js y tests/dev.routes.test.js (nuevos).
Pendientes (24/12): LIBERADOS los de 00:00 (405 pruebas, sin commit; falta «después» de QA).

Segunda vuelta (24/12 00:27): [router] falso positivo loop_detected; [pendientes] texto de busqueda en consola; [barra] respuesta perdida al renombrar, contexto que recrea carpetas, carpetas de exportacion antiguas. QA despues, cuando liberen.
[pendientes] 24/12 00:28: RESERVADO chat.controller.js, solo los dos console.log de [WEB SEARCH] (~994-998). [barra]: se libera en minutos.
[pendientes] 24/12: chat.controller.js LIBERADO (405 pruebas, sin commit).
QA, cuando liberen router y barra: «antes» de tres fallos vistos por pendientes (negacion guardada como gusto; «José» queda «JosÉ»; subdominios cuentan como dos sitios); luego pendientes los corrige.

[barra] 24/12: chat.controller.js (alta/baja de generaciones y renameProject), context.routes.js, validateIds.middleware.js, context.service.js, vector.store.js, generate-embeddings.js y shell/main.js editados y LIBERADOS (409 pruebas, sin commit, sin probar en la app).
[pendientes] 24/12 00:35 (QA turno 35): RESERVADOS memory.service.js, search/search.service.js (solo _siteKey), tests/memory.profile.test.js.
[pendientes] 24/12: LIBERADOS (412 pruebas, sin commit; falta «después» de QA).

[barra] 24/12: context.controller.js (writeEmbeddingsStatus, una linea) editado y LIBERADO. Sin commit.
[indomita] 24/12: RESERVADOS settings.service.js, auth.service.js, middleware/auth.middleware.js, routes/server.routes.js, frontend/settings.html y modules/settings.js (solo sección Sesión), tests/session.duration.test.js (nuevo) y contratos.md (solo sesión): duración de la sesión configurable (0 = no se cierra), aprobado por el usuario.
[indomita] 24/12: LIBERADAS las reservas de la sección Sesión (417 pruebas, sin commit, sin probar en la app).
| services/context/ (folder.map, folder.index, linked-folder, assembler, file.selector), chatdocs/doc.embedder.js, contratos.md | Tempest funcionalidades (mapa de carpeta) | 25/12 | 25/12 (v4.1.0.47) |
[medicion fase 1 · agente, 28/12 NEXUS] RESERVADOS: backend/utils/experiments.js, utils/answer.check.js, services/attachment.service.js, services/attachment/extractors/pdf.text.js y xlsx.rows.js (nuevos), services/context/context.service.js (solo projectQuestionHint), linked-folder.service.js (solo extractFileContent), controllers/chat.controller.js (solo la llamada a reviewReply), claude/medicion/*.js, contratos.md, tests/experiments.test.js (nuevo).
[medicion fase 1 · agente, 28/12 NEXUS] LIBERADOS (469 pruebas, sin commit, sin probar en la app). Archivos añadidos a la reserva: utils/row.check.js, type.check.js, quiet.verbs.js (nuevos).
[fuente de cada dato · agente, 28/12 NEXUS] RESERVADOS: backend/utils/experiments.js, services/context/ (assembler, context.service, linked-folder.service, providers/linked-folder.provider, source.attach nuevo), services/attachment.service.js, attachment/extractors/xlsx.rows.js, controllers/chat.controller.js, frontend/api.js, app.js, modules/chat.js, modules/sourcesView.js (nuevo), styles/chat.css, contratos.md, tests. Turno: app abierta, puerto 3005, GPU.
[hora y fecha en el chat · agente, 28/12 NEXUS] RESERVADOS: memory.service.js, chat.controller.js, frontend/api.js, app.js, ui.js, modules/chat.js, modules/streaming.js, modules/dubbing.js, modules/messageTime.js (nuevo), styles/chat.css, contratos.md, tests/message.time.test.js (nuevo).
[hora y fecha en el chat · agente, 28/12 NEXUS] LIBERADOS (487 pruebas, sin commit). Turno de app usado y cerrado; puertos 3005 y 9222 libres, proyecto eval- borrado.
[fuente de cada dato · agente, 28/12 NEXUS] LIBERADOS (483 pruebas, sin commit). Turno: app cerrada, puerto 3005 libre, proyecto eval- borrado, perfil user-d4d9a914 restaurado.
[tokens y tablero de uso · agente, 28/12 NEXUS] RESERVADOS: services/usage.service.js (nuevo), server.js, routes/metrics.routes.js, routes/auth.routes.js, services/auth.service.js, services/memory.service.js, controllers/chat.controller.js, frontend/api.js, app.js, settings.html, modules/chat.js, settings.js, messageUsage.js y usagePanel.js (nuevos), styles/chat.css, settings.css, contratos.md, tests/usage.test.js. Turno: app abierta, puerto 3005, GPU.
[tokens y tablero de uso · agente, 28/12 NEXUS] LIBERADOS (494 pruebas, sin commit). Turno: app cerrada, puertos 3005 y 9222 libres, usuario eval- y sus datos borrados.
[ordenes escondidas · agente, 28/12 NEXUS] RESERVADOS: utils/hidden.orders.js (nuevo), scripts/eval-ordenes.js (nuevo) y eval-inventos.js, tests/hidden.orders.test.js (nuevo), services/context/assembler.js y context.service.js, attachment.service.js, chatdocs/chat-docs.service.js, controllers/chat.controller.js, frontend/modules/fileLinks.js y messageRenderer.js, claude/medicion/medir.js, contratos.md. Turno: app abierta, puertos 3005 y 9222, GPU.
[ordenes escondidas · agente, 29/12 NEXUS] LIBERADOS (506 pruebas, sin commit; añadido utils/experiments.js). Turno: app cerrada, puertos 3005 y 9222 libres, proyectos y chats eval- borrados.
[tokens de imagen · agente, 29/12 NEXUS] RESERVADOS: controllers/chat.controller.js, contratos.md, services/attachment/vision.service.js, vision.tokens.js (nuevo), extractors/image.extractor.js, frontend/modules/messageUsage.js, tests.
[tokens de imagen · agente, 29/12 NEXUS] LIBERADOS (510 pruebas, sin commit, sin probar en la app).

[carpetas grandes · agente, 29/12 NEXUS] RESERVADOS: claude/medicion/ (medir.js, relleno.js nuevo, clasificar.js, revision.json), utils/experiments.js, services/context/{file.selector,folder.index,assembler}.js, tests/context.files.test.js, tests/folder.fragments.test.js; contratos.md solo si hace falta (añadir líneas). Turno: app, puerto 3005, GPU.
[carpetas grandes · agente, 29/12 NEXUS] LIBERADOS (515 pruebas, sin commit). Turno: app cerrada, puerto 3005 libre, proyectos eval- borrados y verificados.

[reranker carpetas · agente, 29/12 NEXUS] RESERVADOS: claude/medicion/, utils/experiments.js, services/context/{assembler,file.selector,folder.index,folder.rerank(nuevo)}.js, tests/folder.rerank.test.js (nuevo). Turno: app, 3005, GPU cuando el juego del usuario la libere.
[reranker carpetas · agente, 29/12 NEXUS] EN PAUSA (a pedido del usuario): archivos y turno LIBERADOS, app cerrada, 3005 y GPU libres; proyectos eval-medicion-*-r297 conservados a propósito (sin commit).
[reranker carpetas · agente, 30/12 NEXUS] RETOMADO: RESERVADOS claude/medicion/ y services/context/ (los mismos del 29/12). Turno: app, 3005, GPU.
[reranker carpetas · agente, 30/12 NEXUS] LIBERADOS (sin commit). App cerrada, 3005 y GPU libres, proyectos y chats eval- borrados.
[buscar documento entre 300 · agente, 30/12 NEXUS] RESERVADOS: claude/medicion/documentos.js y corpus.documentos.js (nuevos), claude/medicion/resultados/doc-*, entradas propias en pruebas.md y avance.md. Turno: GPU (sin app ni puerto 3005).
[buscar documento entre 300 · agente, 30/12 NEXUS] LIBERADOS (sin commit, código de la app sin cambios). GPU libre; no se abrió la app, el puerto 3005 ni se crearon proyectos.

[pruebas 8B · indomita, 30/12] RESERVADOS: claude/medicion/desktop-pruebas.md (nuevo), claude/medicion/resultados/desktop-*, entradas propias en pruebas.md. Turno: puerto 3005 y GPU de indomita (servidor aislado con datos temporales). No se edita código.
[pruebas 8B · indomita, 30/12] LIBERADOS: todos los archivos reservados y el turno (puerto 3005 y GPU).
[buscador de documentos, fase 0 · agente, 30/12 NEXUS] RESERVADOS: services/context/doc.finder.js (nuevo), services/context/folder.index.js (solo exportar), tests/doc.finder.test.js (nuevo), claude/medicion/documentos.js y corpus.documentos.js, claude/contratos.md (sección nueva), entradas propias en pruebas.md y avance.md. Turno: GPU (sin app ni puerto 3005).
[buscador de documentos, fase 0 · agente, 30/12 NEXUS] LIBERADOS (533 pruebas, sin commit; la app no cambia). GPU libre; no se abrió la app, el puerto 3005 ni se crearon proyectos.
[buscador de documentos, fases 1 y 2 · agente, 30/12 NEXUS] RESERVADOS: services/context/{doc.finder,context.service,assembler,file.selector,folder.index}.js, controllers/{context,chat}.controller.js, routes/context.routes.js, services/localai.service.js, config/buildSystemPrompt.js, frontend/{api,chatState,app}.js, index.html, modules/{chat,documentFinder(nuevo)}.js, styles/chat.css, tests/document.focus.test.js (nuevo), tests/doc.finder.test.js, claude/contratos.md. Turno: app, puerto 3005, GPU.
[buscador de documentos, fases 1 y 2 · agente, 30/12 NEXUS] LIBERADOS (545 pruebas, sin commit). Turno: app cerrada, puertos 3005 y 9222 libres, GPU libre; usuario y proyecto eval- en datos temporales, borrados. claude/plan-buscador-documentos.md sin tocar.
[laptop → indomita, 30/12] Enviado a la sesión «Pruebas de documentación» el encargo de pruebas de análisis de documentos en desktop (3B contra 8B y pendientes). Sin confirmar que lo recibió. Allá no se edita código ni se hace commit.
[fase 1 de documentos · indomita, 30/12] RESERVADOS: services/{localai.service,localai/llama.provider,localai/token.profiles,engine/ollama.engine,engine/localai.engine,chatdocs/chat-docs.retriever,context/assembler,context/file.selector}.js, controllers/chat.controller.js, tests/{document.focus,router.prose,reply.finish(nuevo)}.test.js, claude/contratos.md. Turno: puerto 3005 y GPU de indomita. Sin commit.
[fase 1 de documentos · indomita, 30/12] LIBERADOS (549 pruebas, sin commit). Servidor cerrado, 3005 y GPU libres. Falta probar en NEXUS cuando se suba.
[unión 77/78 con la fase 1 · indomita, 30/12] Hecha en local, SIN SUBIR. Siguen RESERVADOS los archivos de la fase 1 hasta avisar a NEXUS con el hash. GPU libre.
[fase 2 de documentos · indomita, 30/12] RESERVADOS: services/engine/{window.fit(nuevo),model.lifecycle,nodeLlamaCpp.engine}.js, services/localai/token.profiles.js, services/profiles/{profile.params,profile.service}.js, controllers/chat.controller.js, utils/vramError.js, routes/modelProfiles.routes.js, frontend/modules/modelProfiles.js, tests propios, contratos.md. Terminada el 31/12 y guardada en v4.1.0.81: LIBERADOS.
[repreguntas en documentos · indomita, 31/12] RESERVADOS: services/chatdocs/{chat-docs.service,chat-docs.retriever,chat-docs.store}.js, services/localai.service.js, controllers/chat.controller.js, tests propios, contratos.md. Terminado y guardado en v4.1.0.83: LIBERADOS.

[aviso de órdenes escondidas · indomita, 31/12] RESERVADOS hasta su commit: chat.controller.js, localai.service.js, hidden.orders.js, hidden.orders.test.js, chat-docs.followup.test.js, contratos.md, y desde las repreguntas en contexto también context.service.js, chat-docs.{retriever,service}.js. Terminado y guardado en v4.1.0.87: LIBERADOS.
[aviso de cita confuso · laptop, 01/01] RESERVADOS: backend/utils/{answer.check,quote.topic,quote.rescue(nuevo)}.js, tests/answer.check.test.js, claude/contratos.md (solo las líneas de la cita). Turno: app, puertos 3005 y 9222, GPU de NEXUS.
[aviso de cita confuso · laptop, 01/01] LIBERADOS (591 pruebas, sin commit). App cerrada, puertos 3005 y 9222 libres, GPU libre.
[números en resúmenes · laptop, 01/01] RESERVADOS: backend/services/context/outline.js, tests/outline.test.js, claude/contratos.md (solo la línea del reparto por apartados). Turno: app, puertos 3005 y 9222, GPU de NEXUS.
[números en resúmenes · laptop, 01/01] LIBERADOS (593 pruebas, sin commit). App cerrada, puertos 3005 y 9222 libres, GPU libre.
[aviso de enuméralos · laptop, 01/01] RESERVADOS: backend/services/context/not.found.js, tests/not.found.test.js. Turno: app, puertos 3005 y 9222, GPU de NEXUS.
[aviso de enuméralos · laptop, 01/01] LIBERADOS (594 pruebas, sin commit). App cerrada, puertos 3005 y 9222 libres, GPU libre.
