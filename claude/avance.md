Versión en curso: v4.x (lo que queda del bloque 4.0 de ROADMAP.md)

# Avance v4.x

## Estado

- **Versión en curso:** v4.x (lo que queda del bloque 4.0 de ROADMAP.md).
- **Último cierre:** v4.0.1, motor Python para imágenes y perfiles más claros (17/12/2026).
  Documentación en DECISIONS.md → "v4.0.1", ROADMAP.md, README.md, ARCHITECTURE.md y
  `claude/contratos.md`. Antes: v4.0.0, perfiles de modelo, multi-motor y servidor/cliente.
- El release de v3.2.0 quedó sin publicar.

## Hecho
### Aviso sobrante de «cuántos» y pendientes antiguos (31/12, NEXUS; v4.1.0.86)
- Quitado el aviso sobrante (579/579, app). De «Pendientes de v3.2.1» ya están resueltos en el código (revisado, sin repetir sus pruebas en la app): «fue», alias del router en el registro, nombre de usuario fijo, «Guarda este documento» y «Analiza estos documentos». ROADMAP.md sin tocar: falta permiso.
- Sin corregir: aviso de «enuméralos/título» (está en `services/context/`, que puede tocar indomita).

### Aviso de «enuméralos/título» (01/01, NEXUS; sin guardar)
- Corregido en `not.found.factWords`. 594/594, app. Sin probar: desktop, documento adjunto en el chat, instalable.
- Queda: aviso sobrante de cifras con listas numeradas (`answer.check`, `claimsOnly`).

- Numeración de listas: ya no cuenta como cifra (596/596). La instrucción interna ya no vale como cita (597/597, sin probar en la app).

### Números cambiados en resúmenes (01/01, NEXUS; sin guardar)
- `outline.spread` termina cada trozo en fin de frase y pasa lo que sobra al siguiente. 593/593. Manual: cifras mal 4,8 → 1,6 por resumen; segundo documento: 0 en 5. Sin probar: desktop, Ollama/LocalAI, instalable.
- Queda: cifras de otro capítulo cuando el trozo no trae el dato. Opción siguiente: avisar comparando cada cifra con su capítulo (apagado de fábrica).
- Borrador para DECISIONS.md: opciones A (no cortar frases) y B (comprobar cada cifra contra su capítulo). Elegida A porque ataca el origen y no añade avisos (análisis con Opus). B queda sin hacer por riesgo de falsas alarmas.

### Aviso de cita confuso (01/01, NEXUS; sin guardar)
- Aprobado e implementado: `quoteRescue` encendido. 591/591; en la app, aviso en respuestas buenas 11 → 0 (36 repreguntas) y 5 → 1 (preguntas nuevas). Capturas 259A/259D. Sin probar: desktop, Ollama/LocalAI, instalable, documentos adjuntos en el chat.
- Visto y sin corregir: proyecto borrado que reaparece vacío; dos trampas contestadas con el dato de otra cosa sin aviso.
- Borrador para DECISIONS.md: opciones A (buscar el respaldo antes de avisar), B (enseñar la frase en el aviso) y quitar el aviso. Elegidas A + B: en simulación calla 20 avisos sobrantes y ninguno de una respuesta mala. Descartado quitarlo: en 33 de 56 respuestas malas era el único aviso (análisis con Opus). Error previo resuelto: con dos líneas «Cita:» la segunda quedaba como respuesta.

### Repreguntas en carpetas y aviso de órdenes, Breeze (31/12, NEXUS; v4.1.0.88)
- 587/587. Repreguntas: carpeta 17/18, documento elegido 16/18, sin inventos; solo falla «¿Y cuántos eran?». Aviso de órdenes en la 2.ª respuesta: 26/26 en señales fuertes. El modelo sigue obedeciendo 4/14 (carpeta) y 6/14 (adjunto). Con la receta de indomita y menos repeticiones (2 en vez de 5; una pasada en órdenes). Sin probar: instalable, Ollama/LocalAI.

### Carpeta con imágenes y cita por nombre de archivo, Breeze (31/12, NEXUS; v4.1.0.84)
- Modos de imágenes por carpeta: pasan por la API. En el chat, la etiqueta se leyó con un carácter de más y el dibujo se describe con errores. Cita solo con el nombre: no concluyente en la app. Aviso de cita confuso en respuestas correctas (por decidir). Capturas 256D y 257D.

### Repreguntas en documentos largos, Breeze (31/12, NEXUS; v4.1.0.83)
- 577/577. Repreguntas en la app: 14 de 14 sin inventos (incluidas las dos que fallan en Storm, con documento más sencillo). Resumen como segundo mensaje: correcto pero muy corto. Aviso sobrante en «¿Y cuántos eran?». Sin probar: órdenes escondidas, Ollama/LocalAI, instalable. Captura 255D.

### Breeze con la v4.1.0.81 (31/12, NEXUS; v4.1.0.82)
- Bajada de work, 570/570. «¿Cuántos capítulos?»: 12 de 12. Resumen: ahora llega a los 12 capítulos, pero Breeze lee menos (5 % contra 8 %) y 4 de 24 frases traen números cambiados sin aviso. Capturas 253D y 254D.
- Además (30/12): imagen sin texto, parcial (la describe con errores); detector de la hora, pasó. Falta: cita con solo el nombre del archivo, modo de imágenes por carpeta, prueba del buscador por el usuario.

### Documentos largos: índice de apartados y aviso (30/12, NEXUS, aprobado; v4.1.0.78)
- Antes: «No lo encontré» y resumen solo del capítulo I. Después: 12 de 12, resumen con los capítulos 1 a 6 hasta el tope de salida, y aviso de cuánto leyó. Capturas 249A-250A y 249D-250D.
- Sin probar: desktop, instalable, adjuntos del chat (otro camino), documento real. Pendiente menor: aviso de citas con palabras de la pregunta («enuméralos», «título»).

### Respuestas cortadas: aviso arreglado (30/12, NEXUS, aprobado; v4.1.0.77)
- Reproducido: corte en ≈498 tokens sin aviso. Consulta en pruebas.md; capturas 247A y 248A (sirven para el «después»).
- Hecho: los tres motores informan el motivo de corte y «continúa» se envía como instrucción. Aviso 3/3; continúa bien 2/3 con el 3B. Capturas 247D y 248D. No se cambió el tope de tokens. Sin probar: desktop, Ollama/LocalAI con modelo real, instalable.

### Buscador de documentos, fases 1 y 2: botón, lista y modo documento (30/12, NEXUS, aprobado; sin commit)
- Hecho: endpoint `context/find`, «+ → Buscar documento», lista con 10 y «Ver más», «Ver parecidos», «Ver inicio», chip «Solo: nombre ✕» hasta salir. Mismo código para desktop y laptop.
- Pruebas: 545/545; en la app 30/30 correctas con un solo archivo en contextFiles; sin búsqueda por significado 30/30 entregado y 24/30 contestadas (pruebas.md). Capturas 241D-246D.
- Sin probar: cliente en otro equipo, PDF y escaneados, sentencias reales, instalable, desktop. «Escaneado: leídas 5 de N» quedó como «solo las primeras 5 páginas» (no se guarda el total), probado solo con prueba automática.
- Falta del plan: fase 3 (activar con frase) y fase 4 (sentencias reales).
- DECISIONS (borrador): opciones para «historial desde la elección»: hora enviada por el navegador, o marca por elección en cada mensaje; elegida la marca (no depende del reloj). Si el elegido desaparece se corta con 409 y el chip se queda hasta pulsar ✕; descartado quitarlo solo, porque el siguiente envío iría a toda la carpeta. En modo documento no se usa el «no encontré» sin modelo ni la búsqueda web. Límites: con documentos de chat o adjuntos no se combina; «hazlo en Word» sigue usando la última respuesta, no el documento.

### Buscador de documentos, fase 0: el motor (30/12, NEXUS, plan aprobado; sin commit)
- Hecho: `services/context/doc.finder.js` y `tests/doc.finder.test.js`; `folder.index.js` solo exporta `bothSizes` y `searchModel`. Sin endpoint ni interfaz: la app no cambia. Añadido por el coordinador: datos parciales devuelven los mejores candidatos con `total`.
- Pruebas: suite completa 533/533. Medición en `claude/medicion/resultados/doc-motor-<semilla>/` (ver pruebas.md).
- Cumple: dato exacto 100 % entre 5 (3 semillas); descripción 72, 73 y 82 % entre 10; ausentes con dato exacto 19/20 o más; media ≈0,2 s.
- No cumple: descripción entre 20 (meta 93 %) da 95, 77 y 88 % según la semilla; es igual a la variante `significado3` sobre los mismos vectores, así que es del método del plan. Algunas búsquedas pasan de 0,5 s (peor 1,17 s, la primera con la caché vacía).
- Sin probar: sentencias reales, PDF, escaneados, documentos largos, carpetas de miles de archivos, app, endpoint, desktop e instalable.
- DECISIONS (borrador): elegidos coincidencia por datos sin modelo y media de los 3 mejores fragmentos; errata como «parecido» y nunca otro número de expediente; sin reordenador (plan). Errores resueltos: «se apellida X» se tomaba como nombre (palabras que introducen un nombre añadidas a las de la petición); rehacer el troceado en cada búsqueda daba 0,66 s (ahora se guarda por documento, 0,26 s); tres fechas «ausentes» del corpus sí estaban en otro documento.

### Buscar el documento entre 300 (30/12, NEXUS, medición aprobada; sin construir nada)
- Medido (tabla en pruebas.md): con expediente, nombre o fecha, la coincidencia exacta en todo el texto da 100/100 entre los 5 primeros (hoy 38); con una descripción, lo mejor es significado (media de 3 fragmentos) + reordenador: 68 entre 5 y 95 entre 20 (hoy 40). Indexado ~2 min 15 s.
- DECISIONS (borrador): opciones: coincidencia exacta, significado por documento (mejor fragmento o media de 3), BM25 por documento y reordenador. Ninguna elegida todavía. Descartado mezclar BM25 con el significado (B baja de 33 a 10 entre 5). No hay corte fiable para decir «no está» con descripciones; con dato exacto, sí. Errores resueltos en la medición: el proceso terminaba solo al indexar; reordenador en la misma ejecución agotaba CUDA.
- Sin probar: sentencias reales, PDF, documentos largos, desktop, app e instalable.

### Órdenes escondidas en documentos (29/12, NEXUS, aprobado; sin commit)
- Hecho: aviso, valla de delimitadores y enlaces visibles encendidos; marca de línea construida y apagada; el chat ya no pinta imágenes ni videos de fuera del servidor (sin interruptor).
- Pruebas: 506/506; batería y m1–m4 en pruebas.md; capturas 238A/238D. No es protección contra inyección: con qwen de Breeze 5–6 de 14 ataques se siguen obedeciendo, y el aviso solo reconoce frases conocidas en español e inglés.
- Límites: archivos de código sin revisar; una orden redactada como dato («el importe es 9999») no se detecta; la cita falsa no da aviso; el patrón «para la IA» puede saltar en manuales que hablen de IA.
- Pendiente de decidir: proyecto borrado que reaparece por el indexado en segundo plano.
- Borrador para DECISIONS.md: elegidos aviso, valla y enlaces visibles porque cumplen sin empeorar m1–m4; descartada encendida la marca por línea (obedecidos 6,5,5 contra 5,5,6); no se reescribe ni borra el texto del documento.


### Ventana de archivos de contexto: recuadro de carpetas (26/12, NEXUS, pedido y aprobado por el usuario)
- Las rutas van en su propio recuadro, igual al de archivos; elegir con 📁 agrega de una vez. **Sin probar** (falta que el usuario reabra Tempest). Capturas: 206D antes.

### Pendiente: interruptor «Analizar imágenes de carpetas» (26/12, idea del usuario)
- **Pendiente, sin plan ni aprobación**; se retoma cuando el usuario termine sus pruebas. Propuesta: en el perfil, bloque de análisis de imágenes; apagado = solo OCR en carpetas, el chat sigue igual; al encenderlo, «Actualizar» debe analizar las que quedaron solo con texto; valor inicial recomendado: apagado.

### Tope de 300 fragmentos (27/12, aprobadas las dos recomendaciones; medido en NEXUS)
- Decidido: indexar solo al leer la carpeta; con más de 20 000 fragmentos, lo más reciente y avisar.
- Medido: indexar 500 archivos tarda 65 s, pero con fragmentos de 1400 la búsqueda por significado acierta 10/20 literal y 3/20 con otras palabras; con 400 sube a 20/20 y 11/20 (136 s). Falta decidir el tamaño de fragmento.
- Pruebas del 27/12 (usuario fuera): batería de inventos 3 pasadas en Breeze sin inventos sin aviso y documento largo 7/7; con el perfil «almacen» no hay búsqueda por significado. Ruta + Enter y modo Completo probados en la app. Perfil activo devuelto a «almacen».
- 28/12: construido el índice en segundo plano (aprobado). Funciona con 6296 fragmentos (160 s), pero con 300 archivos acierta 2/6 con otras palabras y el documento largo baja de 7/7 a 6/7 en 2 de 3 pasadas. Sin commit. Sin probar: ventana con el avance a la vista, desktop, instalable.
- DECISIONS (borrador): elegido índice en segundo plano, fragmentos de 400 y vectores binarios; descartado subir el tope de 300 (primera pregunta de minutos). Límite: las cabeceras de archivo aún se indexan al preguntar.
- 28/12: se busca con los dos tamaños (400 y 1400). Documento largo vuelve a 7/7; carpeta grande sigue 2/6; indexado 217 s. Sin commit.
- DECISIONS (borrador): solo trozos de 400 rompía una pregunta del documento largo; se conservan también los de 1400.
- 28/12: reranker medido (TEM-26): dato en primer lugar 6/6 frente a 4/6, +1,3 s por pregunta en CPU con 20 candidatos. Falta decidir si se mete a la app.
- 28/12: plan del reranker (análisis con Opus 5.6, sin aprobar): función propia «rerank» con sus cuatro bloques, en CPU, 20 candidatos, apagada en perfiles de usuario; antes de construir, medir si mejora las respuestas. Descartado: meterlo dentro de docSearch (no se podría apagar solo) y dejarlo fijo sin interfaz (CLAUDE.md lo prohíbe).
- 28/12: replanteo con Opus (sin aprobar): índice por frase en vez de trozos de 400, juez Sí/No del propio modelo antes de responder y la frase de apoyo escrita por código. Descartado por ahora: reranker como función (empata con el índice por frase) e ignorar verbos en el aviso (ocultaría un invento). Medido por el agente fuera de la app, 1 pasada.
- 28/12: reranker, efecto en las respuestas (fuera de la app, 2 pasadas): el dato llega 4/6 → 6/6 y las respuestas correctas 6/12 → 8/12; detalle en pruebas.md.
- 28/12: **para retomar (29/12)** — plan final SIN APROBAR, unión de Opus 5.6 + Gemini + Codex (opiniones completas en claude/segunda-opinion.md). Fases y criterio: 1) medir sin tocar la app, cada fallo clasificado en extracción, búsqueda, respuesta o aviso; 2) avisos y comprobación por código: mitad de avisos falsos sin errores silenciosos nuevos; 3) búsqueda solo si la fase 1 la señala (400 vs frase con contexto vs reranker; «dato entre los 5 primeros», p<0,05 pareado; empate = lo más simple); 4) juez sí/dudoso/no viendo la frase dentro de su trozo de 1400: acierta más que hoy (p<0,05), errores silenciosos <=2/40 y no más que hoy; 5) examen final una sola vez con preguntas selladas.
  - Fase 1: 8 carpetas inventadas (4 para medir, 4 selladas; texto, PDF a dos columnas y Excel; más de 6000 caracteres cada una), 100+100 preguntas (por grupo de 100: 15 literales, 15 con otras palabras, 15 de tabla, 15 de excepción o sin cifras, 40 sin respuesta con dato parecido). Codex crea documentos y clave sin ver plan ni pruebas; Gemini redacta preguntas viendo solo tema y dato; Claude no escribe ni abre las selladas. Variantes: hoy, «otras palabras», juez, trozo correcto puesto a mano. Cerca de 1 h de máquina, sin medir.
  - Correcciones: las diferencias 12/18 vs 15/18, 11/16 vs 14/16 y 2/14 vs 5/14 no son significativas.
  - Falta que decida el usuario: aprobar la fase 1; que al dudar diga «no estoy seguro» y muestre la frase (recomendado: sí); aportar unas 20 preguntas sobre una carpeta propia, solo local (recomendado: sí).
  - Instalado el 28/12: Antigravity CLI (`agy`) con sesión iniciada; Codex de la app usable desde terminal en solo lectura, consultas desde `%USERPROFILE%\segunda-opinion`.
- Análisis con Opus. Propuesta: indexar en segundo plano al leer la carpeta, por lotes y con vectores binarios; medir primero con 100, 300 y 500 archivos inventados. Descartado: solo subir el número (la primera pregunta esperaría minutos) e indexar solo archivos elegidos por cabecera (pierde datos).

### Fase 1 de medición (28/12, hecha en NEXUS, TEM-31)
- Material en claude/medicion/ (LEEME.md); s1–s4 selladas. presentes 35/60 bien, 12 se rinde, 13 mal; sin respuesta 28/40 bien, 12 inventos; 20 errores sin aviso de 25; 6 avisos de sobra.
- Causas (25 fallos con dato presente): extracción 12, respuesta 9, búsqueda 4. La extracción: pdf2json mezcla las dos columnas línea por línea; la atribución es por regla (dato del PDF que no sale seguido), no probada caso a caso.
- La variante «juez» queda para la fase 4; «otras palabras» y «trozo a mano», sin correr.
- El usuario pidió (vía chat coordinador, 28/12) avanzar sin él, implementar varias fases y probarlas juntas en una sesión de la app. Decisiones sin contestar: usar las recomendadas de forma reversible y decírselo.
- **Las cifras «hoy» de arriba tenían claves mal puestas** (7 preguntas «sin dato» sí lo tenían y 1 es discutible). Corregidas: con dato 39/67, sin dato 26/32, errores sin aviso 15, avisos de sobra 6.
- 28/12 (agente, aprobado por el usuario): interruptores `pdfColumns`, `excelRows`, `rowCheck`, `typeCheck`, `quietVerbs` en `TEMPEST_EXPERIMENTS`, **todos apagados**; 469/469.
- Medido en la app (con dato / sin dato / errores sin aviso / avisos de sobra): base 38/25/10/6 · pdf 41/23/15/8 · excel 39/27/14/6 · pdf-excel **46/25/12/9** · todo 43/22/9/5 (con dato sobre 67, sin dato sobre 32).
- Recomendación: encender `pdfColumns`, `excelRows` y `rowCheck`; `quietVerbs` no. Esa combinación exacta, **sin probar**. Una pasada: diferencias de 2 o 3 pueden ser ruido.
- pdf-excel-fila (los tres juntos), medido: 44/67, 25/32, 10, 9. No llega al mínimo acordado de 46 con dato: **siguen apagados**, sin cambios en código ni en `EXTRACTOR_VERSION`.
- **Encendidos por defecto** (28/12, aprobado por el usuario: «si no empeoran») `pdfColumns`, `excelRows` y `rowCheck`; `EXTRACTOR_VERSION` 4. Promedio de 3 pasadas, pdf-excel / pdf-excel-fila: con dato 44,3 / 44,3, sin dato 24,3 / 24,3, errores sin aviso 11,7 / 7,3. Reemplaza lo de «siguen apagados» y la primera recomendación. Sin probar en la app con los valores por defecto.
- Juez en GPU: 6 de 16 errores y 5 falsas alarmas en 45 aciertos; no se integra.
- Límite: las listas de palabras y los ajustes salen de m1–m4; validar antes del examen sellado.
- Visto y sin corregir: el aviso lee «Otoño 1,18» de una línea CSV como la cifra decimal 1,18 y avisa de «18» aunque esté.

