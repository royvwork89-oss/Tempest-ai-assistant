# Plan: buscador de documentos (encontrar uno y preguntar solo sobre él)

Estado: **SIN APROBAR**. No se ha construido nada.
Análisis con Claude Opus 5.6 (claude-opus-5-6), 30/12. No necesita descargas.

## Flujo

1. En un proyecto con archivos: menú «+» → «Buscar documento». El texto va al buscador, no al modelo.
2. Lista con nombre, carpeta, línea donde coincide y motivo («Coincide: expediente 43/2025» o «Parecido por significado»).
   - Con dato exacto: solo las coincidencias; «Ver parecidos» aparte.
   - Con descripción: 10 a la vista y «Ver más» hasta 20, con el aviso «puede que ninguno sea».
   - Dato exacto sin resultados: «No encontré ese expediente en el texto leído de N archivos (M sin leer)». Nunca «no existe».
3. «Preguntar sobre este» → aviso fijo «Solo: nombre ✕». «Ver inicio» para confirmar.
4. ✕ vuelve a toda la carpeta. Nunca elige solo.

Medido con descripción: el correcto está entre 5 en 35/60, entre 10 en 43/60 y entre 20 en 57/60.

## Motor (`services/context/doc.finder.js`, nuevo)

- Coincidencia exacta de expediente, nombre y fecha, también en el nombre del archivo. Cubrir lo que el script de medición no reconoce: nombres de 2 palabras, apellido primero y fechas como 12/03/2024.
- Significado: media de los 3 mejores fragmentos por documento, con los vectores ya guardados.
- Sin el modelo de búsqueda o indexando: solo exacta y palabras, con aviso de resultado parcial.
- Sin reordenador en la primera versión.

## Archivos, endpoints y contratos

- Nuevo `POST /project/:projectId/context/find` `{query, limit≤20}` → `{ok, kind, total, unread, indexing, results:[{itemId, relPath, name, line, reason}]}`. Sesión y proyecto propios; sin rutas absolutas.
- `POST /chat` acepta `config.focusFile = relPath`, validado contra el índice del usuario y proyecto. Si ya no existe: 409 `FOCUS_MISSING`; nunca seguir en silencio con toda la carpeta.
- Filtro en un solo punto de `context.service.js`, para que citas y avisos se comprueben contra el mismo documento. No llamar a `folder.index.prepare` ni `prune` con la lista filtrada: borraría los vectores del resto.
- En modo documento: enviar solo el historial posterior a la elección.
- Frontend: `modules/documentFinder.js` (nuevo), `chat.js`, `app.js`, `index.html`, `chat.css`.
- Toca también `context.routes.js`, `context.controller.js`, `chat.controller.js`, `localai.service.js`, `buildSystemPrompt.js`, `assembler.js`, `file.selector.js`.
- Antes de empezar: guardar los cambios sin commit de `assembler`, `file.selector` y `folder.index` y reservar en `coordinacion.md`.

## Fases

| Fase | Qué | Pasa si |
|---|---|---|
| 0 | Motor y pruebas, con nombres cortos, orden invertido, fechas numéricas y erratas | Dato exacto ≥95 % entre 5; descripción ≥70 % entre 10 y ≥93 % entre 20; ausentes con dato ≥19/20; <0,5 s |
| 1 | Endpoint, botón y lista | Otro usuario no ve nada; funciona desde cliente, indexando y sin modelo de búsqueda |
| 2 | Modo documento | 30 preguntas: 0 textos de otros archivos; ≥27/30 con el dato entregado; salir restaura lo de hoy |
| 3 | Activar con frase («busca el expediente…») | ≥36 de 40 detectadas, ≤1 falsa en 40 normales |
| 4 | Sentencias reales y escaneadas | Solo con archivos que indique el usuario; se reporta |

Las fases 1 y 2 se entregan juntas.

## Escaneados y datos mal escritos

- El OCR lee solo **5 páginas por PDF** (`pdf.rasterizer.js`, `MAX_PAGES`): suele bastar para encontrarlo, no para preguntar por el final. Mostrar «Escaneado: leídas 5 de N».
- Archivos con error: contarlos y listarlos como sin leer.
- Erratas: segunda pasada solo si la exacta da cero; se muestra como «Parecido a…».

## Los tres fallos de hoy

No arreglarlos aparte ahora: el buscador usa su propio camino. Buscar por significado sin «?» se corrige solo en modo documento.

## Descartado

Que el modelo elija el documento; copiar el elegido a «documentos del chat» (plan B); elegir solo el primero (acierta 17 % con descripción); ficha por documento generada por el modelo; mezclar BM25.

## Riesgos

El 100 % exacto viene de textos inventados y limpios; con reales bajará. Límite de 500 archivos por carpeta y 2000 por proyecto. Con más de 20 000 fragmentos, los más antiguos quedan sin vectores.

## Desktop y laptop

Mismo código y modelo. En laptop, indexar 300 tardó unos 2 min 15 s. Desktop e instalable: sin probar.

## Decisiones pendientes del usuario

1. ¿Botón, frase o ambos? Recomendado: ambos, botón primero.
2. ¿Cuántos candidatos? Recomendado: 10 y «Ver más» hasta 20.
3. ¿El modo documento sigue hasta salir o vale para una pregunta? Recomendado: hasta pulsar ✕.