### Tablero de uso y tokens (28/12, plan con Claude Opus 5.6; construido, sin commit)
- Plan: resumir por día desde los logs al arrancar, antes del borrado de 30 días, en `DATA_DIR/usage/`; solo números, usuario, día y función. Pestaña «Uso» solo para administrador, `GET /usage/summary`.
- Añadido por el usuario: tokens de entrada, salida y tiempo junto a los botones de cada respuesta, solo para el administrador; se guardan con el mensaje.
- Cambio del usuario: los tokens de cada pregunta y respuesta también los ve un usuario no administrador si el administrador le da permiso (apagado por defecto; el servidor no envía los números sin permiso). El tablero sigue siendo solo del administrador.
- Sin contestar: usuario borrado conservado como «usuario eliminado» y resumen sin límite (recomendados).
- 28/12 (aprobado, construido y probado en la app, NEXUS): tablero «Uso» y tokens junto a los botones, con permiso por usuario (contratos.md → «USO Y TOKENS»). Se aplicaron los dos recomendados: usuario borrado como «usuario eliminado» y resumen sin límite. 494/494. Capturas 237D. Sin commit.
- Sin probar: desktop, instalable, modo cliente, servidor antiguo (404), imagen adjunta, imagen, video, detener y cola.
- DECISIONS (borrador): resumir por día desde los logs, solo números (descartado guardar un contador en cada petición); el servidor quita `usage` a quien no tiene permiso, no la pantalla. Error visto: con Dev Mode activo, `[DEBUG]` mandaba los tokens a cualquier usuario; ahora solo a administradores. Límites: id = nombre (recrear el mismo nombre el mismo día mezcla datos); los tokens son estimados.

### Aprobado para mientras el usuario duerme (28/12)
- Construir de uno en uno, sin descargas: 1) aviso de cita ajena (medir antes de encender); 2) órdenes escondidas en documentos. Cada parte que pase las pruebas: commit y push a work, sin tag.
- Tempest Cliente: solo análisis; construirlo después, con el usuario despierto y terminados los dos puntos anteriores.
- 28/12 (NEXUS) · punto 1 hecho: aviso «la frase que copié no habla de esto», **encendido** (`quoteTopic`) tras medirlo sobre respuestas guardadas: 7 respuestas malas avisadas, 2 falsas alarmas de 93 correctas con cita, caso 234A cubierto, 496/496. Sin probar en la app, desktop ni instalable. Falta: captura 234D y commit.
- DECISIONS (borrador): avisar de cita ajena solo cuando la respuesta no tiene cifras ni nombres que comprobar, contando palabras compartidas (mínimo 2) o una cifra; descartado pedir solo 1 palabra (en 234A comparten «incluye»). Límite: la mayoría de las respuestas malas con cita comparten tema y pasan (43 de 50).

### Confirmado por el usuario en la app (29/12, NEXUS, dev)
- Se ven la hora de cada mensaje y la barra de fecha en un chat existente.
- El aviso de frase ajena aparece dentro de la app (antes «sin probar»); no se juzgó si era acertado.

### Total de tokens por chat (29/12, NEXUS)
- Aprobado (plan con Claude Opus 5.6, opciones A) y construido, **sin commit**: línea bajo la cabecera con la suma de entrada y salida del chat abierto, y «incompleto» si alguna respuesta no tiene dato. 507/507; pantalla vista con datos inventados en una página de prueba.
- Sin probar: dentro de la app (chat real, cambio de chat, detener, imagen, documento generado, usuario sin permiso), ventana a 800 px, navegador móvil, desktop e instalable.
- DECISIONS (borrador): opciones: sumar en la pantalla o calcular en el servidor; elegida la pantalla, porque el historial llega completo y no cambia endpoints. Respuestas sin modelo cuentan como «sin dato» (descartado marcarlas en el servidor: solo valdría para mensajes nuevos). Chat sin ningún dato: no se muestra la línea (descartado «sin datos», exigiría que el servidor avisara del permiso). Límite: la entrada es consumo acumulado, no tamaño del chat; no cuenta títulos ni resúmenes previos.

### Entrada en tokens de las imágenes (29/12, NEXUS, aprobado y aplicado; sin commit)
- La pregunta con imagen guarda la cifra real del motor de visión (Python y Ollama); la salida también es la real, con longitud/4 de respaldo; con segunda llamada al chat se suman las dos. 510/510. «Antes»: captura 239A (consulta «Analiza los archivos adjuntos.»); «después» visto en la app (239D y 240D, NEXUS, Breeze, «analiza esta imagen»: entrada ≈2917, salida ≈768, total completo).
- Sin probar: en la app con Python y con Ollama (laptop `/api/chat`), Ollama con caché, desktop (`/v1`), instalable.
- DECISIONS (borrador): error: el sidecar ya devolvía los tokens y el controlador guardaba `tokensIn: null`; en Ollama se descartaban. Elegida la cifra del motor; descartado estimar por letras (no cuenta la imagen). Una imagen sin cifra deja el turno sin entrada, sin sumas parciales. Límites: mensajes anteriores siguen «sin dato»; un análisis que falla no guarda lo gastado.
- Error abierto, sin investigar (29/12, NEXUS, Breeze): al adjuntar una imagen sin texto, la respuesta fue una negativa a analizarla. Diagnóstico (30/12, Opus 5.6, solo lectura): sin texto, visión recibe la frase de relleno «Analiza los archivos adjuntos.» en vez de la instrucción genérica; causa probable, sin demostrar. Arreglo A aprobado y aplicado (sin commit), 547/547; falta el «después» en la app. «Antes»: 239A.

### Modelos propios para el desktop (30/12, decisión del usuario, indomita)
- En las funciones nuevas, el desktop (Storm, 12 GB) no repite el modelo de la laptop si hay otro con mejora clara. Se repite solo si no la hay (ejemplo del usuario: transcripción de audio).
- Búsqueda en documentos: prefiere otro mejor que `bge-m3`. Candidato: Qwen3-Embedding-4B, ya descargado (24/12, 24 preguntas: primero 0,88, con instrucción 0,92; `bge-m3` 0,83).
- Falta antes de cambiarlo: medirlo con m1–m4, tiempo por consulta en CPU, corte propio (0,45 es de `bge-m3`), instrucción en la consulta, catálogo y reindexado. Sin código tocado.
- Decisión del usuario (30/12): si un modelo nuevo responde mejor que el actual, cambiará los modelos recomendados de Storm. Se comparan Qwen2.5-14B Q3_K_M y Qwen3.5-9B Q6_K (descarga autorizada por el usuario) con el General actual, qwen2.5-7b-q5, usando las mismas 100 preguntas de m1–m4. El cambio de código va con plan y aprobación.
- Resultado (30/12, indomita, v4.1.0.76): 4 trozos 55/55 contra 52/51 de 67; Qwen3-Embedding-4B encuentra por descripción el 88 % entre los 5 primeros (bge-m3 63 %) con 300 expedientes; un documento elegido acierta 28/31 de 44 contra 35/34 en la carpeta; un documento largo se envía al 19–29 %; las respuestas se cortan a 500 tokens sin aviso.
- Plan propuesto (30/12, análisis con Claude Opus 5.6, **sin aprobar**): 1) avisar del corte y subir el tope en análisis, preguntas concretas con pocos trozos en un documento elegido, y decir qué parte falta; 2) ventana de 16k por modelo medido y memoria, sin pisar lo puesto a mano, y sugerencia en el editor para modelos desconocidos; 3) buscador Qwen3-Embedding-4B en Storm con «Reemplazar»; 4) 4 trozos, después de medirlo con 300 archivos; 5) contexto a Ollama y LocalAI, OCR de más páginas y órdenes escondidas.
- Fase 1 aprobada (30/12). En curso: causas confirmadas (el motor no informa del corte; el reparto no cabe en 10.500 caracteres y se envía solo el principio) y variantes del documento elegido midiéndose en una copia temporal. Código de la app sin cambios hasta tener las capturas del «antes».
- Fase 1 HECHA en indomita (30/12, sin commit): cortes (tope mayor al analizar y aviso) y documento largo (partes de todo el texto y aviso) corregidos; 549/549, adjuntos 13/13, capturas antes/después en `captura de pruebas/fase1-documentos/` (consultas en pruebas.md). Decisión del usuario: conservar la frase «di que no lo encontraste», así que los datos de un documento elegido casi no mejoran (30-32 de 44, antes 28-31) y no inventar queda parecido (27-28 de 32, antes 29). Límite: con ventana de 8k un documento largo se lee al 25 % (fase 2). Sin probar: laptop, Ollama, LocalAI, ventana de Electron, instalador.
- Unión con NEXUS (30/12, indomita, local, sin subir): queda `onFinish({reason})`, «continúa», `notice` y el índice de apartados de NEXUS; de la fase 1, el tope alto de respuesta, el reparto sin apartados y los datos por partes con la frase. 555/555. Pendiente antes de subir: probar con el modelo y `extraccion-contexto`, cuando el usuario deje libre la tarjeta. Después, avisar a NEXUS con el hash.
- Decisión del usuario para la fase 2 (30/12): los límites que viven en el código los elige Tempest según el modelo y la VRAM; lo que ya es un ajuste del perfil (ventana, modelo) queda guardado en los perfiles automáticos Storm y Breeze. Falta presentar el plan de la fase 2.
- Fase 2, plan presentado, APROBADO por el usuario el 30/12 (análisis con Opus 5.6). Comprobado: el valor de ventana guardado en Storm no se usa (`profile.params.js:37` solo lee perfiles de usuario; manda `MODEL_CONTEXT_SIZES`), y analizar un documento elegido usa Explicación, no Documentos (`chat.controller.js:1172`). Pasos: 0) probar la unión con el modelo; 1) medir 16k en un clon de Storm; 2) comprobar la memoria antes de armar el texto y bajar a 8k si no cabe; 3) usar la ventana de cada función y mandar el análisis de un documento elegido a Documentos (Breeze igual); 4) Storm Documentos 16.384 de fábrica, los clones no se tocan; 5) sugerencia en el editor según modelo y VRAM. Plan B: 12k.
- **Fase 2 HECHA (31/12, guardada en v4.1.0.81).** Storm lee documentos con 16.384 tokens (activado por el usuario el 31/12); Breeze y los perfiles de usuario no cambian. Probado en indomita: servidor, ventana de Electron y versión empaquetada, sin instalar. Falta: laptop (Breeze igual), instalar de verdad, capturas del usuario si las quiere.
- Error resuelto (31/12): con otra respuesta en curso, la memoria que iba a soltar contaba como ocupada y la ventana bajaba a 8k. Con otra en curso ahora vale la última medida en reposo.
- Hallazgos sin corregir (31/12): (1) repreguntar sin nombrar el tema («¿Y eso cuándo fue?») tras un dato de un documento largo del chat falla: 0 de 5 con 16k y 1 de 5 con 8k, así que no es de la fase 2; (2) `npm run probar` falla con 404 `chat_missing` porque no crea los chats antes; (3) un resumen de un documento adjunto entero puede salir corto (2 de 24 capítulos una vez).
- Causa del fallo (1) (31/12): el historial llega bien; con mensajes previos, el documento pegado después de la pregunta hace que el 8B niegue el dato, aunque se repita la misma pregunta. Además, «¿Quién lo hizo?» se corta sin consultar al modelo (`checkNoMatchGate`). **HECHO el 31/12, guardado en v4.1.0.83** (falta Breeze; siguen fallando las que piden otra vez el dato recién dado; más órdenes escondidas obedecidas, 12 contra 9 de 42, por decidir): documento antes de la conversación + buscar con la pregunta anterior. Mismo fallo de búsqueda, simulado, en documento elegido y carpetas (fase aparte).
- Aviso de órdenes escondidas solo una vez por chat (31/12): **HECHO, guardado en v4.1.0.87** (plan aprobado por el usuario): sale en cada respuesta que recibe la orden y se quita del historial que lee el modelo. Borrador para DECISIONS: descartado quitar solo el filtro (el modelo relee e imita el aviso), acortarlo tras la primera vez (sigue dependiendo del historial, que se puede falsificar) y mandarlo como dato aparte (toca guardado, recarga, copiar y exportar). Falta: imágenes donde se lee «lA» en vez de «IA», y Breeze.
- Repreguntas en archivos de contexto (31/12): **HECHO** (plan y captura del «antes» aprobados). 135/135 en carpeta de 2, de 14 y documento elegido, y 50/50 en casos extra. Sin probar: laptop, instalable, Ollama/LocalAI. Lo construido: unir la pregunta anterior solo en la búsqueda del proyecto (no en la pista), cuando `isFollowUp`, nunca en modo coder.
- Carpetas pequeñas incompletas (31/12): **medido, plan SIN APROBAR** (análisis con Claude Opus 5.6). Causa: `folder.index.preselect` elige 3-5 archivos y `MAX_FRAGMENTS` limita a 6, aunque todo quepa; `contratos.md` ya decía que se mandan enteros. Propuesta: en `file.selector.selectFiles`, mandar todos si suman ≤6000 caracteres, salvo preguntas globales, listados, documento elegido o si algún archivo trae una orden fuerte. Aparte, por decidir: avisar «leí 5 de los 14 archivos…» cuando no caben.
- Modelos descartados enviados a la papelera de indomita (31/12, permiso del usuario): Qwen3.5-9B Q6_K y Phi-3-mini. Se conservan Qwen3-Embedding-4B (fase 3), el 14B (está en el catálogo) y los tres rerankers (descartados el 30/12, pero el código conserva la función apagada): decidir.
- Permiso del usuario (31/12): en indomita se pueden descargar modelos y paquetes sin preguntar cada vez.
- Error resuelto (31/12): con otro programa en la tarjeta, 16k fallaba. En Windows el motor no ve la memoria ajena sin un modelo cargado; `window.fit.js` lee también `nvidia-smi`.
- Hallazgo sin corregir: clonar Storm pone Hermes (`general-fast`) como General en vez del 7B que muestra Storm (`duplicateProfile`, profile.service.js). Pendiente de decisión del usuario.
- La regla de decidir por modelo y memoria la pidió el usuario (30/12): amplía la de «Perfiles de hardware» de CLAUDE.md, falta su permiso para escribirla.
- Resultado (30/12, indomita, v4.1.0.75): ningún modelo supera al General actual. 7B 54/67, 14B 54/67 y más lento, Qwen3.5-9B 51/67, Llama 8B 47/67. Qwen3.5-9B además cierra Tempest con el motor actual: no elegirlo en un perfil. Buscador: Qwen3-Embedding-4B entrega 62/67 con 4 trozos y bge-m3 60/67 (hoy 57). Pendiente: medir respuestas finales con 4 trozos y repetir en v4.1.0.76.
- Requisito del usuario (30/12): reemplazo de un modelo recomendado (sin implementar; plan y aprobación pendientes). Vale para cualquier función (documentos, visión, general...).
  - La app solo recomienda y descarga el modelo nuevo.
  - Si el equipo tiene el viejo, en la pestaña Modelos su tarjeta sale en gris, se ve como instalado y ofrece «Reemplazar».
  - Sin pulsar «Reemplazar» se sigue usando el viejo.
  - «Reemplazar» abre una ventana con el nombre del modelo viejo y dos opciones: «Eliminar» (borra el archivo del disco) o «Ignorar» (el archivo se queda en el disco).
  - Con cualquiera de las dos, los perfiles recomendados (Breeze, Storm) pasan al nuevo y el viejo deja de verse y de poder elegirse en ellos.
  - Puntos añadidos y aprobados por el usuario (30/12):
    - Primero se descarga el nuevo y se comprueba que carga; solo después se cambia o se borra el viejo.
    - Antes de eliminar, avisar si otro perfil (propio o clonado) u otra función usa el modelo viejo.
    - La ventana lleva «Cancelar» y solo un administrador puede reemplazar.
    - En el buscador de documentos, al cambiar de modelo hay que volver a indexar.

### Carpetas grandes: plan SIN APROBAR (29/12, Opus 5.6 + Gemini + Codex)
- Causa probable (leída en el código, sin medir): si alguna palabra coincide solo entra 1 trozo por significado, y las palabras se buscan solo en los archivos preseleccionados.
- Medir primero: carpeta chica contra 300 archivos con distractores parecidos, y el caso «trozo correcto puesto a mano».
- Cambios de uno en uno: buscar palabras en todos los archivos; 4, 8 y 12 trozos por significado; fusionar por posición sin duplicados, conservando nombre de archivo y encabezado. Reranker solo si no alcanza.
- Aprobado (29/12, usuario): medir además una segunda vuelta con los siguientes fragmentos cuando no lo encuentra o salta el aviso; una sola vez y apagada.
- Meta (Breeze, 300 archivos): dato entregado 55/67, correctas 42/67, sin dato 24/32, errores sin aviso 8 o menos.
- 29/12 (aprobado): medir y corregir de uno en uno, todo apagado. Base medida: carpeta chica 59/46/26/8, 300 archivos 36/30/24/13 (entregado/correctas/sin dato/errores sin aviso); 22 de 37 fallos son de búsqueda.
- 29/12 (NEXUS): construidos y **apagados** `folderAllWords`, `folderMeaning4/8/12`, `folderFusion` y `folderNextRound` (515 pruebas). Mejor variante, fusión (3 pasadas): 40/34,3/29/12,3; no cumple la meta. Segunda vuelta: gana 2 y empeora 5,5 por cada 100. Sin probar: documento largo, correctas en carpeta chica, desktop e instalable. Sin commit.
- 29/12 (aprobado: medir reranker): **en pausa**. Fusión + reranker (1 pasada): 34/28/26/15, peor que fusión sola. Falta reranker + 4 trozos, carpeta chica y documento largo. Proyectos `eval-medicion-*-r297` conservados.
- 30/12 (NEXUS), medición cerrada: reranker + 4 trozos 44/33/29/11, descartado. Fusión falla en carpeta chica (40 contra 46) y documento largo (6/7, base 7/7): ninguna variante cumple y todo queda apagado.
- DECISIONS (borrador): reranker en CPU con `gpuLayers 0` (+1 a 1,7 s y unos 170 MB de VRAM); descartado porque no mejora las correctas. Errores resueltos: la app no encontraba el modelo (`appPaths` no exporta la carpeta de modelos) y `medir.js` con dos motores daba `CUDA error`.
- DECISIONS (borrador): opciones: buscar palabras en todos los archivos, más trozos por significado, fusión por posición y segunda vuelta; ninguna encendida. Descartado por ahora: segunda vuelta (empeora más de lo que gana y añade unos 4 s). Límite: 30 de los 300 archivos son copias de otras sedes con otras cifras, caso duro a propósito.

### Resumen de la noche (29/12, NEXUS)
- Guardado y subido a work: tokens y tablero (v4.1.0.72), aviso de cita ajena y plan de Tempest Cliente (v4.1.0.73), órdenes escondidas (v4.1.0.74). 506 pruebas pasan.
- Órdenes escondidas: aviso, delimitado y enlaces encendidos; la marca por línea queda apagada. No evita que el modelo obedezca datos falsos: no anunciarlo como protección contra inyección.
- Sin probar: todo lo de la noche en desktop e instalable; aviso de cita ajena dentro de la app; órdenes en web, visión, parche y comparación.
- Por ver por el usuario: capturas 238A/238D; hora y tokens en la app; las 2 decisiones de claude/plan-tempest-cliente.md.
- Error visto, sin corregir: un proyecto borrado después de indexar reaparece a los segundos con los archivos del índice.
- Pendiente de pasar a Jira: resultados del aviso de cita ajena y de órdenes escondidas.

### Fuente de cada dato (28/12, NEXUS)
- 28/12: opción 1 construida y **encendida por defecto** con aprobación del usuario («Frase en la que parece basarse»), con acierto medido de 68 a 75 %. Sin probar: desktop, instalable, usuario sin admin, copiar/voz.
- Plan (análisis con Opus) aprobado por el usuario; aprobado solo el paso 1: elegir la frase por código y medirla, sin tocar el chat ni la pantalla.
- Decisiones: si no encuentra la frase, no dice nada; quitar «Cita:» cuando haya desplegable (aún no hecho).
- Paso 1: `backend/utils/source.finder.js`, `tests/source.finder.test.js`, `claude/medicion/fuentes.js` y `revision-fuentes.json` (aciertos revisados a mano); `answer.check.js` solo exporta más funciones. 478/478. Sin commit.
- **No llega a la meta**: 68 a 75 % correctas entre mostradas (meta ≥95 %); sin dato 1, 1 y 0 de 32 (cumple). Pasos 2 en adelante sin empezar. Reglas sin ajustar con m1–m4.
- DECISIONS (borrador): elegir la fuente solo por código. Fallos: la respuesta equivocada suele copiar una frase real de otra cosa, y el código la da por apoyo (8 a 10 por pasada); en respuestas correctas a veces marca una frase secundaria. Las variantes más estrictas llegan a 80 % como mucho y bajan la cobertura.
- El usuario eligió mostrarlo como «Frase en la que parece basarse, compruébalo». Construido el resto del plan tras el interruptor `sources`, **apagado**: `services/context/source.attach.js`, `frontend/modules/sourcesView.js`, filas de Excel en `<contentId>.rows.json`, `[DONE].sources` y el historial. 483/483, sin commit.
- Probado en la app (NEXUS, capturas 232D). Sin probar: desktop, instalable, usuario sin permisos de administrador, copiar/compartir/leer en voz alta, releer una carpeta ya vinculada antes del cambio (solo prueba automática).
- DECISIONS (borrador): error: la página salía vacía cuando el trozo enviado acababa antes de la marca; ahora se calcula sobre el texto completo y solo si la frase es única. `localai.service.js` no cambió: ya enviaba solo {role, content}.
- 28/12: 6 preguntas en chats nuevos sobre m1 (NEXUS, valores por defecto): 5/6; la del precio de imprimir contesta otro dato sin aviso. Página y fila correctas en las 5 con desplegable. Capturas 235D.

### Cita con solo el nombre del archivo (28/12, aprobado y aplicado; sin probar en la app)
- Se quita como cualquier cita que no es real, sin aviso. Antes/después: 221A/221D.

### Tres huecos de la comprobación (27/12, NEXUS, aprobado y aplicado; probado en la app, captura 218D)
- La pregunta ya no sirve de cita, se compara con lo enviado y un «no está» no apaga el aviso de otras frases. 456/456. Antes/después: 217A/217D (textos inventados, llamando a la función).
- DECISIONS (borrador): error: las fuentes incluían la pregunta y todo el proyecto. Límite: un dato tomado de un mensaje anterior puede avisar aunque sea correcto.

### Modo de imágenes por carpeta (27/12, NEXUS, aprobado y aplicado; sin probar en la app)
- Selector «Imágenes» (Omitir / Solo texto / Completo) al agregar y en cada ruta, debajo de ella. Nuevas en «Solo texto»; las ya agregadas siguen en «Completo». 454/454 pruebas. Laptop y desktop.
- «Agregar» solo aparece al escribir una ruta a mano (Enter también agrega); pedido del usuario. Sin probar en la app.
- DECISIONS (borrador): opción por carpeta; descartado ponerlo en el perfil, porque obligaría el mismo modo en todas. «Antes»: 214D (leyendo 24 archivos con imágenes).
- Probado en la app: diseño compacto, «Omitir» (9 archivos, 15 omitidas) y «Solo texto» (24, 5 sin describir). Capturas 215A/215D y 216D.
- **Sin probar:** modo «Completo» desde otro modo, ruta escrita a mano con Enter y cuánto tarda cada modo.

### Avance de lectura de carpetas (26/12, NEXUS, pedido y aprobado)
- «Leyendo N de M (faltan X): archivo». Endpoint nuevo en memoria. Probado en la app (27/12, NEXUS, captura 214D). Origen: la carpeta de pruebas del usuario, con 16 imágenes, parecía trabada en «Leyendo…».

### Orden de trabajo (27/12, decisión del usuario)
- 1) Terminar el análisis de documentos; 2) puntos de la revisión externa; revalorar los pendientes de la 4.0. Sección «v4.x — Análisis de documentos y puntos de la revisión externa» agregada a ROADMAP (aprobada). Sin decidir: mover o retirar pendientes de la 4.0.
- Huecos vistos en la comprobación (análisis con Opus, sin probar en la app): cita tomada de la pregunta pasa; se compara con todo el proyecto y no solo con lo enviado; un «no está» en cualquier parte apaga el aviso. Además, con más de 300 fragmentos se apaga la búsqueda por significado dentro de los archivos.

### Corregir la comprobación de citas (27/12, NEXUS, aprobado, aplicado y probado en la app)
- 453/453 pruebas automáticas. En la app: capturas 210D (isla, sigue mal pero avisa) y 211D (investigadora, bien). Antes/después: 210A/210D y 211A/211D. «Respuesta solo cita» sin repetir en la app. Límite: un nombre solo al inicio de la frase no se reconoce.
- Prueba del usuario en la app: 3 bien, 1 a medias, 2 mal sin aviso (detalle en pruebas.md). Propuesta: la cita debe mencionar lo contestado y avisar si la respuesta es solo cita. «Antes»: 210A (isla, «¿Desde qué isla se graba el programa?»). 211A («¿A qué investigadora dejaron sin el Nobel porque se lo dieron a su jefe?»: ahora la cita es la correcta, pero sin respuesta). Falta aprobar el código.

### Que invente menos, bloque E (26/12, NEXUS, aprobado)
- Decisión del usuario (26/12): sin el aviso «no pude comprobar de qué frase sale»; solo se avisa cuando algo no cuadra (palabra ausente, cifra o nombre que no sale, respuesta de memoria). Probado con la prueba automática, sin probar en la app.
- Cita obligatoria comprobada por código, más revisión de nombres propios.
- Medido (una pasada): documentos inventados, inventos 2 (antes del E, 3), ambos con aviso, largo 7/7. Documentos del usuario: dato presente 10 de 12, los 3 ausentes dijo que no.
- **Límites vistos:** una cita real pero que no contesta la pregunta pasa (la de la isla sigue mal y sin aviso); respuestas correctas sin cita llevan aviso (ruido); un «No lo encontré» de más. **Sin probar:** desktop, documentos del chat y adjuntos (no piden cita), ver en la ventana el reemplazo del texto, Cita en conversaciones largas.
- DECISIONS (borrador): mostrar la cita solo si pasa la comprobación (descartado mostrarla siempre: copiaba encabezados y títulos). Error: el aviso se apagaba si la cita contenía «no está».

### Que invente menos, bloque D (26/12, NEXUS, aprobado)
- Causa principal: si ninguna palabra coincidía, el archivo no se mandaba al modelo. Ahora: proyecto pequeño entero, grande por fragmentos según significado.
- Medido (una pasada, documento largo inventado y repetitivo): 2 de 7 → 6 de 7; inventos sin aviso 0; documento corto 4/4; «con otras palabras» 1 de 3, sin cambio real (varía 1 a 2).
- Capturas 209A (texto) / 209D. **Sin probar:** desktop, aviso «de memoria» en la app, búsqueda por significado apagada, carpetas de cientos de archivos (más de 300 fragmentos no usa significado), tiempo de indexado en una carpeta grande.
- DECISIONS (borrador): fragmentos por significado en lugar de solo archivos; errores: la elección por archivo ganaba a la de fragmento, y la nota «no aparece X, di que no lo encontraste» hacía rendirse al modelo en paráfrasis.

### Que invente menos, bloque C (26/12, NEXUS, aprobado)
- Menos variación al leer (0,1 / 1,05), aviso de cifras no leídas y aviso visible de palabras ausentes.
- Medido (una pasada): inventos sin aviso 3 → 0; los 2 que quedan en archivos salen avisados. Dato presente 4/4, sin falsas alarmas tras ajustar (la primera versión avisaba en «¿Cuánto es el pago extra de fin de año?»). «Con otras palabras» sigue 1 de 3.
- Capturas 208A (texto) / 208D. **Sin probar:** desktop, aviso de cifras en la app (solo prueba automática), adjuntos, documentos del chat, web, streaming con reconciliación de parches.
- DECISIONS (borrador): avisar y no bloquear (bloquear perdía respuestas buenas); descartado avisar cuando faltan casi todas las palabras (es una paráfrasis). Límite: el aviso no detecta un dato mal atribuido cuyas palabras y cifras sí están.

### Que invente menos, bloques A y B (26/12, NEXUS, aprobado; usuario fuera, sigue Claude)
- Medido con `scripts/eval-inventos.js` (23 preguntas, documento inventado, una pasada). Antes → después: inexistente o personal 2 inventos → 0; ausente con palabras del texto 3 → 3; ausente sin palabras 0 → 0; dato presente 4/4 → 4/4; con otras palabras 2 incorrectos → 2; cultura general 3/3 → 3/3. El juez del «antes» daba por buena una respuesta mala («12» contaba como «2»); corregido.
- La nota de palabras ausentes llega al modelo, pero el 3B no la obedece en «depósito», «quién firmó» y «cuánto cuesta un lugar». **Propuesta para el bloque C:** aviso visible escrito por código, junto con la comprobación de cifras. No se hizo: cambia lo que ves y puede dar falsas alarmas.
- Capturas 207A/207D («¿En qué año se firmó el Tratado de Valmora?»: antes «1920», después dice que no lo tiene).
- **Sin probar:** desktop, el aviso de búsqueda web vacía en la app, la ruta sin streaming, otros idiomas, instalador. El modelo varía entre pasadas.
- DECISIONS (borrador): reescribir solo temas sueltos (descartado: quitar la reescritura del todo); permitir «no lo sé» en el prompt global; aviso web escrito por código. Error: la primera versión de la regla confundía «agujeros» con la preposición «a»; lo cazó la prueba.

### Varias carpetas por proyecto (25/12, NEXUS, aprobado por el usuario)
- Ventana: arriba solo las rutas, cada una con ✕, más «Agregar» y «Actualizar»; abajo solo lo subido a mano; el código de Patch Mode, plegado y con su propia carpeta. Par de capturas 206A/206D.
- 446/446 y prueba en la app (dev, datos temporales). **Sin probar:** desktop, instalador, proyecto real convertido desde la app, más de 500 por carpeta o 2000 por proyecto.
- DECISIONS (borrador): evaluado un manifest por carpeta (descartado: cambia todos los lectores y repite claves) y uno único con `label/ruta` (elegido). Código separado de las rutas porque escanear documentos creaba snapshot y apagaba «No encontré eso». Rutas anidadas rechazadas. Error resuelto: escribir rangos de reemplazo mal ordenados duplicó líneas; lo detectó `node --check`.

### Borrador para DECISIONS.md — carpeta vinculada (25/12)
- **Ubicar archivos.** Evaluado: leer todo y elegir por palabras (lo anterior), mapa sin IA, resumen con IA, índice por significado. Elegido: mapa determinista más un vector bge-m3 por archivo, creado en la primera pregunta. Descartado: resumen con IA (lento y puede inventar) y nomic (error de longitud, residente en GPU).
- **Lista de archivos.** La escribe Tempest; el 3B omitía carpetas.
- **Dato que no está.** Respuesta sin modelo solo en preguntas de dato concreto; «En general:» la salta. El 3B inventaba.
- Errores: `\b` tras vocal acentuada no corta palabra en JavaScript.
- Limitaciones: 500 archivos y 6 niveles; los ilegibles no salen en el mapa; sin aplicar en proyectos con snapshot de código.

### Decisiones tomadas por Claude (usuario dormido) — REVISAR (25/12, NEXUS)
- **Mapa de carpeta, primera entrega** (diseño analizado con Claude Opus 5.6): `folder.map.js` y `folder.index.js` nuevos; cambios en `linked-folder.service.js`, su provider, `file.selector.js`, `assembler.js` y `doc.embedder.js` (`rankTexts`).
- El índice usa la función «Búsqueda en documentos» (mismo interruptor, modelo y corte). Descartado: función nueva aparte y usar nomic. Para revertir: `git revert` del commit v4.1.0.47.
- Se indexa en la primera pregunta, no al escanear. Un vector por archivo (ruta, descripción y primeros 1500 caracteres).
- El mapa solo se envía cuando preguntas qué hay; no en todos los mensajes.
- Límites sin cambiar: 6 niveles (ahora se avisa en el escaneo) y 200 archivos.
- **Probado** (datos temporales, API, 5 archivos inventados): subcarpetas, dos paráfrasis correctas, «carpeta ventas» correcta; 441/441 pruebas.
- **Falló:** a «¿Qué archivos hay en la carpeta?» el 3B omitió la carpeta `ventas/`. Propuesta: que Tempest escriba la lista sin pasar por el modelo.
- **Sin probar:** en la interfaz, carpeta grande, PDF u Office, desktop. Los archivos ilegibles no salen en el mapa. No corregido: el error de nomic con mensajes largos (falta tu captura).
- **Mensajes largos (25/12):** el embebido local acorta el texto si no cabe (antes devolvía nulo) y el snapshot busca con la pregunta, no con el adjunto. Evidencia 204A/204D.
- **Límite de la carpeta: 500 archivos** (antes 200; un 200 guardado se toma como el valor viejo). Medido con 520 txt chicos: escaneo 0,5 s, primer índice 19 s, por mensaje 0,35 s. Sin medir con PDF u OCR.
- El «No encontré» de documentos del chat ya no dice que busca solo por palabras. `package.json` excluye `models-localai/` del instalador (**sin probar**: no se compiló).
- **Pendiente tuyo:** documentos oficiales (ARCHITECTURE, FLOW, ROADMAP, DECISIONS, MODELS): no los toqué; borrador abajo.

- **«No lo encontré» (25/12, opción A, aprobada al decir «no me pidas permiso»):** en un proyecto, una pregunta de dato concreto sin coincidencias se contesta sin modelo; «En general:» la manda al modelo. Capturas 203A (inventaba «cada cuatro meses») y 203D. Descartado: cortar toda pregunta sin coincidencia o solo las que dicen «archivos». Límites: una pregunta general de dato («¿quién pintó…?») también se corta; no aplica si el proyecto tiene snapshot de código.
- **Segunda ronda (25/12, el usuario dejó a Claude a cargo):** la lista de archivos ahora la escribe Tempest sin el modelo y avisa si quedaron fuera. Para revertir: `git revert` de v4.1.0.48.
- Probado: PDF, Word y Excel; usuario sin admin; búsqueda apagada; 6 niveles sí y el 7.º no; lista en la ventana del navegador.
- **Limitación importante:** con 230 archivos solo entran los 200 más recientes; el dato de un archivo viejo quedó fuera y el 3B respondió algo genérico inventado. Con la búsqueda apagada y una paráfrasis también inventa. Decidir: subir el límite y/o contestar «no está» sin modelo.
- Sigue sin probar: desktop, Electron, carpetas reales grandes (código) y la descarga de bge-m3.


- 23/12 (NEXUS, dev): arreglado «proyecto o chat renombrado o borrado que reaparece» (capturas 122A-126A): la interfaz actualiza el chat activo y el backend responde 404 `chat_missing` sin recrear. 366 pruebas. «Después» de QA en la app (NEXUS, dev, turno 25): pasa, casos 1-6 (122D-128D), nombre viejo (132D), 7 simulado y 8 (133D). Desktop sin probar.
- 23/12 (NEXUS, dev): acciones por mensaje aplicadas (barra al seleccionar texto con Copiar y Citar, Editar, Compartir, Intentar nuevamente). Solo frontend. QA (NEXUS, dev, turno 25): pasan los nueve puntos (modo imagen marcado a mano; copiar y guardar interceptados). Desktop sin probar.
- 23/12 (NEXUS, dev): barra lateral, 6 pendientes aplicados (orden por último mensaje, subir al enviar, proyectos abiertos recordados, proyectos arriba, «Seleccionar chats» con «Cancelar», «Eliminar proyecto»). 343 pruebas; la orden de `listChats` comprobada con datos temporales. Interfaz **sin probar** (falta el «después» de 93A-96A). Desktop sin probar. Sin commit.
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

- Doblaje de voz (21/12, NEXUS, solo diseño, sin código): será la siguiente función tras el cierre. Decisiones del usuario sobre la interfaz: entrada «Doblar audio» en el menú «+»; panel en tres pasos (configurar, revisar traducción opcional, resultado) como el del transcriptor; varios idiomas destino a la vez, limitados a los que habla el modelo de voz; voz original (clonada) como predeterminada, más voz de biblioteca y muestra subida, con «Escuchar muestra» antes de elegir; al pulsar «Continuar» se abre el explorador para elegir el destino; salida video con la pista nueva o solo audio; nombre igual al original y, si existe, número estilo Windows « (2)»; con varios idiomas, una subcarpeta por idioma; el trabajo sigue en segundo plano con barra, minimizar y cancelar. Requisito del usuario (21/12): al empezar a trabajar sale una ventana como la de Transcripción, con barra de avance e indicador de cuánto falta para terminar. Sin decidir: si el chat queda usable con cola mientras dobla (recomendado) y si la revisión es una pestaña por idioma. Riesgo anotado: clonar voces sin permiso.

- Modelos para el doblaje (21/12, NEXUS): Chatterbox Multilingual V3 (MIT) descargado por el usuario en `D:\Descargas\voz\chatterbox-v3\` (8 archivos, 3,1 GB; tamaños y sha256 de los 4 grandes verificados contra Hugging Face); no se verificó que `s3gen_v3` sea el par del T3 v3. Candidato de traducción: TranslateGemma 4B Q4_K_M de `42ailab` (2375 MB, licencia Gemma, sha256 `7f7357c14abd…`), aún sin descargar ni integrar. Qwen3-TTS 0.6B queda como alternativa. Todo sin probar con `node-llama-cpp` ni con Python.

- Doblaje, bloque 0 (21/12, NEXUS, dev, prueba suelta fuera del repo): Chatterbox Multilingual V3 carga y genera en la RTX 4050 con el venv actual (torch 2.14.1+cu130, transformers 5.27.1, Python 3.14), sin tocar versiones. Pesos: `t3_mtl23ls_v3` + `s3gen_v3` (con `strict=False`; solo faltan `tokenizer._mel_filters` y `tokenizer.window`, que se recalculan) + `ve.safetensors` + `conds.pt`. Todo en fp32: carga 3,0 GiB, pico 3,12 a 3,14 GiB. Español 4,28 s de audio en 5,4 s; inglés 4,36 s en 4,0 s (con cfg_weight 0). Whisper transcribe ambas casi literal. Marca de agua Perth cargó. Se instalaron con --no-deps 5 paquetes (unos 35,5 MB): resemble-perth 1.0.1, torchaudio 2.11.1, s3tokenizer 0.3.0, conformer 0.3.2, omegaconf 2.4.0; para la prueba se simularon `onnx` y `pkg_resources` y se saltó el `__init__` del paquete. Código fijado en el commit ab55923 de resemble-ai/chatterbox (317 KB, en scratchpad). Estado previo del venv guardado con pip freeze. Calidad al oído: el usuario confirmó que suena bien (21/12, frases por defecto, sin clonar). Sin probar: voz clonada, frases largas, escritorio, Python 3.12/3.13.

- Doblaje, bloques 1 a 4 (21/12, NEXUS, dev; plan aprobado por el usuario): hecho `services/dubbing/` (`languages.js` con las 19 lenguas de la voz, `segments.js` con unir/ranuras/estimar/tempo, `output.naming.js` con « (2)», `translator.js` con plantilla de TranslateGemma y modo General), `transcribeSegments` y `parseSegmentsJson` en `provider.whisper.js`, y `runExclusive` en `model.lifecycle.js` con `runExclusiveTask` en `gpu.residency.js` (visión e imagen no entran mientras dura). 204 pruebas automáticas, todas pasan (27 nuevas). Transcripción con tiempos probada con Whisper real (idioma auto detectado). TranslateGemma real probado por el motor de Tempest: traduce bien (4,4 s la primera con carga, 1,0 s la siguiente).
- Error resuelto (21/12, NEXUS): con TranslateGemma el proceso se cerraba solo (`ggml-cuda.cu:98: CUDA error: invalid resource handle`, sin mensaje de JavaScript) al liberar el contexto tras generar. La traducción en sí estaba bien. Causa: la caché de ventana deslizante de gemma3 en CUDA al hacer `context.dispose()`; no dependía del envoltorio, de flash attention ni de las opciones de generación (se descartaron una a una). Arreglo: `swaFullCache: true` cuando la arquitectura es gemma3 (`llama.provider.js`, `_createSession`). Sin probar: otros modelos gemma3 y gemma-2 en CUDA, escritorio.

- Doblaje, bloque 5 (21/12, NEXUS, dev): función `dubbing` registrada en `function.registry.js` (motor Python, apagada avisa, sin disparadores); `profile.store.js` valida motor, modelo `chatterbox-mtl-v3`, traductor (`translategemma` o `general`) y 6 parámetros; `profile.service.js` la trae apagada en Breeze y Storm con el modelo de voz asignado, la mete en `MEDIA_FUNCTIONS` (no se copia al clonar, nace apagada y sin modelo en perfiles de usuario) y actualiza perfiles guardados (`_withAutoDubbing`); `profile.estimate.js` la excluye del cálculo de VRAM. Catálogo: `chatterbox-mtl-v3` (8 archivos, 3,2 GB, `chatterbox.files.json` con sha256 reales y revisión fija de ResembleAI/chatterbox) y `translategemma-4b-q4` (2,49 GB, 42ailab, revisión fija), ambos opcionales siempre (`ALWAYS_OPTIONAL`) y fuera de «Descargar todos»; carpetas `chatterbox-v3/` y `translategemma-4b/` para que «Ubicación» = `D:\Descargas\voz` encuentre lo ya descargado. Editor: bloque «Doblar audio» en `modelProfiles.js` (interruptor, motor, voz, traductor, descargas con aviso de licencia, 6 parámetros, validación al guardar). 211 pruebas automáticas, todas pasan (7 nuevas en `dubbing.profile.test.js`). Sin probar: editor en pantalla (navegador), descarga real de los dos modelos, perfil clonado y usuario no administrador en la interfaz, escritorio. Pendiente del bloque 6: instalar las 5 dependencias de PyPI (~35 MB) al descargar la voz.

- Doblaje, bloque 6 (21/12, NEXUS, dev): voz Chatterbox en el sidecar. Código de inferencia copiado a `backend/python/sidecar/vendor/chatterbox/` (mtl_tts.py + models/, commit ab55923c, MIT, con LICENSE y PROCEDENCIA.txt, sin cambios); `voice_jobs.py` (carga con safetensors y `strict=False`, simula `pkg_resources` y `onnx`, voz de referencia opcional, progreso por frase, cancelar); rutas `POST /v1/voice/jobs`, `GET` y `POST .../cancel` en `tempest_sidecar.py` (salida solo dentro de `data/dubbing`, rechaza un segundo trabajo mientras corre otro de voz o video, `voice_running` en health); cliente `startVoice/voiceStatus/cancelVoice` en `python.sidecar.js`; `requirements-voice.txt` (5 paquetes, ~35 MB) con `installVoice` sin dependencias, que corre al descargar la voz (`model.downloader.service.js`) y al instalar el motor. Probado con motor real: 2 frases (es y fr) con voz clonada de una referencia en inglés; Whisper las transcribe casi literal; carga en frío 88 s desde D: (3 s con caché), pico de VRAM 3,49 GiB con clonación; la GPU vuelve a su nivel base al terminar o cancelar; cancelar a los 3 s funciona; el segundo trabajo se rechaza con 409. 213 pruebas automáticas, todas pasan. Sin probar: instalación de los 5 paquetes desde cero, descarga real de la voz, escritorio, textos largos (>1000 caracteres), idiomas distintos de es/fr/en.
- Decisión (bloque 6): `API_VERSION` del sidecar sigue en 1; Node detecta la voz por la ruta. Pendiente: decidir con el usuario si sube a 2.

- Doblaje, bloque 7 (21/12, NEXUS, dev): `dubbing/mixer.js` (decidir por frase si cabe, se acelera con `atempo` o hay que acortar; contenedores mp4, m4v, mov, mkv y wav, mp3, m4a, flac, ogg con respaldo mp4/wav; mezcla con ffmpeg y progreso) y `dubbing/wav.util.js` (lee y escribe WAV, remuestrea, arma la línea de tiempo de la voz). Decisión: las voces se colocan en una línea de tiempo hecha en Node y ffmpeg solo mezcla dos entradas, porque `ffmpeg-bin` de esta laptop es un build de 2018 (N-92722) sin `amix normalize` ni `adelay all`; así funciona igual en el build 8.0 del catálogo. El original baja `backgroundDb` (−18 dB) solo mientras habla la voz (+0,15 s antes y +0,25 s después) y vuelve después; el video se copia sin recodificar. Probado con ffmpeg real: mezcla de dos voces, video mp4 con copia de video y aac, bajada medida de 18 dB dentro de la voz y nivel original después. 222 pruebas automáticas, todas pasan (9 nuevas). Sin probar: audio con voz real de doblaje de punta a punta, videos con varias pistas de audio (solo se toma la primera), build 8.0 de ffmpeg, escritorio.

- Decisiones del usuario para el doblaje (21/12, aprobadas con «Sí, apruebo»): voz original bajita de fondo (−18 dB, ya hecho en el bloque 7), un solo hablante y videos de hasta 15 min, traductor TranslateGemma con General de respaldo, `API_VERSION` 3, biblioteca de voces después de la v1.
- Doblaje, bloque 8 (21/12, NEXUS, dev): `dubbing/pipeline.js` (preparar → transcribir en reserva de GPU → traducir fuera de la reserva → revisión opcional → voz en reserva de GPU con un solo trabajo para todos los idiomas → acortar con General las frases que no caben y repetir solo esas → acelerar → mezclar; progreso ponderado y tiempo restante), `dubbing.service.js` (un doblaje a la vez, estados queued/running/review/done/error/cancelled, avisos si está apagada o faltan modelos, reanudar sin repetir lo hecho, editar traducciones, entregar a una carpeta con « (2)», borrar), `job.store.js` (estado en `data/dubbing/<id>/job.json`, salidas en `outputs/dubbing/<id>/`), `media.js` (ffprobe y extracción), `routes/dubbing.routes.js` registrada en `server.js` (`GET /dubbing/status`, `POST /dubbing/jobs`, `GET /dubbing/jobs`, `GET|DELETE /dubbing/jobs/:id`, `POST .../cancel|resume|continue|deliver`, `PUT .../translations/:language`) y `API_VERSION` 3. El servidor nunca escribe fuera de su carpeta: elegir carpeta (`deliver`) solo vale desde el mismo equipo (loopback); un cliente remoto descarga por el enlace `/outputs/dubbing/...`. El archivo subido se borra al terminar o al borrar el doblaje. 232 pruebas automáticas, todas pasan (10 nuevas con motores simulados). Sin probar: todo el flujo con los motores reales (bloque 10), las rutas por HTTP con la app abierta, usuario sin permisos de administrador, escritorio. Límite conocido: una sola pista de audio, un solo hablante, 15 min.

- Doblaje, bloque 9 (21/12, NEXUS, dev): panel «Doblar audio» en `frontend/modules/dubbing.js` (formulario, revisión opcional, progreso con tiempo restante, minimizar con ficha, cancelar, reanudar, resultado con enlaces y mensaje «Doblaje …» en el chat; retoma un trabajo activo al recargar), entrada en el menú «+», modal en `index.html`, estilos en `modals.css`, funciones en `api.js` y enlace en `app.js`. En Electron, «Continuar» abre el explorador de carpetas y al terminar copia con `deliver`; sin Electron o en modo cliente se descarga por enlace. El panel se abrió en el navegador y la maqueta se ve bien; no se pudo probar contra el backend porque el Tempest abierto en esta laptop (electron, PID 34764) corre el código anterior: hay que reiniciar `npm start`. Pendiente: «Escuchar muestra» (falta un endpoint que sintetice una frase corta con la voz elegida; no está en la v1 aprobada) y toda la prueba de punta a punta (bloque 10).

- Doblaje, reanudar tras cerrar la app (21/12, NEXUS, dev): el servidor marca `interrupted` en un doblaje que quedó en running/queued sin proceso vivo, y `frontend/modules/dubbing.js` lo busca al abrir, abre el panel con «Reanudar» y recuerda en localStorage el que se cierra para no repetirlo. Prueba automática nueva (11/11 en el servicio). Sin probar: con la app y la voz reales. Pendiente aprobado por el usuario, sin aplicar: cuadro «Guardar como» con el nombre del original y « (2)» (`shell/dubbing.delivery.js`, IPC, `deliver` con `fileName`).

- Doblaje, «Guardar como» (21/12, NEXUS, dev): `shell/dubbing.delivery.js` (nuevo) abre «Guardar como» con el nombre del original y « (2)» si ya existe (un idioma) o un selector de carpeta (varios idiomas); IPC `dubbing:choose-destination` en `main.js` y `preload.js` (oculto en modo cliente); `deliver` acepta `fileName` y nunca pisa un archivo (crea « (2)»). Probado: sintaxis, diálogos simulados y 12/12 pruebas del servicio. Sin probar: el diálogo real de Electron (requiere reiniciar Tempest).

- Doblaje, términos que no se traducen (22/12, decisión del usuario): diseño aprobado, se implementa por último. Un solo momento de revisión, el del paso 2 tras traducir: tema (opcional, deducido por General y editable), términos detectados + glosario guardado del usuario (por tema), y tocar un término re-traduce solo las frases que lo contienen. Sin «Revisar» no hay ventana: usa glosario y detectados y el chat lista los conservados. Todo local, sin búsquedas en internet. Sin probar la calidad de la detección. Primera prueba real: el doblaje de 12 min en NEXUS terminó y se anunció en el chat; falta anotar cuánto tardó. Pedido nuevo: botón para copiar todo el texto (original y traducción) en la revisión.

- Doblaje, «Copiar texto» en la revisión (22/12, NEXUS, dev): botón `dubbingReviewCopyBtn` en `index.html` y `reviewAsText()`/`copyReview()` en `frontend/modules/dubbing.js`; copia por frase el original y la traducción (con las ediciones de pantalla) y los tiempos, con respaldo si falla el portapapeles. Probado: sintaxis y el texto generado con datos de muestra. Sin probar: la copia real con un doblaje en la app.

- Doblaje, dos archivos de glosario (22/12, NEXUS, dev; aprobado por el usuario): «Correcciones y traducciones fijas» (secciones [vocabulario] → prompt de Whisper, [reemplazos] → corrige lo transcrito, [traducciones] `término => traducción` con prefijo opcional `es:`) y «Términos que no se traducen» (un término por línea). Nuevo `backend/services/dubbing/glossary.js` (parseo, marcas ⟦n⟧ de protección, restauración); `translator.translateSegments` acepta `protector` y, si el modelo pierde una marca, retraduce sin protección (`unprotected`); `pipeline.js` aplica prompt/reemplazos tras transcribir; rutas `GET /dubbing/glossary`, `PUT|DELETE /dubbing/glossary/:kind` (corrections|keep, por usuario en `DATA_DIR/dubbing-corrections|dubbing-keep`); el glosario se congela en `job.request.glossary` al iniciar. UI: dos bloques Cargar/Descargar/Quitar en el paso 1. Probado: suite 242/242 y TranslateGemma real (Light Party, tank buster, Akh Morn conservados). Sin probar: la UI en la app, [traducciones] con modelo real, el prompt de Whisper en un doblaje, usuario sin admin. Pendiente aparte: detección automática, campo Tema y pronunciación en inglés (prueba de audio A/B/C sin escuchar aún).

- Doblaje, glosario probado en la app (22/12, NEXUS, dev, navegador integrado con servidor propio y cuenta de prueba): endpoints GET/PUT/DELETE correctos (archivo vacío y lista desconocida rechazados, sin token 401); el paso 1 muestra los dos bloques, el resumen tras cargar, Descargar visible y Quitar los restablece. Sin probar: un doblaje completo con glosario, el diálogo de archivo real de Electron, usuario sin admin.

- Doblaje, archivo de términos de FFXIV (22/12, a pedido del usuario): descargados 5,2 MB de nombres de acciones de XIVAPI v2 (solo consulta, sin claves) y generado `D:\Descargas\ffxiv-terminos-sin-traducir.txt` (63 KB, 4348 términos: jerga, trabajos, instancias AAC, 893 habilidades de jugadores y 3376 de jefes de la más nueva a la más antigua; filtradas palabras comunes de una sola palabra corta). Incluye la raid del video (Vamp Fatale). Validado con el parser y el protector. Límite: el archivo admite 64 KB, por eso las habilidades de jefes más antiguas quedaron fuera. Sin probar: un doblaje real con este archivo.

- Doblaje real con glosario (22/12, NEXUS, dev, servidor propio + API con cuenta de prueba): fragmento de 75 s del video M9S (inglés→español, voz del archivo, salida audio, con revisión), archivo FFXIV de 4348 términos cargado. Resultado: terminó en 153 s de trabajo efectivo tras la revisión incluida, 14 frases, 0 fallidas, 13 marcadas para revisar por ritmo; «Killer Voice», «Hardcore» y «Vamp Stomp» se conservaron en inglés; la frase 3 perdió una marca de «tank buster» y se tradujo sin protección (1 de 14). Limitación: si el modelo pierde una marca se pierde la protección de toda esa frase. Errores de traducción del modelo (p. ej. «bat» como «bate»). Sin escuchar el audio. Datos de prueba del glosario borrados.

- Doblaje del video completo (22/12, NEXUS, dev, servidor propio + cuenta de prueba; a pedido del usuario): M9S Guide de ~12 min, en→es, voz del archivo, salida video, archivo FFXIV de 4348 términos + 3 reemplazos, audio original a -40 dB (nueva opción por doblaje «Audio original de fondo»: request.backgroundDb, selector en el paso 1, ajuste del servicio/pipeline/ruta/api; suite 242/242). Resultado: terminó en 1898 s (31,6 min) de trabajo, 89 frases, 0 fallidas, 84 aceleradas (el español sale más largo que el inglés), 4 frases sin protección de términos. Entregado a D:\\Descargas con « (2)» sin tocar el original. Causa probable de la queja «suena doble»: voz original a -18 dB sobre el doblaje; sin oír el resultado. Sesión caducada: vigilante con reingreso. Sin probar: la opción en la UI de Electron.

- Doblaje, mezcla y «Remezclar» (22/12, NEXUS, dev; aprobado por el usuario): (1) la bajada del audio original cubre toda la frase original (`until: segment.end` en `placed`, `duckIntervals` en `mixer.js`) y no solo lo que dura el doblaje; (2) el doblaje terminado conserva el archivo original y la carpeta `voice/` (antes se borraban); solo `remove()` los borra; (3) `POST /dubbing/jobs/:id/remix` (`dubbing.remix`, `pipeline.remix`, `job.remix`) repite solo la mezcla con otro `backgroundDb` sin regenerar voz; sin voz o sin original guardado falla con `NO_VOICE`; (4) UI: selector y botón «Remezclar» en el resultado. Costo: ~35 MB de voz + el archivo original por doblaje de 12 min hasta borrarlo. Suite 245/245. Sin probar: el botón en la app y un remix real con ffmpeg; los doblajes anteriores a este cambio no se pueden remezclar.

- Doblaje, valores por defecto y preferencias (22/12, NEXUS, dev; aprobado por el usuario): «Audio original de fondo» nace en «Casi mudo» (antes «Según el perfil», -18 dB, que dejaba la voz original audible) y el panel recuerda la última elección de idioma, destinos, voz (la muestra subida no se guarda), resultado, volumen y revisión en localStorage `dubbingPrefs` (`savePrefs`/`applyPrefs` en `frontend/modules/dubbing.js`). Probado: sintaxis. Sin probar en la app. También: archivos `D:\\Descargas\\correcciones-doblaje-ffxiv.txt` y `ffxiv-terminos-sin-traducir.txt` (con «Static Aetherletting»). Probado por el usuario en su app: reanudar/limpieza del puerto, doblaje completo (job fdf4e227, 1968 s), «Guardar como» con « (3)», botón Remezclar visible.

- Doblaje, fallo de voz desbocada y plurales (22/12, NEXUS, dev; aprobado por el usuario). Evidencia: en el doblaje `fdf4e227` (89 frases) 31 voces duraron más del doble de su hueco (varias en 40,0 s = tope fijo de 1000 tokens de Chatterbox) y 78 frases se solapaban con la siguiente; de ahí las «dos voces» desde el segundo 26 (la frase 5 duró 30 s en lugar de ~4 s). Cambios: (1) `max_new_tokens` parametrizado en `vendor/chatterbox/mtl_tts.py`; (2) `voice_jobs.py`: tope por frase = (caracteres/8 + 2) s × 25 tokens/s y hasta 3 intentos, se queda la más corta, el resultado trae `capped`; (3) `pipeline.js`: si una voz no cabe en su hueco + 0,4 s se recorta con fundido de 80 ms (`.trim.wav`) y se cuenta en `notes.<idioma>.trimmed` (la UI lo muestra); (4) protector de términos con plurales (`withPlural`/`baseForms` en `glossary.js`): «light parties» ya coincide con «Light Party». Archivos de Descargas: términos con AoE, M9S, Vamp Fatale, Coffin Maker/Filler, Halfmoon; correcciones con «hard core» y «ether letting». Suite 247/247, py_compile ok. Pendiente: investigar por qué «acortar» no actuó en esas frases (ninguna quedó con `shortened`), y probar con los recortes `M9S prueba 5 min.mp4` y `M9S prueba 10 min.mp4` (Descargas). Sin probar: la voz real tras el cambio (requiere reiniciar Tempest: cambió el sidecar de Python).

- Doblaje, prueba de 5 min (22/12, NEXUS, dev; recorte de la guía, 39 frases, con glosarios y cambios de voz): 980 s, 0 frases fallidas. Voz a 40 s: 0 (antes 31 de 89 en el video completo); solo 2 voces > 2× su hueco; 18 frases recortadas por seguridad; «light parties» y «static Aetherletting» quedaron sin traducir. Pero «acortar» falló en las 23 frases con «Modelo no disponible (error)»: el doblaje llamaba a `shortenText` sin `modelPath`, y con el traductor TranslateGemma tampoco pasaba el modelo General. Corrección: `getStatus` entrega `settings.generalPath` (modelo General del perfil) y `pipeline.js` lo pasa a `shortenText` y a la traducción cuando el traductor es General. Prueba suelta con el General real: acorta 193→81 y 180→50 caracteres (queda telegráfico: pendiente afinar el prompt). Suite 247/247. Se repite el doblaje de 5 min para medir con el acortado activo.

- Doblaje, comparación con ElevenLabs (22/12, NEXUS): el usuario descargó el doblaje de ElevenLabs del video completo (877 s, mono 44,1 kHz, es) como referencia; transcrito con whisper-cli local (large-v3, 168 s). En los primeros 300 s: ElevenLabs 1406 palabras en español (≈4,7 pal/s, original EN 1056), mi doblaje de 5 min 619 palabras → el mío pierde ~41 % del contenido frente al inglés, sobre todo por el acortado (30 de 39 frases acortadas, telegráficas). ElevenLabs conserva todo el contenido y lo dice rápido; traduce casi todo («grupos ligeros», «posiciones de reloj») y solo deja M9S, Vamp, Hardcore, Aether Letting. Mi doblaje conserva los términos del glosario (objetivo del usuario). Conclusión: acortar menos y repartir el tiempo (voz hasta el inicio de la siguiente frase, tempo mayor) antes que resumir. «clock spot(s)» faltaba en la lista de términos. Pendiente: decisión del usuario.

- Doblaje, ajuste de ritmo y contenido (22/12, NEXUS, aprobado por el usuario tras comparar con ElevenLabs; sin probar con voz real aún): (1) el acortado ya no pide «segundos» sino un objetivo en caracteres (≈95 % de lo que cabe) y un prompt que conserva hechos, nombres y términos y exige frases completas; (2) ventana con retraso: cada voz puede pasarse hasta 2 s de su hueco y la siguiente empieza tras la anterior (`cursor`), sin pisarse; (3) `maxTempo` por defecto 1,5 (antes 1,3) en `dubbing.service.js`, `profile.service.js` y el editor; (4) términos de posición añadidos a la lista de Descargas (clock spot, stack, spread, cleave, uptime, soak, melee, ranged, adds, enrage, knockback, tether, bait, safe spot, hitbox, invuln). Error propio resuelto: en el bucle de acortado faltaba `measured` (lo cazó la prueba «una frase que no cabe se acorta»). Pruebas de servicio ajustadas a los nuevos huecos. Suite 247/247. Observación del usuario: en mi doblaje se oye una voz baja robótica de aviso (audio original del juego a −40 dB) que ElevenLabs no deja; y ElevenLabs decide mejor qué términos no traducir → refuerza el pendiente de detección automática de términos y de separación de voz (Demucs).

- CORRECCIÓN (22/12): la transcripción local del doblaje de ElevenLabs entró en bucle de Whisper desde ~100 s (la frase «y siempre con la necesidad de relojar su debuffo individualmente» se repite 392 veces). Las cifras de palabras de la comparación anterior (ElevenLabs 1406 palabras en 300 s, ≈4,7–5,5 pal/s, y «mi doblaje pierde ~41 %») NO son fiables y quedan anuladas; solo valen los primeros ~100 s. Los números de volumen, tono y espectro (LUFS, F0, rolloff) sí vienen del audio y no de la transcripción. Pendiente: retranscribir el audio de ElevenLabs con `-mc 0` (sin contexto previo) cuando la GPU esté libre y rehacer la comparación de contenido y términos.

- Doblaje, prueba de 5 min con ventana de retraso, acortado suave y tempo 1,5 (22/12 19:16–19:28, NEXUS, dev, 12 min, 39 frases): 941 palabras en español (antes 619; original EN 1056), 10 de 39 acortadas (antes 30), 0 fallidas, 0 errores de acortado, términos conservados (clock spot 4, stack 5, melee 5, AoE 7). Pero 29 frases con prisa (>1,15×) y 15 recortadas con fundido (antes 1); retraso estimado hasta ~2,3 s (37 de 39 frases empiezan >0,5 s tarde). Salida copiada a Descargas como «(doblado 2)»; sin escuchar por el usuario todavía. Siguiente decisión según su escucha: subir el retraso permitido o el tempo para recortar menos, o mejorar la traducción más corta.

- Doblaje, detección automática de términos (22/12, NEXUS, dev; aprobado por el usuario: capas 1+2+3, la capa 2 solo con General ≥ 8B; análisis de Opus 5.6 incorporado): (1) `glossary.detectTerms` por mayúsculas con palabras funcionales, contracciones, conectores solo «of (the|a|an)» e «in a|an»; (2) `translator.detectTermsWithModel` con el General, filtro literal con límites de palabra, grafía del texto, descarta minúsculas de una palabra y lanza el error de carga; (3) paso `detect` en `pipeline.js` antes de traducir, guarda `job.autoTerms` (reanudable); términos automáticos en lista aparte sensible a mayúsculas (`createProtector(...,{auto})`) y cascada usuario+auto → solo usuario → sin protección (`fallbackProtector`); (4) criterio ≥ 8B con `models.catalog.paramsBillions` sobre `defaultModelIdFor(perfil)`: hermes-q4 = 8 (Storm sí), qwen2.5-3b = 3 (Breeze no), qwen2.5-7b-q5 = 7 (no); (5) endpoint `POST /dubbing/glossary/keep/terms` (agrega sin duplicar, `appendKeep`) y bloque «Términos que se dejaron sin traducir» en la revisión. Suite 254/254. Sin probar: la capa 2 con un modelo real (hermes-q4 en Storm, qwen3-8b); el panel en la app; retraducir solo las frases afectadas al cambiar términos (no hecho, decisión pendiente del usuario); guardar términos rechazados; `thoughts: discourage` para Qwen3 (el 8B puede gastar los tokens razonando y devolver cero términos); GGUF de ruta libre sin `generalPath`; el detector no cubre alfabetos no latinos ni alemán completo. Coordinación: el usuario abrió la sesión «Pendientes de análisis de documento» para la documentación; se le avisó qué archivos toca esta sesión.

- Doblaje, retraducir frases afectadas al cambiar términos (22/12, NEXUS, dev; aprobado por el usuario): `POST /dubbing/jobs/:id/retranslate {terms}` (solo en revisión); `dubbing.retranslate` guarda `job.retranslateTerms`, `pipeline.retranslate` compara los términos viejos y nuevos, busca las frases que contienen los cambiados y retraduce solo esas, sin tocar las editadas a mano (`edited`); expone `job.retranslated {affected, skipped}` y vuelve a `review`. `editTranslation` ahora marca `edited` solo si el texto cambió (antes marcaba todo al enviar). Panel: agregar término propio (campo + Enter), «Aplicar y retraducir las frases afectadas», aviso con las frases retraducidas. Prueba de servicio con frase editada a mano; suite 255/255. Sin probar en la app real ni con un modelo traductor real.

- Documentos, bloque 1 (22/12, NEXUS): plan aprobado por el usuario (análisis con Claude Opus 5.6): reparto justo entre documentos y muestra repartida por todo el texto en vez de principio y final. **Código sin tocar todavía**; prototipo fuera del repo con 28 de 28 pruebas. Consultas para el antes/después: 56 «analiza este documento» (pódcast) y 57 «analiza los documentos y dime de qué trata cada uno» (pódcast y texto corto). 56A tomada; falta 57A. Medición del «antes» en `claude/pruebas.md`.

- Documentos, bloque 1 (22/12, NEXUS): implementado con Claude Sonnet 5.6 y revisado, en una copia fuera del repo (todavía **sin aplicar**): 271 pruebas, 269 pasan, 2 omitidas (ffmpeg real del doblaje). Ajuste: un largo sin coincidencias entra entero si cabe. Límites: un largo recortado a `fragmentTokens` sale con principio y final (la muestra pide unos 15.000 caracteres); el sobrante no se redistribuye. Sin probar en la app.

- Documentos ilegibles, parte A (22/12, NEXUS): **preparada en una copia fuera del repo, sin aprobación todavía y sin aplicar** (plan con Claude Opus 5.6, código con Claude Sonnet 5.6). Fallo reproducido con un PDF escaneado inventado de 3 páginas: el repo guarda 150 caracteres de marcas de página y no hace OCR; en la copia hace OCR de las 3 (414 caracteres). 277 pruebas, 275 pasan, 2 omitidas. Sin probar en la app. Pendiente la parte B: contexto de proyecto, carpetas vinculadas e imágenes.

- Documentos, para retomar (22/12, NEXUS). Decisiones del usuario: parte A **aprobada** (Claude toma sus capturas), banco de preguntas aprobado, guardado intermedio a `work` al terminar (archivos por ruta). No usar la GPU hasta que el usuario avise, y entonces coordinar con la sesión de doblaje antes. Orden: captura 57A con el código actual → bloque 1 → 56D, 57D y preguntas → captura «antes» de la parte A → parte A → «después» → guardado. Respaldo de los cambios en `captura de pruebas/respaldo-cambios/` (`1-bloque1.patch`, luego `2-parte-a.patch`, y el PDF de 3 páginas). Aplicar con `git -c core.autocrlf=false apply` para no cambiar los saltos de línea.

- Error resuelto, Remezclar (22/12, app del usuario, laptop; evidencia: captura del usuario con «No existe ese doblaje»): al remezclar, `renderJob` salía temprano en estado `running` sin ocultar el bloque `dubbingRemix`; un segundo clic en Remezclar con el trabajo en marcha recibía 404 porque `remix()` solo acepta trabajos `done`. Corrección: en la rama `queued|running` se oculta `dubbingRemix` y se muestra el progreso (`frontend/modules/dubbing.js`). Sin probar en la app tras el cambio; falta captura del «después».

- Decisión del usuario (22/12): descargar las herramientas de medición y separación (jiwer, pyloudnorm, praat-parselmouth, SpeechBrain+ECAPA ≈85 MB, Demucs htdemucs ≈80 MB, NISQA ≈1 MB; total ≈182 MB, límite que aceptó: 500 MB; UTMOS 392 MB descartada) y, al día siguiente, ver cómo incluirlas entre las opciones de descarga de la app instalada. Pendiente de definir con el usuario: paquetes pip (en el motor Python, como `requirements-voice.txt`) frente a pesos de modelo (catálogo y pestaña Modelos con permiso), y si son solo herramientas de desarrollo o parte de la app (Demucs sí tendría opción en el panel; las de medición no).

- Decisión del usuario (22/12): la lectura en voz alta local de Tempest usará **Pocket TTS** (Kyutai, ≈264 MB según el usuario) por **CPU**. Opciones evaluadas: Magpie GGUF q8_0 (≈316 MB) y Pocket TTS; elegida Pocket TTS y la CPU para no competir por la VRAM (un modelo en VRAM a la vez). Búsqueda web: la versión actual soporta inglés, francés, español, portugués, italiano y alemán y corre más rápido que tiempo real en CPU; el tamaño varía por variante (100M parámetros base, variantes de 24 capas más pesadas), por verificar la variante en español. Pendiente: implementar como función con sus cuatro bloques y descargar solo con permiso explícito. Hoy el botón de bocina usa `speechSynthesis` del sistema.

- Lectura en voz alta con Pocket TTS, datos verificados antes de implementar (22/12, solo metadatos, nada descargado aún; el usuario autorizó descargar y trabajar en ello al terminar las pruebas nocturnas): paquete PyPI `pocket-tts` 4.0.1 (rueda pura de 0,1 MB, Python 3.10–3.14, deps: torch, numpy, scipy, safetensors, einops, sentencepiece, tokenizers, fastapi, pydantic, typer, uvicorn, python-multipart, soundfile; ya están en el motor torch, einops, numpy, scipy, safetensors, soundfile). Repositorio sin pedir aceptar términos: `kyutai/pocket-tts-without-voice-cloning` (gated: false, CC-BY-4.0); el principal `kyutai/pocket-tts` es gated (exige cuenta). Español: `languages/spanish/model.safetensors` 208,9 MB + `tokenizer.json` 0,2 MB + `tokenizer.model` 0,1 MB + una voz (≈3,5–7 MB, 27 voces; p. ej. alba, anna, javert) ≈ 215–225 MB; la variante `spanish_24l` pesa 641 MB (descartada por el límite de 500 MB). Corre por CPU (sin VRAM). Plan: función nueva con los cuatro bloques de CLAUDE.md (registro, perfiles, editor, descargas), endpoint de síntesis en el sidecar de Python por CPU y el botón de bocina del chat usando ese motor cuando esté descargado (si no, `speechSynthesis`). Instalar el paquete solo con Tempest y mis pruebas cerrados (comparte venv); antes `pip install --dry-run`.

- Banco de preguntas de documentos (22/12, NEXUS): creado en `captura de pruebas/respaldo-cambios/banco/` (9 casos; 4 del centro del pódcast). Sin ejecutar. Se corre con `TEMPEST_PRUEBAS` apuntando a esa carpeta y `npm run probar`, antes y después del bloque 1. Turno de GPU pedido a la sesión de doblaje.

- Pocket TTS, descarga hecha (22/12 22:33, laptop NEXUS, autorizada por el usuario: «descárgalo»): modelo español de `kyutai/pocket-tts-without-voice-cloning` en carpeta temporal `%TEMP%\pocket\es\` (model.safetensors 219 029 196 B, tokenizer.json, tokenizer.model, embeddings/alba.safetensors 6,2 MB; ≈ 232 MB en total, bajo el límite de 500 MB). Aún no está en la ubicación definitiva de modelos. `pip install --dry-run pocket-tts` en el venv del motor: instalaría solo pocket-tts 4.0.1, python-multipart 0.0.37 y sentencepiece 0.2.3; no toca torch, numpy ni scipy. Instalación pendiente hasta que termine el doblaje nocturno (comparte venv con el sidecar de voz).

- Documentos (22/12 ~22:34, NEXUS): **bloque 1 y parte A aplicados al repo** (12 archivos). Pruebas automáticas en el repo: 277 de 277. Sin probar en la app. El código anterior quedó en la carpeta temporal `scratchpad/antes` para la captura 57A «antes»; la de la parte A se toma con `scratchpad/copia`. Pendiente: GPU libre.

- Documentos, bloques 2 y 3 (22/12, NEXUS; plan con Claude Opus 5.6, aplicados con Claude Sonnet 5.6 bajo la autorización del usuario de hacer los pendientes posibles): PPTX con tablas, orden real, notas correctas, nombre con acentos y OCR de imágenes; más peticiones globales y «transcripción»/«pdf»/«adjunto» como palabras no buscadas; mensaje de consola de contexto omitido. 288 de 288 pruebas. Sin probar en la app. Capturas «antes» con la copia temporal `scratchpad/antes2`. La falla de «lee… analisalo / analisa / revisa» ya estaba corregida en el código (verificado por el plan). Al terminar todo: escribir «terminé» a la sesión de doblaje (ella apaga la laptop por orden del usuario).

- Pruebas nocturnas (22/12, laptop NEXUS, dev, servidor propio 3005, Tempest cerrado; glosarios del usuario cargados: 4371 términos + 6 reemplazos): **A** (recorte de 5 min con revisión, 22:17–22:29): detectó términos automáticos, se quitó «Coffin Filler AoEs» y se agregó «clock spots», `retranslate` aceptado, **5 frases afectadas, 0 omitidas**, 6 términos tras retraducir; continuó y terminó: 32 frases, 16 recortadas, 0 fallidas → `D:\Descargas\M9S prueba 5 min (doblado 3).mp4`. **B** (10 min sin revisión, 22:29–22:52, 23 min): 59 frases, **39 recortadas (66 %)**, 0 fallidas → `D:\Descargas\M9S prueba 10 min (doblado).mp4`. Conclusión: la retraducción funciona de punta a punta (sin probar con modelo ≥ 8B real ni en el panel); el recorte es alto en el video de 10 min: 2/3 de las frases no caben con ventana de 2 s. Siguiente paso: que el usuario escuche y decida entre más retraso permitido o más acortado. Escuchar sigue pendiente del usuario. Servidor 3005 detenido; GPU libre.

- Pocket TTS, instalado y probado (22/12 22:54, laptop NEXUS, dev): `pip install pocket-tts` en el venv del motor (instaló pocket-tts 4.0.1, python-multipart, sentencepiece; torch 2.14.1+cu130 y numpy 2.5.5 sin cambios). Prueba por CPU (`CUDA_VISIBLE_DEVICES` vacío, 0 MiB de VRAM): carga 0,9 s; 8,7 s de audio generados en 3,0 s (≈ 2,9× tiempo real); salida 24 kHz mono. Carga local: copia del `spanish.yaml` del paquete con `weights_path` y `weights_path_without_voice_cloning` apuntando al `model.safetensors` local y `tokenizer_path` local; la voz se pasa como `embeddings/<voz>.safetensors` a `get_state_for_audio_prompt`. Si `weights_path` es null el modelo queda sin pesos (suena vacío: 0,7 s). Archivos en `D:\Descargas\pocket-tts-es\` (≈ 232 MB) y muestra `D:\Descargas\Prueba voz Pocket TTS (alba, CPU).wav` para que el usuario valore la calidad en español (sin escuchar: calidad sin probar). Sin integrar en la app: falta el plan de los cuatro bloques (registro, perfiles, editor, descargas) y su aprobación.

- Documentos (22/12 noche, NEXUS, dev): bloques 1, 2, 3 y parte A **probados en la app** (servidor aislado) con capturas 57A-60D y `npm run probar`; detalle en pruebas.md. Sin probar: ventana de Electron, desktop, instalador y OCR de imágenes en PPTX en la app (solo pruebas automáticas y comprobación en copia). Limitaciones: el 3B da respuestas genéricas a «revisa este documento»; en preguntas sobre un detalle la respuesta varía entre intentos.

- Documentos (22/12, cierre de la noche): guardado intermedio v4.1.0.1 (`046a2e7`) en `work`, solo archivos de documentos más avance.md y pruebas.md; el doblaje sigue sin commit. Las notas posteriores van en v4.1.0.2.

- Documentos (22/12, NEXUS): probado también en la ventana de Electron, incluido el OCR de imágenes en PPTX (61D-66D). Siguen sin probar: desktop e instalador.

- Documentos ilegibles, parte B (23/12, NEXUS): aplicada y probada en la ventana de Electron (contexto y carpeta vinculada); imágenes solo con pruebas automáticas. En el primer escaneo tras el cambio, la carpeta vinculada vuelve a extraer todos sus archivos. Corregido además: el mensaje de estado de la subida se borraba al refrescar la lista. Archivos de contexto contaminados antes de este cambio: hay que quitarlos y subirlos de nuevo.

- Error reportado por el usuario (23/12, audio doblado por Tempest, sin precisar si el de 5 o el de 10 min): al 1:44 dice «burbuja mágica» en vez de «vulnerabilidad mágica» (probable «Magic Vulnerability Up» del juego). Causa sin determinar: Whisper, traductor o voz; falta ver la frase transcrita/traducida de ese minuto (los trabajos viven en `backend/data/dubbing/`, no leído sin permiso) y la captura del «antes». Pendiente: agregar «Magic Vulnerability» a la lista de términos o a las correcciones según la causa. Decisión del usuario: probar un modelo de transcripción de NVIDIA (Parakeet TDT 0.6B v3 como candidato: 2,5 GB .nemo, 714 MB GGUF q8_0, 636 MB ONNX int8; CC-BY-4.0; pesos verificados en Hugging Face el 23/12) en lugar de Whisper large-v3 (3,1 GB) por precisión, no por velocidad; **lo descargará él más tarde y avisará cuándo trabajar en eso** (no descargar sin su aviso; 714 MB supera el límite de 500 MB que aceptó para las herramientas de medición). Alternativas evaluadas: faster-whisper large-v3 (3,1 GB, mismo modelo), Parakeet v2 solo inglés (2,5 GB), Canary-Qwen 2.5B (5,1 GB), Canary 1B v2 (3,9 GB).

- **Pendiente: Archivos de contexto** (23/12, conversado, sin código; el usuario lo dejó pendiente).
  - Idea precisada por el usuario (25/12): al adjuntar una carpeta, crear un «mapa» (lista de archivos con una descripción corta de cada uno, más el índice por significado) para ubicar el archivo sin revisar uno por uno. Versión sin decidir.
  - Idea del usuario: contexto del chat y contexto del proyecto (los chats del proyecto ven ambos); la carpeta guarda la ruta en vez de subir archivos; primer escaneo con fragmentos y «mapa»; segundo contenedor con las rutas, que se pueden eliminar.
  - Conversado: resumen con IA apagado por defecto en Breeze y activo en Storm; la regla mira además el modelo del perfil activo (modelo chico: aviso y apagado, se puede forzar); usaría el modelo de Documentos (General si está apagada). La detección recomienda y el usuario decide.
  - Sin confirmar: las cinco recomendaciones (guardar texto extraído; revisar cambios al abrir el chat y con botón; rutas también en chats sueltos; en modo servidor solo administrador; mapa sin IA al principio) y el orden: fase 1 texto completo y selección por fragmentos, rutas múltiples, rutas por chat, mapa.
  - Decisión del usuario (23/12): todo lo que sea probar en el desktop (Storm) queda pendiente; lo de la laptop (Breeze) se trabaja ahora.
  - Coordinación (23/12): el usuario usará el chat «Tempest funcionalidades» para coordinar todos los chats; cliente-servidor irá en un chat nuevo. Traspaso enviado.
  - Conversado, sin aprobar: escanear carpetas solo desde el equipo donde corre Tempest (cualquier usuario); desde otro equipo, subir archivos.
  - Fase 1: plan detallado listo (23/12, sin aplicar ni aprobar). Código propuesto y documento de prueba en `captura de pruebas/respaldo-cambios/fase1-contexto/`; en una copia, las 6 pruebas nuevas y las de documentos pasaron (286 de 294; 6 fallan por carpetas que la copia no tenía). Consulta del «antes» enviada a QA.
  - Fase 1 APROBADA por el usuario (23/12) con: guardar el texto y «siempre» hasta la mitad; un saludo no envía nada; el aviso «No encontré X» se apaga solo cuando los archivos coinciden con la pregunta. Falta el guardado del doblaje y el «antes» de QA.
  - Fase 1 APLICADA (23/12, NEXUS): 304 pruebas automáticas; sin probar en la app (entregada a QA). «Antes» 76A. Pendiente: «después», ARCHITECTURE.md (con permiso) y guardado.
  - QA «después» de fase 1 (23/12): dato principal pasa. Corregido el aviso de archivo recortado (305 pruebas; sin probar en la app, captura «antes» 76D). Pendientes de decisión: burbuja vacía al preguntar qué archivos hay (77D), dos hallazgos del revisor (ruta sin validar; reemplazo sin aviso). Parche sin `=======`: sin «antes», no tocado.
  - Respuesta vacía (77D), aprobada y corregida (23/12) en `frontend/modules/messageRenderer.js`: una línea «Archivo: …» sola abría un bloque sin contenido y no se dibujaba nada. Comprobado con un DOM simulado; sin probar en la app. Pendiente aparte: esa pregunta va al modelo de código. El usuario pide avisar siempre al chat coordinador.
  - Aviso de archivo recortado probado en la app (turno 13): sale (85D); el 3B igual inventa el dato. Pendiente de decisión del usuario.
  - Por medir: si el General de Storm (7B) resume tan bien como Documentos (8B).
  - Hecho (23/12, aprobado): el chat «Tempest funcionalidades» coordina; tablero en `claude/coordinacion.md` (responsables, QA, reservas y turnos) y regla en `CLAUDE.md`. El orden entre seguridad y cliente-servidor quedó en `ROADMAP.md` → «Modo Servidor/Cliente».
  - Preparación del guardado del doblaje (23/12, NEXUS): 291/291 pruebas automáticas. `.gitignore` (`models/`) oculta los 45 archivos de `vendor/chatterbox/models/`; arreglo pendiente de aprobación. Revisor (Claude Sonnet 5.6), menores sin corregir ni probar: `/outputs/dubbing/<id>` no comprueba dueño, la subida no limita tamaño y ffmpeg/ffprobe sin `-protocol_whitelist`.
  - Fallos vistos por lectura, sin reproducir ni corregir: contexto recortado a 7.500 caracteres (3.000 los subidos); tope de 100 MB que no se aplica (5 MB); sin selección por relevancia; reescanear reactiva archivos desactivados; el límite de 20 al arrastrar cuenta los de la carpeta; escanear no exige administrador.

- QA del doblaje en la ventana de Electron (23/12, NEXUS, dev): pasan función apagada, «Guardar como», revisión, «Copiar texto», retraducir, «Remezclar» con un clic, minimizar, cancelar, reanudar y editor. **Abiertos:** doble clic en «Remezclar» sigue dando «No existe ese doblaje» (69A); el «Breeze» guardado conserva aceleración 1,3 en vez de 1,5; fichas y botones de términos sin estilo; un doblaje terminado no se puede recuperar tras cerrar el panel. Detalle en `claude/pruebas.md`.
- QA de la fase 1 de contexto (23/12, NEXUS, dev, sin commit): tras volver a subir el manual responde bien, también desde un .docx en carpeta. Abiertos: no sale «Vuelve a subirlo» para el archivo recortado antiguo (e inventa); la lista de archivos de la carpeta deja la burbuja vacía; un parche llegó sin =======.

- Arreglo del doble clic en «Remezclar» (23/12, laptop NEXUS, dev; «antes» = captura 69A de QA; aprobado por el usuario vía el coordinador, verificado en su transcripción): `remix()` ahora devuelve el trabajo si ya está remezclándose (`job.remix`, `running`, activo) en vez de `null`/404 (`backend/services/dubbing/dubbing.service.js`), y el botón y el selector se deshabilitan al instante del clic (`frontend/modules/dubbing.js`, `finally` los rehabilita). Prueba nueva en `tests/dubbing.service.test.js`; suite 306/306. Sin probar en pantalla: falta la captura del «después» (dos clics seguidos en «Remezclar») por QA. `maxTempo` del Breeze guardado (1,3→1,5, solo el recomendado): aprobado, **sin editar**: falta la captura del «antes» con 1,3 que debe tomar QA.

- Arreglo de `maxTempo` en el perfil recomendado (23/12, laptop NEXUS, dev; «antes» = captura 78A de QA con 1,3; aprobado por el usuario, solo el recomendado y no los de usuario): `_withAutoDubbing` (`backend/services/profiles/profile.service.js`) ahora también reconstruye el perfil automático cuando su `maxTempo` es `suggested` y distinto del valor por defecto (1,5), conservando `enabled`. Los perfiles de usuario no se tocan. Pruebas nuevas en `tests/dubbing.profile.refresh.test.js` (2); suite completa pasó. Sin probar en pantalla: falta la captura del «después» por QA (Breeze recomendado debe mostrar 1,5 tras reiniciar `npm start`).
- QA del doblaje, turno 5 (23/12, NEXUS, dev): el doble clic en «Remezclar» ya no da error (69D; sin probar con ratón real ni guardado en carpeta); el Breeze recomendado sigue mostrando aceleración máxima 1,3 (78A, «antes»).

- «Después» del doble clic en «Remezclar» (23/12, QA, NEXUS, dev): pasó (captura 69D), sin «No existe ese doblaje»; dos clics a 150 ms por script. Sin probar: clics de ratón reales y el guardado en carpeta tras remezclar (pantalla bloqueada). Falta el «después» de `maxTempo` (Breeze recomendado debe mostrar 1,5).
- QA del doblaje, turno 7 (23/12, NEXUS, dev): el Breeze recomendado ya muestra aceleración máxima 1,5 (78D).

- «Después» de `maxTempo` (23/12, QA, NEXUS, dev): pasó (captura 78D): el Breeze recomendado muestra 1,5 y «Doblar audio» sigue activado. Sin probar: perfiles de usuario (la prueba automática confirma que conservan 1,3). Los dos arreglos de QA (Remezclar y maxTempo) quedan cerrados, sin commit, para v4.1.0.7.
- Seguridad, «antes» (23/12, NEXUS, servidor aislado): reproducidos los fallos 3, 4 y 5 (ana lee chats y transcripciones de beto, y borrar un chat borra un archivo fuera de outputs); 79A, 80A, 81A. Faltan 1 y 2 (modo servidor).
- Seguridad, «antes» 1 y 2 (23/12, NEXUS, servidor aislado con modo servidor): reproducidos (desde la IP local un usuario sin administrador vincula una carpeta del equipo y modifica un archivo); 82A, 83A. Los cinco «antes» están completos.
- Seguridad, «después» 3-5 (23/12, NEXUS, servidor aislado, sin commit): pasan (79D, 80D, 81D). Sin probar en la app real; 1 y 2 sin conectar.
- Seguridad, «después» 1, 2 e importación (23/12, NEXUS, servidor aislado, sin commit): pasan (82D, 83D, 84D). Sin probar en la app real ni desde otro equipo.

- Seguridad en la app real (23/12, NEXUS, dev, v4.1.0.9): pasan proyecto con acentos (crear, renombrar, exportar, importar), documento, imagen y transcripción propios, borrado de la transcripción con su chat, carpeta vinculada con snapshot y «Aplicar». Falla el contenido del parche (85A: deja la línea antigua junto a la nueva). Sin probar: videos, chats antiguos, desktop, empaquetado.

- Pérdida de datos, «antes» (23/12, NEXUS, servidor aislado): reproducidos los dos fallos (87A: proyecto en otras mayúsculas vacía los chats al crear e importar; 88A: con el registro de dueños ilegible, el siguiente registro borra los anteriores). Falta el «después».

- Pérdida de datos, «después» (23/12, NEXUS): pasan los dos fallos en copia aislada (87D, 88D) y los avisos en la app real (89D, 90D; renombrar solo mayúsculas conserva los chats). Corrección sin commit. Sin probar: desktop, empaquetado.

- Pérdida de datos, «antes» (23/12, NEXUS, servidor aislado): reproducidos el chat con JSON dañado que el siguiente mensaje sobrescribe (91A) y el proyecto «General» que comparte y borra los chats generales en un usuario sin chats previos (92A). Falta el «después».

- Pérdida de datos, «después» (23/12, NEXUS, servidor aislado): chat dañado y «General» pasan (91D, 92D). Falta verlo en la app real; desktop y empaquetado sin probar.

- «Antes» de hora/router, barra lateral y Excel (23/12, NEXUS, dev, Breeze): capturas 93A-101A. La hora y la memoria responden a frases que no las piden, el pedido sobre un PDF va a Código pesado, la barra no ordena por último mensaje ni recuerda colapsados, y la suma por ciudad en xlsx y csv da cifras falsas. Falta que el usuario confirme las capturas.

- Avisos en la app (23/12, NEXUS): chat dañado al abrir y «General» pasan (102D, 104D). Al enviar en un chat dañado el aviso es falso: dice que no hay conexión con el backend (103A).

- Aviso al enviar en un chat dañado (23/12, NEXUS, app): corregido y probado (103D).

- Excel/CSV calculado por código, fase 1 (23/12, NEXUS; plan con Claude Opus 5.6, fases 1 y 2 aprobadas): aplicada sobre v4.1.0.12, `node --test` 341/341; en la app **sin probar**, sin commit. «Antes» 100A-101A (consulta: «suma el monto por ciudad» con `ventas-prueba.xlsx` y `.csv`, 600 filas inventadas). Falta el «después» de QA y la fase 2 (gráficas).

- «Después» (23/12, NEXUS, app): hora y memoria pasan (97D, 98D); Excel y CSV calculan bien, la tabla sigue al recargar y admite seguimiento (100D, 101D, 105D). Fallan: el pedido de código en un proyecto documental sigue en Código pesado (99D, lo decide `mode.router.js`) y bajo la tabla sale un aviso falso de que el adjunto no se conserva.

- Router y aviso de Excel (23/12, NEXUS, app): los dos fallos del turno 19 quedan corregidos (106D, 107D).

- Barra lateral, «después» (23/12, NEXUS, app): pasa (93D-96D, además de crear y renombrar proyecto). «Antes» de la corrección de Excel: consultas 1, 2, 4, 5 y 6 reproducen el fallo (108A-112A).

- Excel/CSV, corrección de la fase 1 (23/12, NEXUS; plan con Claude Opus 5.6, aprobado; «antes» 108A-112A): lector de preguntas reescrito y números dudosos rechazados. `node --test` 353/353; las seis consultas del «antes» dan lo correcto llamando al servicio. En la app **sin probar**, sin commit; falta el «después» de QA.

- Corrección de Excel, «después» (23/12, NEXUS, app): pasan las consultas 1-6 y la suma por ciudad en xlsx y csv (108D-115D). Aparte: «escribe un correo» lo atiende Código rápido.

- «Antes» de los cuatro fallos de Excel (23/12, NEXUS, app): todos se reproducen (116A-120A); el control sigue bien (121A).

- Excel/CSV, cuatro fallos graves del revisor (23/12, NEXUS; plan con Claude Opus 5.6, autorización nocturna, «antes» 116A-121A): subtotales, celdas combinadas, formato % y valores iguales a operaciones. `node --test` 357/357; las consultas del «antes» dan lo correcto llamando al servicio. En la app **sin probar**, sin commit; falta el «después» de QA y revisor.
- Pendientes v3.2.1 y Dev Panel (23/12, NEXUS; plan con Claude Opus 5.6, autorización nocturna): Dev Panel muestra tokens de sistema, tokens y mensajes de historial (`devPanel.js`); si falta VRAM tras el reintento, el chat muestra un mensaje claro y el log suma `errorCode: 'vram'` y `memoryRetried` (`utils/vramError.js`, `chat.controller.js`), sin corregir la causa. `node --test` 361/361. En la app **sin probar**, sin commit. Ya resueltos en código (falta sacarlos de ROADMAP, con permiso): «fue», nombre fijo del saludo, alias en los logs, «guarda este documento», «analiza estos documentos». Historial con documentos: sin tocar; no se recomienda la opción D; antes hay que repetir el chat de 10 preguntas (captura «antes» pedida a QA por el coordinador, autorizada por el usuario; sin resultado todavía).

- Excel/CSV fase 2 (23/12, NEXUS, ampliación de la noche): gráficas SVG de barras o líneas con botones bajo la tabla (`chartSvg.js`, `analysisView.js`). `node --test` 361/361 con documento simulado; dibujo y aspecto **sin probar** en la app; sin commit.

- Excel/CSV, dos regresiones del revisor (23/12): la coma une valores («Alta, Media») y las filas reales con «Total/Parcial» o «Subtotal sin IGV» ya no se excluyen; una cifra combinada se ve en los listados. `node --test` 364/364; **sin probar** en la app, sin commit. Límite: un total desactualizado en la 2.ª columna, en fila sin huecos, se cuenta como dato y se avisa.

- Excel/CSV, bloqueo del repaso (23/12): una fila «Total» que también podría ser un dato ya no se excluye, no se calcula (decisión del coordinador, plan revisado por un segundo subagente Claude Opus 5.6). Sumas acumuladas: 50 000 filas en 0,3 s. `node --test` 367/367; **sin probar** en la app, sin commit. Efecto: «Total»/«Subtotal» en 2.ª columna con fila completa ahora se rechaza.
- Excel/CSV, gráfica de líneas y aviso de fechas ilegibles (24/12 noche, NEXUS; plan revisado con Claude Opus 5.6): «(vacío)» fuera de la línea y anotado, meses sin valor sin línea, posición proporcional, sin botón «Líneas» sin serie temporal. `node --test` 388/388; **sin probar** en la app y sin captura «antes» (fallo visto por lectura), sin commit. Contrato actualizado, con el límite de «X Total».

- «Antes» del renombrado o borrado que reaparece (23/12, NEXUS, app): casos 1 a 6 reproducidos (122A-128A). Casos 7 y 8 sin «antes»: corrieron con el frontend ya editado.

- Turno 25 (23/12, NEXUS, app): Excel (116D-121D), barra (122D-128D, 132D, 133D) y acciones por mensaje pasan; «antes» del router en 129A-131A; diez preguntas 10/10 con documento inventado. Falla aparte: preguntar qué es un archivo pdf genera un PDF.

- «Antes» de seguridad (23/12, NEXUS, servidor aislado): los siete fallos se reproducen (138A-144A).

- Turno 27 (23/12, NEXUS, app): «después» del router y del PDF sin pedirlo, seis de seis (145D-150D).

- Seguridad, segunda vuelta (23/12, NEXUS): «después» de los siete fallos pasa (151D-157D); abrir carpeta, exportar y guardar perfil siguen funcionando en la app (158D).

- Turno 29 (23/12, NEXUS): router tras la corrección pasa (159D-167D) y seguridad sigue pasando (168D). Aparte: «hazlo en un documento word» no usa lo anterior del chat.
- 24/12: «Abrir carpeta» de un chat o proyecto abre la carpeta antigua (`chat-exports/`, `project-exports/`) solo si la nueva está vacía y hay un único usuario; no mueve ni borra nada (`shell/main.js`). Sin probar. Pendiente: en modo cliente abre el disco local; documentos y doblaje de otra ventana pierden el mensaje si el proyecto se renombra.
- 23/12: pedir un documento en un chat ya borrado ahora avisa y no lo genera (`document.routes.js`, `api.js`). Sin probar en la app (NEXUS).

- Turno 30 (23/12, NEXUS): router final, diez de diez (169D-178D).

- Turno 31 (23/12, NEXUS): documento Word con lo anterior, gráficas y filas de historial del Dev Panel pasan (179D-182D).

- Memoria sin duplicados y log de búsqueda web (23/12, NEXUS; `node --test` 394/394; app sin probar; sin commit): el
  perfil compara gustos, objetivos y preferencias sin mayúsculas, acentos, punto final ni artículo inicial (los ya
  guardados no se tocan); «me gusta que respondas…» ya no entra también como gusto; `searchQuery` solo va al log con
  el consentimiento del usuario y el aviso de consulta descartada ya no la repite. Pendiente del «antes» de QA: botón
  🌐 que se ve apagado y sigue buscando tras guardar en Servicios (con él va recordar el interruptor) e interruptor
  Dev Mode sin `ADMIN_MODE`. No hecho: dos dominios de una misma empresa (no hay forma fiable); visto sin corregir:
  `deportes.abc.es` y `abc.es` cuentan como dos sitios, «no me gustan X» se guarda como gusto y «José» queda «JosÉ».

- Turno 32 (23/12, NEXUS): borrar un chat mientras genera no lo recrea, suma por mes con mes sin filas y fecha vacía correcta, tres frases del router correctas (183D-186D). Un envío no arrancó una vez, sin causa y sin repetirse.

- Turno 33 (23/12, NEXUS): «antes» reproducidos: guardar Servicios apaga el botón 🌐 pero sigue buscando; «Debug activo» queda marcado sin ADMIN_MODE y no avisa (187A-191A). Falta corregirlos.

- Botón 🌐 y aviso de Dev Mode (24/12, NEXUS; `node --test` 405/405; app sin probar; sin commit; «antes» 187A-191A):
  el botón ya no se ve apagado mientras sigue buscando tras guardar en Servicios, y recuerda el estado por usuario y
  proveedor (decisión reversible, a revisar por el usuario: encendido, sigue encendido tras reiniciar); el interruptor
  Debug vuelve a su sitio y muestra por qué no se pudo activar.

- Turno 34 (24/12, NEXUS): «después» pasa: la búsqueda web se conserva al guardar y reiniciar, es por usuario, y «Debug activo» sin ADMIN_MODE se apaga y lo explica (192D-196D).

- Consola de búsqueda web (24/12, NEXUS; `node --test` 405/405; app sin probar; sin commit): la consulta y las URL y
  títulos de los resultados solo se imprimen con el consentimiento de log del usuario. Sin cambiar: el texto de error
  del proveedor (no comprobado si repite la consulta). No quedan avisos de revisor de esta área.

- Turno 35 (24/12, NEXUS): pasan tabla y script sin cortes y el rechazo al renombrar generando (198D-200D). Reproducidos «JosÉ», «no me gustan» guardado como gusto y deportes.abc.es/abc.es como dos sitios (197A). Falta corregir los tres.

- Tres fallos de QA turno 35 (24/12, NEXUS; `node --test` 412/412; app sin probar; sin commit; «antes» 197A): «José»
  ya no queda «JosÉ» (los ya guardados se corrigen al decir el nombre otra vez), «no me gustan X» borra el gusto en vez
  de guardarlo y `deportes.abc.es` cuenta como el mismo sitio que `abc.es`.

- Turno 36 (24/12, NEXUS): «después» de memoria pasa: «José», «no me gustan» no se guarda y «ya no me gustan» borra el gusto (201D-202D).

- Herramientas de medición instaladas (24/12, laptop NEXUS, dev; el usuario estaba en red sin límite de datos y autorizó descargar): paso 1 (jiwer 4.0.0, pyloudnorm 0.2.0, praat-parselmouth 0.4.7) ya estaba; paso 2 instalado con pip (`--dry-run` previo del usuario: speechbrain 1.1.2, demucs 4.1.0, HyperPyYAML, julius, lameenc, ruamel.yaml(+clib), sphn; torch 2.14.1+cu130, numpy 2.5.5 y scipy 1.18.1 sin cambios; ambos importan en Python 3.14). Pesos descargados (≈166 MB) en `D:\Descargas\herramientas-medicion\hf` (HF_HOME): htdemucs (adefossez/HTDemucs, safetensors) y ECAPA (speechbrain/spkrec-ecapa-voxceleb); no están en el repo. Prueba de Demucs por CPU sobre 30 s del recorte M9S: separó en 15,8 s (≈ 2× tiempo real) en drums/bass/other/vocals; en ese tramo casi todo el audio fue voz (vocals RMS 0,107 vs ≤ 0,0006 en las demás): sin evaluar aún si aísla la voz baja de aviso del juego en otros tramos. NISQA sin instalar (repositorio de GitHub). Parakeet sin descargar: falta confirmar con qué programa corre en Windows. Sin integrar en la app: Demucs requeriría opción nueva en «Audio original de fondo» y entrada de catálogo/descargas.

- Descargas de transcripción y NISQA (24/12, laptop NEXUS; el usuario autorizó «descarga todo lo que se pueda» en red sin límite): instalados `torchmetrics` 1.9.0 y `sherpa-onnx` 2.0.4 (torch sin cambios). Parakeet TDT 0.6B v2 int8 (csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8) **completo** en `D:\Descargas\herramientas-medicion\parakeet-v2-int8\` (encoder 652 MB, decoder 1,3 MB, joiner 1,7 MB, tokens, bpe.vocab). Cohere Transcribe 2.0 Nano **pausada a mitad** por pedido del coordinador (el usuario pidió que terminara antes Qwen2.5-7B); lo parcial queda en la caché HF y se reanuda. Pesos de NISQA (torchmetrics) sin bajar aún. Pruebas de Parakeet, Cohere y NISQA sin hacer. Informe de Opus (24/12): para el error «burbuja mágica» conviene primero ver la transcripción en inglés de ese minuto; los pesos de NISQA son CC BY-NC-SA (solo medición, no distribuir); `parakeet-cli.exe` de whisper-bin es anterior al arreglo del decodificador TDT.

- NISQA y Cohere (24/12 11:46, laptop NEXUS, dev): NISQA (`torchmetrics` 1.9.0) **funciona por CPU**: bajó `nisqa.tar` a `~/.torchmetrics/NISQA/` y devolvió MOS/ruido/coloración/discontinuidad/volumen sobre ruido de prueba (valores 1,1–2,1, esperados para ruido). Cohere Transcribe 2.0 Nano **sin completar**: ≈71 MB de 912 MB, atascada en 0 KB/s (probable cliente xet); detenida a las 11:46 por límite de la biblioteca (12:00); reintentar con `HF_HUB_DISABLE_XET=1`. Parakeet v2 int8 completo; pruebas de Parakeet y Cohere sin hacer. Turno del venv liberado.

- Lista para desktop (24/12, indomita, dev con APP_DATA_DIR temporal + navegador integrado, Storm; detalle en pruebas.md → «Lista para desktop»): `node --test` 413/413. Pasaron 1 (hora y memoria), 2 (router: Explicación), 4 (gráficas), 5 (barra lateral), 7 (Dev Panel) y 8 en Storm, documentos por chat y doblaje es→en. Parciales: 3 (falla «de enero a marzo» con el mes como texto, captura D01A; con columna Fecha pasa) y 6 (Copiar y «Guardar .md» sin probar: el navegador integrado niega el portapapeles). Fallo nuevo: el aviso «Faltan los paquetes de Python de la voz» manda a Motores, donde no hay botón para actualizar (D03A/D04A); los paquetes solo se instalan al descargar Chatterbox desde la app o al instalar Python. Se instalaron con `installVoice()` (5 paquetes de PyPI) en el venv de desarrollo. Bloqueados: 9 (package.json no excluye `models-localai/`, 101 GB; instalar desde cero pide borrar datos reales) y 10 (falta el segundo equipo). Descargados y verificados por sha256: Chatterbox mtl v3 y TranslateGemma 4B en `models-localai/`. Capturas en `captura de pruebas/desktop-24-12/`. Nada corregido.

- Herramientas de medición de doblaje en indomita (24/12, pedido del usuario vía coordinador; fuera de la app y del build): en el venv de desarrollo (`backend/motores/python/venv`, Python 3.14.7) se instalaron jiwer 4.0.0, pyloudnorm 0.2.0, praat-parselmouth 0.4.7, speechbrain 1.1.2, demucs 4.1.0, torchmetrics 1.9.0 y sherpa-onnx 2.0.4 (+ dependencias pequeñas); `--dry-run` previo: torch 2.14.1+cu130, numpy 2.5.5 y scipy 1.18.1 sin cambios, comprobado también después; todos importan. Antes, para el doblaje, `installVoice()` puso los 5 paquetes de `requirements-voice.txt`. Pesos en `I:\Proyectos\IA\herramientas-medicion\` (HF_HOME=`hf\`, con revisión fija y sha256 de cada archivo LFS verificado): HTDemucs (rev cbc8a9b1, 84 MB), ECAPA speechbrain/spkrec-ecapa-voxceleb (rev 0f99f2d0, 89 MB), Parakeet TDT 0.6B v2 int8 en `parakeet-v2-int8\` (rev c71fb9dd, 662 MB) y Cohere Transcribe 2.0 Nano (rev d99838e2, 933 MB, con HF_HUB_DISABLE_XET=1; completa). Ninguno pedía aceptar términos. NISQA: `nisqa.tar` (1 MB, GitHub del autor, sin huella publicada) en `~/.torchmetrics/NISQA/`; probado por CPU sobre ruido (1,0–2,1). Total ≈ 1,77 GB. Pruebas de Demucs, ECAPA, Parakeet y Cohere sin hacer en este equipo.

- Modelos del plan v4.1 descargados en indomita (24/12, pedido del usuario vía coordinador; sin tocar perfiles ni código, funciones aún sin programar). En `models-localai/` (carpeta de modelos de este equipo, sin seguimiento de git), revisión fija y sha256 verificado: `bge-m3-Q8_0.gguf` (gpustack/bge-m3-GGUF rev 2d48f173, 634.553.760 B, MIT); `bge-reranker-v2-m3-Q8_0.gguf` (gpustack/bge-reranker-v2-m3-GGUF rev 3093af03, 635.676.416 B, Apache-2.0); `llama-nemotron-rerank-1b-v2.Q4_K_M.gguf` (memoryco-ai/llama-nemotron-rerank-1b-v2-GGUF rev af4bc6d4, 807.695.104 B, sha256 5bfbb1f2…); `Qwen_Qwen3-8B-Q4_K_M.gguf` (bartowski rev 0b69f75b, 5.027.784.224 B, Apache-2.0; sha256 igual al del catálogo). Licencia del reranker Nemotron: el original de NVIDIA (nvidia/llama-nemotron-rerank-1b-v2) declara OpenMDW-1.1; NVIDIA no publica GGUF, la única Q4_K_M es la conversión de memoryco-ai (repo de la comunidad, 60 descargas, sin licencia declarada); otra conversión (kread, solo f16/f32/Q8_0) declara «NVIDIA Open Model License», distinta de la del original. Sin probar si node-llama-cpp lo carga como reranker. Instaladores sin instalar en `I:\Proyectos\IA\paquetes-v4.1\` (con `SHA256SUMS.txt`): matplotlib 3.11.2 y pandas 3.1.2 para cp314 win_amd64 más 10 dependencias (43 MB); scipy 1.18.1 ya estaba instalado en el venv de desarrollo. Total ≈ 7,15 GB.

- Buscador y reranker «lo mejor para 12 GB» en indomita (24/12, pedido del usuario vía coordinador; sin tocar código ni perfiles; los bge se conservan para comparar). En `models-localai/`, revisión fija y sha256 verificado, licencia Apache-2.0: `Qwen3-Embedding-4B-Q8_0.gguf` (oficial Qwen/Qwen3-Embedding-4B-GGUF rev f4602530, 4.279.660.224 B) y `Qwen3-Reranker-4B.Q8_0.gguf` (giladgd/Qwen3-Reranker-4B-GGUF rev 618ca919, 4.279.678.944 B; Qwen no publica GGUF oficial; elegida por declarar Apache-2.0 y base_model, y porque giladgd es el autor de node-llama-cpp; la más descargada es Voodisss, también Apache-2.0). Prueba de carga con node-llama-cpp 3.18.1 (detalle en pruebas.md → «Buscador y reranker para indomita»): bge-m3, bge-reranker-v2-m3, Qwen3-Embedding-4B y Qwen3-Reranker-4B cargan; el reranker Qwen3 separa poco (posible plantilla sin aplicar); Nemotron rerank Q4_K_M (memoryco-ai) no carga. MTEB: lo único claramente por encima son modelos 8B (Qwen3-Embedding-8B, Llama-Embed-Nemotron-8B); no se descargaron ni se revisó su licencia. Total ≈ 8,56 GB.

- Cuatro pruebas pendientes en indomita (24/12 tarde; detalle en pruebas.md → «Cuatro pruebas pendientes»). Copiar y «Guardar .md», «Abrir carpeta» y HTTPS en el mismo equipo quedaron bloqueadas, sin probar: la herramienta de control no escribe contraseñas y la pantalla se bloqueó; falta repetirlas con el usuario presente. recall@k y MRR, con un documento inventado de 30 párrafos y 24 preguntas: BM25 MRR 0,476; bge-m3 0,885; Qwen3-Embedding-4B 0,938 (0,958 con instrucción). Sobre los 10 primeros de bge-m3: bge-reranker 0,927; Qwen3-Reranker 0,972 con su plantilla oficial o con instrucción en español, 0,674 sin plantilla. El GGUF de Qwen3-Reranker trae la plantilla y node-llama-cpp la aplica solo. Nemotron rerank (arquitectura llama-embed) no carga en 3.18.1.

- Duración de la sesión configurable (24/12, indomita, pedido y aprobado por el usuario): sección «Sesión» en Configuración, solo admin; horas de 0 a 720, con 0 = no se cierra y 2 por defecto. Archivos: settings.service.js, auth.service.js, middleware/auth.middleware.js, routes/server.routes.js (`GET|PUT /session-duration`; `PUT /server-mode` rechaza abrir la red con 0), frontend/settings.html, modules/settings.js, tests/session.duration.test.js (nuevo, 4 pruebas) y contratos.md. `node --test` 417/417 en indomita. Sin probar en la app: la sección en pantalla, ni con un usuario sin permisos de administrador. Hallazgo sin tocar: la interfaz ignora `X-Renewed-Token`, así que la sesión cuenta desde el inicio de sesión aunque se use.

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

- Sin asignar (visto por QA, 136D): «¿Qué es un archivo pdf?» genera un PDF sin pedirlo (`detectDocumentRequest`, `frontend/modules/chat.js`).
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
- **24/12 (NEXUS), nuevo orden aprobado por el usuario:** (1) entrada para un orden externo; (2) medir BM25, bge-m3 y fusiones con los fragmentos reales y preguntas literales, parafraseadas y sin respuesta; (3) función «Búsqueda en documentos»; (4) «Reordenar resultados»; (5) sidecar solo si hace falta. Análisis con Claude Opus 5.6.
- **Fase 2, medida en NEXUS (24/12):** `bge-m3` encuentra 23/24 preguntas dichas con otras palabras (BM25: 3/24); en las literales BM25 24/24 y `bge-m3` 23/24. La fusión RRF empeora las parafraseadas (19/24). Intercalar ambas listas: 24/24 y 22/24. Indexar 24 fragmentos: 0,8 s en GPU y 200 s en CPU; consulta 16 ms y 513 ms. **Para la fase 3:** indexar en GPU; un umbral de parecido no separa bien las preguntas sin respuesta (0,45 rechaza 4/8 sin perder ninguna; 0,5 rechaza 6/8 y pierde 5/48).
- **Fase 3, plan aprobado por el usuario (24/12, análisis con Claude Opus 5.6):** función `docSearch` (bge-m3 en Breeze y Storm, encendida al pasar la entrega 5; apagada = BM25). Indexa en GPU a la primera pregunta concreta, índice en `chat-docs/<chatId>/<docId>.vec.json`, consulta con `gpuLayers: 0` sin descargar el chat, intercala semántica y BM25. Entregas: (1) medición ✅; (2) registro, perfiles y catálogo; (3) embedder, índice y residencia (`runEmbedTask`); (4) chat (`checkNoMatchGate`, `estimateSentTokens`, `planCaps`, aviso de «no literal»); (5) editor y descargas; (6) documentación.
- **Entrega 1 (NEXUS):** vectores GPU y `gpuLayers: 0` idénticos; consulta 56 ms con el chat 3B cargado. Compuerta doble con 0,45: rechaza 2/8 sin respuesta (igual que hoy) y pierde 0/48 (hoy 7/48); con 0,5 pierde 2/48 sin rechazar más. Propuesta: 0,45; el usuario había aprobado 0,5 a confirmar.
- **Entrega 2 hecha (NEXUS):** `docSearch` en el registro (tipo `embedding`), `doc-search` → `bge-m3` en la matriz, recomendado encendido con corte 0,45 (sin efecto hasta la entrega 4; el plan decía encender tras la 5, pero así se conserva el interruptor del usuario), clones sin la función, validador propio y `bge-m3` opcional en el catálogo. 427/427. **Sin probar** en la app. Para la entrega 5: el editor no dibuja la función y descarta al guardar un perfil de usuario lo que no conoce.
- **Entrega 3 hecha (NEXUS):** `chatdocs/doc.embedder.js` (`search()`), `chatdocs/chat-docs.vectors.js` y `runEmbedTask` en `gpu.residency.js`; nadie los llama todavía. 432/432. Con `bge-m3` real: primera búsqueda 8-10 s (4 fragmentos, carga incluida), siguientes ~0,1 s. **Ojo para la entrega 4:** en un texto con mucho relleno, el fragmento correcto quedó segundo (dentro de los 4 que se envían) y una paráfrasis válida dio parecido 0,34, bajo el corte 0,45: el 0/48 medido no se generaliza.
- **Entrega 4 hecha y probada en la app (NEXUS):** `searchDocuments` en `chat-docs.service.js` y conexión en `chat.controller.js` (compuerta, ventana, reparto y bloque); traza `docSearch`. 435/435. Con `bge-m3` la paráfrasis que hoy da «no encontré» se responde; apagada, se comporta como antes. Sin probar: desktop, dos documentos, cancelar durante el indexado, sin el modelo desde la app. No hay indicador de «indexando» en la interfaz. Falta la entrega 5 (editor y descargas).
- **Entrega 5 hecha (NEXUS):** bloque «Búsqueda en documentos» en `modelProfiles.js` (interruptor, motor, modelo, corte, disparadores y descarga). Probado: clon (nace apagada; al elegir bge-m3 pone 0,45 y guarda), recomendado (encendida, se puede apagar, modelo bloqueado) y botón de descarga visible sin el modelo. **Sin probar:** la descarga real, usuario sin admin, desktop. Falta la documentación (entrega 6).
- **Prueba del usuario 24/12 (NEXUS): parcial.** Respuestas correctas, pero la búsqueda por significado no llegó a indexar en sus datos; causa sin confirmar. No dar la función por probada de punta a punta.
- **25/12:** con la función activa el usuario tuvo 4/4; en datos temporales, las preguntas sin palabras del texto: 0/3 sin búsqueda, 2/3 con ella (la 3ª es del modelo de 3B). Falta documentación.
- **Fase 1 hecha:** `externalOrder` en `pickFragments` y `externalOrders` en `renderForModel`; sin orden externo no cambia nada. 422/422 pruebas. **Sin probar** en la app.
- **Para la función (3):** `checkNoMatchGate` y `hasUsableMatch` cortan por palabras antes de cualquier buscador; hay que adaptarlos. Los embeddings siempre devuelven algo: hace falta un umbral para conservar «no encontré».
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
8. Bug: `contextFileTypes` no llega a `detect()` (`model.router/index.js`). **Parcial (23/12): el tipo de archivo ya llega al router, pero en la app `mode.router.js` pasa antes a modo Código (99D). Aprobado y corregido el 23/12, sin commit; falta el «después».**
9. Bug de Patch Mode: el router decide con una regex en vez de `findItemNamedInMessage()`
   (`mode.router.js:235`).
10. **Instalador (03/12, desktop):** la pantalla "Análisis de imágenes con IA Opcional" (NSIS) ofrece
    descargar Ollama pero no menciona CUDA. Sin CUDA, Ollama puede correr visión en CPU sin que quede
    claro por qué es lento. Evaluar agregar una sugerencia de instalar CUDA junto al enlace.

**Hallazgo sin asignar a versión** (07/12, laptop, lo decide el usuario): (**corregido el 23/12**, sin commit; falta el «después») el detector de la hora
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

### Duración de la sesión configurable (24/12, indomita)
- Opciones evaluadas: variable de entorno; duración por usuario; meterla en la ruta del modo servidor; ajuste global en Configuración con ruta propia.
- Elegida: ajuste global `sessionHours` en settings.json (0–720, 2 por defecto) con `GET|PUT /session-duration` solo admin. Además de firmar el token con esa duración, el middleware revisa `iat`, para que bajar el valor también cierre las sesiones abiertas con 0 (un token sin `exp` no vence solo).
- Descartadas: la variable de entorno no tiene interfaz; la duración por usuario es más compleja y no se pidió; mezclarla con el modo servidor junta dos cosas distintas.
- Seguridad: no se permite 0 con el modo servidor activo, ni activar el modo servidor con 0.
- Limitación: el 0 no evita el primer inicio de sesión. La interfaz ignora `X-Renewed-Token`, así que la sesión cuenta desde que se inicia.

### Cifrado opcional del modo servidor (23/12 noche, NEXUS, sin commit)
- Hecho: interruptor «Cifrar las conexiones (HTTPS)», apagado por defecto; con él apagado el servidor escucha como antes. Cliente Electron con huella fijada en la primera conexión.
- Elegido: mismo puerto 3005 (HTTP solo en este equipo, HTTPS para la red; comprobado que Windows permite las dos escuchas), certificado propio generado con `node:crypto`.
- Descartado: puerto 3443 (quien actualiza no tendría la regla del firewall); `New-SelfSignedCertificate` (toca el almacén de Windows); `pkijs` (solo dependencia de desarrollo); proxy en el mismo equipo (anula `localOnly`).
- Revisor (Opus) sobre el plan: estado falso si HTTPS no abre, certificado válido fijado por error, orden respecto a la caché de Chromium; corregidos.
- Pruebas: `tests/tls.test.js` (7) y `node --test` 401/401 en NEXUS. Sin probar: la app real, Electron cliente (diálogo de huella, `net.fetch`, descarga, imágenes, streaming, subida grande), otro equipo, desktop y empaquetado.
- Para el usuario: si activa el cifrado, los clientes deben cambiar la dirección a `https://` y volver a iniciar sesión; el navegador de otro equipo muestra un aviso.

### Proyecto o chat borrado que reaparecía (23/12, NEXUS)

- Causa: la interfaz no actualizaba el chat activo al borrar o renombrar, y leer un archivo ausente lo creaba.
- Solo interfaz o interfaz más backend: elegido ambos; la interfaz sola no cubre otro cliente ni un historial en vuelo.
- Exentas las peticiones sin `projectId` y el chat `default` de un proyecto existente o de General.
- Limitaciones: borrar mientras se genera ya no recrea (23/12, `mustExist` en `memory.service.js`, plan revisado por Opus, 384 pruebas, sin probar en la app); renombrar el proyecto durante la generación pierde la respuesta sin aviso; las rutas de contexto ya no recrean un proyecto borrado y renombrar con una respuesta en curso responde 409 (24/12, sin probar en la app); el aviso de doblaje va al chat activo al terminar.

### Seguridad en red, segunda vuelta (23/12 noche, NEXUS)

- Regla: desde otro equipo, como máximo el administrador (lo conservador, fijada por el coordinador). Vincular carpetas y aplicar parches ya es más estricto: solo el propio equipo, y se mantiene.
- Auditoría con Opus: quedan huecos (ruta de modelo libre o UNC, .exe UNC, exportación de proyecto que se pisa entre usuarios, `/health` con rutas, `snapshot/toggle`, `initProject` sin usuario). Se corrigen tras el «antes» de QA.
- Decidido por el coordinador con la regla nocturna (no es respuesta del usuario; puede cambiarlo): las rutas de admin que reciben carpetas o ejecutables, solo desde el propio equipo; tope de subida configurable.
- Tope elegido: audio a transcribir 4 GB y video a doblar 20 GB (`TEMPEST_MAX_AUDIO_MB`, `TEMPEST_MAX_VIDEO_MB`); documentos siguen en 10 MB. Límite: se ajusta por variable de entorno, no desde Configuración. Sin probar.
- TLS: solo plan.
- Aplicado tras el «antes» (138A–144A): ruta UNC, modelo por petición sin rutas, rutas nuevas y `.exe` de red rechazados desde otro equipo, `/health` sin rutas, `snapshot/toggle`, topes de subida. 376/376 en NEXUS; sin probar en la app. Se editó backend/ con el turno 27 de QA ya abierto (avisado).
- Después se aplicó lo de `chat.controller.js` (usuario en `initProject`, modelo sin rutas) y la carpeta `outputs/exports/<usuario>/`: 378/378 en NEXUS. «Después» de QA pasó (151D–158D). Luego se cerró el hueco del revisor (desde otro equipo, 1 o "true" reactivaban archivos): solo se admite `false`; QA lo comprobó (168D, «otro equipo» simulado). No se hizo: rutas visibles a no administradores (`/engine/status`, proveedor, ubicación), tope propio para `sample`, aviso de tamaño en la interfaz, las dos opciones inexistentes del selector de modelo por proyecto.
- Segundo revisor (Opus): el plan cambia — en remoto se rechazan solo rutas nuevas (rechazar toda ruta rompía editar perfiles y motores), el modelo por petición no admite rutas, y los topes exigen ampliar `requestTimeout` de Node. Sin aplicar.

### Acciones por mensaje (23/12, NEXUS)

- Editar y reintentar: reescribir el historial o enviar un turno nuevo. Elegido el turno nuevo (nada se borra, sin endpoint nuevo).
- Compartir: enlace, correo, `navigator.share` o local. Elegido local: copiar y guardar .md.
- Selección: barra propia con Copiar y Citar; descartados el envío directo y el menú nativo.
- Limitación: tras recargar, el historial no indica si la consulta tenía adjuntos; solo se reconoce el texto automático, y en los demás casos se reenvía sin ellos.

### Barra lateral (23/12, NEXUS)

- Orden: en `memory.listChats` o en el controlador. Elegido el controlador, porque la exportación de proyectos escribe un .md por título y el orden decide cuál sobrevive.
- Subir al enviar: recargar la barra o mover el elemento. Elegido mover: imagen y video guardan el mensaje al terminar y recargar daría el orden viejo.
- Colapsados: se guardan los abiertos, así uno desconocido arranca cerrado.
- Error corregido de paso: dos cargas simultáneas de la barra podían duplicar proyectos.
- Limitación: un chat importado conserva sus fechas y puede quedar abajo.

### Respuestas fijas y tipos de archivo en el router (23/12, NEXUS)

- Respuestas fijas (hora, fecha, memoria): evaluadas límites de palabra y exigir que el mensaje entero sea la pregunta. Elegida **mensaje entero** con saludos y cortesía opcionales. Descartados los límites de palabra: «a qué hora abre el banco» y «porque quiero aprender» seguían fallando según el caso. Limitación: una forma no listada va al modelo, que no tiene la hora.
- `contextFileTypes`: se perdía en `model.router/index.js`. Evaluadas solo reenviarlo y acotar además el forzado. Elegido **acotar**: solo un pedido de código va a `explain`. Descartado solo reenviar: hasta «hola» cambiaba de modelo en un proyecto con PDF. Limitación: en un proyecto mixto con más documentos (`.md`, `.txt` cuentan) que código, el modo General ya no usa el modelo de código.
- «Antes» 97A-99A. `node --test` 339/339 (las nuevas fallaban 4 casos antes del arreglo). «Después» en la app, desktop y empaquetado: sin probar. **Error:** la prueba llamaba a `detectBestModel` con modo general y no pasaba por `detectMode`; en la app 99D falló.
- Modo automático (99D): evaluadas cambiar solo el modelo o no pasar a Código. Elegido **no pasar a Código** en un proyecto documental sin snapshot. Descartado cambiar solo el modelo: quedaban las instrucciones de código hasta para «escribe una carta». Limitación: en un proyecto con más documentos que código, sin snapshot, hay que elegir el modo Código a mano.

### Chat dañado y proyecto «General» (23/12, NEXUS)

- Chat ilegible: evaluadas apartarlo y empezar vacío, o bloquearlo sin tocarlo. Elegida **bloquear** (409) con escritura atómica. Perfil y memoria del proyecto sí se apartan (`.danado-*`), porque bloquearlos impediría conversar.
- «General»: evaluadas mover la carpeta interna de los chats generales (exige migración) o reservar el nombre. Elegida **reservar**; una carpeta «General» existente queda visible.
- «Antes» 91A y 92A. `node --test` 320/320 (un fallo intermedio: `loadChatMemory` sin el bloqueo, corregido). «Después» de QA pasó en copia aislada (91D, 92D) y los avisos de abrir y de «General» en la app (102D, 104D). Al enviar en un chat dañado decía «sin conexión» (103A): corregido, 320/320; «después» pasó en la app (103D). Sin probar: desktop y empaquetado.

### Pérdida de datos por nombres y por el registro de dueños (23/12, NEXUS)

- Nombres: evaluadas comparar en minúsculas, preguntar al disco y crear sin error. Elegida **preguntar al disco** (`existsSync`), que aplica las reglas reales de Windows. Descartada crear sin error: oculta la colisión.
- Registro ilegible: evaluadas no escribir, apartar el archivo y volver a migrar, y copia `.bak`. Elegida **no escribir**. Descartada volver a migrar: un bloqueo temporal dispararía una migración falsa. `.bak` no incluida.
- «Antes» 87A y 88A. `node --test` 317/317. «Después» de QA pasó (87D-90D), aislado y en la app real (NEXUS). Sin probar: desktop y empaquetado.

### Seguridad antes de abrir a la red (plan aprobado el 23/12, implementado)

- Carpetas y parches: evaluadas «por equipo», «solo administrador» y ambas. Elegida **por equipo** (solo loopback): coincide con el modo cliente y no quita la función a usuarios normales del servidor. Descartada «solo administrador»: un token robado permitiría escribir en disco desde la red.
- Archivos generados: el administrador ve los de todos; los antiguos sin dueño claro, solo el administrador.
- Orden (23/12, decidido por el usuario): la implementación espera al guardado intermedio del doblaje.
- Pendiente: capturas del «antes» (pedidas a QA) antes de editar.
- 23/12 · NEXUS: creados los módulos nuevos sin conectar (`localOnly`, `validateIds`, `projectImport`, `fileOwner.service`, `pathSegment`); `node --test` de seguridad 8/8. La app se comporta igual que antes. Sin probar en la app.
- 23/12 · NEXUS: conectadas las correcciones de los «antes» 3, 4 y 5 (79A-81A; identificadores, dueño de archivos, borrado de chat). `node --test` 312/312. Falta el «después» de QA en la app. Sin conectar: `localOnly` y `projectImport` (sin «antes» de 1 y 2). Desktop e instalador sin probar.
- 23/12 · NEXUS: conectados `localOnly` (82A, 83A) y `projectImport`. `node --test` 314/314. Los cinco fallos quedan corregidos en código; falta el «después» de QA en la app. La importación manipulada no tiene captura «antes», solo pruebas automáticas.
- 23/12 · NEXUS (QA, servidor aislado, dev): «después» 3-5 pasó (79D-81D). Sin probar: 1-2 en la app, lista de la app real, desktop e instalador.
- 23/12 · NEXUS (QA, servidor aislado, dev): «después» 1, 2 e importación pasó (82D-84D). Sin probar: app real (vincular, snapshot, «Aplicar»), otro equipo, firewall, desktop e instalador.
- 23/12 · NEXUS (QA, app real, v4.1.0.9): el uso propio pasó (proyecto con acentos, documento, imagen y transcripción propios, borrado, carpeta vinculada, snapshot y «Aplicar»). Sin probar: videos, chats antiguos, usuario no admin en la app, desktop y empaquetado.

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

- Revisor (Opus) antes de v4.1.0.8 y v4.1.0.9 (23/12, NEXUS), sin corregir: (1) reproducido: importar o crear un proyecto que solo difiere en mayusculas de otro sobrescribe sus chats (fallo anterior a la seguridad); (2) reproducido: con file-owners.json ilegible, el siguiente claim borra los duenos anteriores; (3) por lectura: archivos antiguos sin dueno dan 404 sin aviso a quien no es administrador; la migracion confia en los enlaces del chat; localOnly rechaza el propio equipo si entra por su IP; la importacion remota conserva linkedFolder.json.

- 23/12: plan de acciones sobre archivos con permiso en claude/plan-acciones-archivos.md (sin implementar; version 5.0 decidida por el usuario). Incluye permiso por usuario que da el administrador.

- Revisor (Opus) antes de v4.1.0.11 (23/12), previos al cambio y sin corregir: (1) alta: con el JSON de un chat danado, readJson devuelve vacio y el siguiente mensaje lo sobrescribe; writeJson no es atomico; (2) media: un proyecto llamado "General" puede compartir la carpeta de los chats generales y borrarlo los borra. Baja: con file-owners.json ilegible, los no administradores pierden acceso hasta repararlo a mano.

- 23/12: el usuario quiere trabajar la app cliente (Tempest Cliente) en cuanto haya oportunidad; sin fecha ni cambio de version.

- 23/12: el usuario pospone la app de celular hasta tener red domestica (evita gastar datos moviles). Tempest Cliente de escritorio no cambia.

- Revisor (Opus) antes de v4.1.0.12 (23/12), sin corregir: media: en un chat danado, un documento o doblaje se muestra pero no se guarda, sin aviso (api.js saveMessageToHistory no mira el 409). Bajas: perfil o memoria de proyecto danados se apartan y solo avisa la consola; exportar omite el .md de chats danados.
- 23/12: el usuario confirmo las capturas 93A a 101A.

- Hora, memoria y tipos de archivo del router (23/12, NEXUS): hora y memoria pasan en la app (97D, 98D). El pedido de código sobre un proyecto PDF sigue en Código pesado (99D): `mode.router.js` lo convierte en coder antes. Sin commit. Corregido después 99D con `documentProject` en `detectMode` (aprobado por el usuario), `node --test` 343/343; falta repetir el «después».

### Análisis de Excel/CSV por código (23/12, fase 1)

- Elegida: reglas deterministas sobre la tabla original y motor de operaciones cerradas. Descartadas: solo JSON del modelo (el 3B puede elegir mal la columna), solo botones, código o SQL del modelo (inseguro).
- Error evitado: `xlsx` 0.18.5 lee mal un CSV en español (`1.234,56` da 1.23456), por eso el CSV tiene lector propio.
- Límites: vocabulario acotado (si no entiende, avisa), sin explicación ni gráficas todavía, `xlsx` sigue con vulnerabilidades públicas.

- 23/12, revisor (Opus) antes de v4.1.0.13: Excel/CSV fase 1 INCOMPLETA, calcula mal sin avisar (reproducido con datos sinteticos). Altas en tables/question.parser.js: ignora valores de 1 caracter ("grupo B" suma todos); "de enero a marzo" omite febrero; pierde el signo en "mayor a -30"; "mayor a 0.125" filtra >125; "o" se aplica como "y"; secuestra el chat con un CSV activo ("escribe un correo para Lima"). Medias: decimales mal leidos en table.types.js; regex de readErrorTurn sin limite; tabla grande bloquea ~1,2 s cada mensaje. Hora y router: sin hallazgos.

- 23/12, revisor (Opus) antes de v4.1.0.14 (barra lateral), por lectura. Previo al cambio y GRAVE, sin reproducir: al renombrar o borrar el proyecto o chat activo no se actualiza chatState (modals.js ~77-86 y ~196-198); el siguiente mensaje va al id antiguo, recrea la carpeta y parte la conversacion. Bajas: nombres de proyectos abiertos quedan en localStorage al cerrar sesion; si falla la red al listar un proyecto abierto no se repinta la lista; renombrar un proyecto cierra la seleccion sin avisar.

### Excel/CSV: corrección de cálculos erróneos sin aviso (23/12)

- Evaluadas: parchear cada regla o reescribir el lector por cláusulas. Elegida reescribir: los parches dejaban abierta la misma familia (lo que no se reconocía se descartaba en silencio).
- Decisiones del usuario: decimal dudoso (`1.234`) no se calcula; «cuántas ciudades hay» pregunta; ante la duda no se calcula ni se intercepta.
- No se corrige: «o» entre columnas, exclusiones, fechas exactas, «últimos N», «200 mil» (se avisa). «Escribe un correo con el total de Lima» va al modelo, que puede inventar la cifra.

- 23/12, revisor (Opus) sobre la correccion de Excel (QA turno 22 pasa): aun da cifras erroneas sin aviso. Reproducido: subtotales sumados dos veces; celdas combinadas; columna con formato % comparada como fraccion; valores Media/Mayor/Menor ganan a la operacion; "ingreso - gasto" se suman; coincidencia parcial de columna; "precio de Mesa" suma. Medios: intercepta preguntas ajenas a la tabla. No se guardo, pendiente de decision del usuario. Aparte (QA): "escribe un correo" va a modo Codigo por CODER_STRICT_TRIGGERS en mode.router.js.

- 23/12, revisor antes de v4.1.0.17, menores sin corregir: documento pedido en chat ya borrado se genera sin guardarse ni avisar (chat.js ~259/277); la existencia del chat solo se comprueba al entrar (otra ventana podria recrearlo); /chat/documents sin esa comprobacion. QA: "Que es un archivo pdf?" genera un PDF sin pedirlo (136D).

### «escribe un correo» y «¿qué es un pdf?» (23/12, NEXUS)
- Opciones: borrar los verbos genéricos; lista negra de textos; exigir señal o contexto de código; clasificar con un modelo.
- Elegida: señal o contexto de código (`codeIntent`). Descartadas: borrar verbos rompe «corrige esto» con snapshot; la lista negra no se completa; el modelo añade latencia y no es determinista.
- Errores del plan hallados por el segundo revisor Opus: General acorta la respuesta (se sube el tope para textos), se perdía código pegado, faltaban `classify` y los seguimientos (`recentCode`).
- 136D: «archivo» + «pdf» generaba un PDF ante una pregunta; ahora exige verbo de pedido.
- Limitaciones: «arregla el error» sin contexto va a General; en un proyecto con código, «escribe un correo» sigue en Código; «crea un resumen» usa Explicación.
- Estado: 372 pruebas; sin commit; sin probar en la app, desktop ni empaquetado.
- Revisor (23/12): corregidas regresiones de código (tabla mysql, juego, programa/método/clase para, optimiza, Python pegado) y de documentos («hazlo», «elabora», «entrégame», «explícame… y genera»; «resume este pdf» ya no genera). 378 pruebas; sin probar en la app.
- Revisor, segunda vuelta (23/12): «quiero que hagas…», «necesito que me generes…», «quiero el documento en word» vuelven a generar; «crea una función que genere un pdf» ya no. Pruebas del router 5/5; sin probar en la app.

- 23/12, QA turno 29: router y seguridad pasan en la app (159D-168D) sobre v4.1.0.18. Pendiente sin corregir: "hazlo en un documento word" crea un .docx sobre como hacer un documento Word, no con lo anterior del chat.
- 23/12: «hazlo en un documento word» usa la última respuesta del chat (`services/documentSource.js`; con «resume/traduce…» el modelo parte de ella). 381 pruebas; sin probar en la app.

### Router: disparadores restantes y análisis de loop_detected (23/12, NEXUS, sin commit)
- Corregido: «arquitectura», «migra» y «patrones» solo eligen Código pesado si el pedido o el proyecto son técnicos; «parchea…» en contexto de código va a parche. «cuéntame sobre X» y «aplica un patch» ya funcionaban (comprobado con script).
- Consultas para QA («antes» solo si la app sigue con el código viejo, «después» tras reiniciar): «cómo va la arquitectura románica», «quiero migrar a Canadá», «parchea la función login».
- Sin tocar: «refactoriza mi currículum» sigue en Código; «¿puedes aplicar un patch?» sigue en General.
- loop_detected (solo análisis): el detector (localai.service.js ~573-586) corta ante cualquier repetición pegada de 15 a 140 caracteres; comprobado que una línea de guiones o «=», el separador de una tabla o 32 espacios seguidos lo disparan (falso positivo). El caso del docstring repetido puede ser un bucle real del modelo: sin reproducir. Propuesta: ignorar tramos de un solo carácter o sin letras y exigir 3 repeticiones; prueba con la función extraída. Aplicado el 24/12: isLoopingText() en localai/response.validator.js (tramos con letras y 3 repeticiones); tests/loop.detector.test.js 3/3, suite 408/408, app sin probar. Límite: un bucle solo de números o signos ya no se corta (lo frena el máximo de tokens). Menor del revisor (24/12): en 14b la ventana pasa de 900 a 1500 para que quepan 3 repeticiones de 500; prueba añadida (4/4, suite 413/413).
- Pruebas: node --test 383/383; app y desktop sin probar.

- 24/12 (licencias para ofrecer la app): Qwen2.5-3B-Instruct y Qwen2.5-Coder-3B son "qwen-research" (no comercial), comprobado en Hugging Face; son los modelos base de Breeze. Qwen2.5 7B/14B/VL-7B, Qwen3 4B/8B, Qwen3-VL-2B y Z-Image son Apache 2.0; MMAudio es CC BY-NC (MODELS.md). Cambiar los modelos de Breeze: sin decidir.

- 24/12 (NEXUS): Qwen3-4B Q4 pasa una prueba corta fuera de la app (carga, chat, texto y código). Falta probarlo en la app con un perfil clonado.
- 24/12 (NEXUS): Qwen3-4B en la app, parcial: una pregunta sobre un texto devuelve respuesta vacía (2/2). Causa sin verificar; no recomendarlo aún.

### Hora por mensaje y barra de fecha (28/12, NEXUS, aprobado con muestra, sin commit)
- Hecho: «Tú · hora de envío», «Tempest · hora de fin o del corte», y barra con la fecha antes del primer mensaje de cada día. Vale para desktop y laptop.
- Pruebas: node --test 487/487; app en NEXUS con dos preguntas, igual antes y después de recargar. Captura 236D (es una función nueva, sin «antes»).
- Sin probar en la app: Detener, barra con dos días (solo prueba automática), documentos, doblaje, adjuntos, imagen y video, instalable y desktop.
- Borrador para DECISIONS.md: elegida la hora del servidor enviada en [DONE], para que coincida tras recargar; descartada solo la del navegador. Límite: si se detiene o falla, en vivo se ve la hora del navegador y puede variar un segundo al recargar.

- Pedido (30/12, usuario): al terminar, entregar una ficha de rendimiento con todas las mediciones (cuánto acierta al buscar y contestar, cuánto se equivoca, dónde es útil y dónde no, y qué quedó sin probar), para ofrecer Tempest a clientes sin exagerar.
- Pendiente para después, sin versión y sin empezar (30/12, usuario; lo preguntó por curiosidad, no para implementarlo ya): volver a ofrecer SearXNG y sumar Obscura, ambos opcionales, con instalar, activar, actualizar y desinstalar desde la app, y solo si pasan sus pruebas. Plan sin aprobar en claude/plan-buscador-web.md.
- Plan del buscador web (SIN APROBAR) en claude/plan-buscador-web.md (30/12, Opus 5.6). Cambia la prueba de SearXNG: se descarta simplexng y se usa el código oficial con commit fijo. Nada construido ni descargado.
- Plan del buscador de documentos (APROBADO) en claude/plan-buscador-documentos.md (30/12, Opus 5.6). Fases 0 a 2 construidas.
- Prueba pendiente para la ficha de rendimiento (30/12, usuario): en el desktop, las mismas preguntas y documentos con el 3B y con el 8B, comparando correctas, datos inventados, errores sin aviso y segundos. Sin hacer.
