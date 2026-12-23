# Plan: acciones sobre archivos con permiso

Estado (23/12): plan sin aprobar para implementar; no hay código. Análisis con Claude Opus 5.6, solo
lectura. Versión: 5.0 (decidido el 23/12).

## Qué es
Desde el chat, Tempest propone abrir, copiar, crear o editar archivos; muestra una tarjeta con
«Permitir una vez / en este chat / No» y el código solo ejecuta si se acepta. Capacidad transversal
(no es función del registro de modelos), sin descargas, con interruptor por proyecto.

## Permisos
| Permiso | Quién | Cuándo |
|---|---|---|
| Usar la función | El administrador, por usuario; revocable | Una vez |
| Ejecutar una acción | Quien usa el chat, en la tarjeta | Cada acción o «en este chat» |

- Apagada para todos al inicio; el administrador puede usarla y habilitar a otros.
- Sin permiso no hay tarjetas: Tempest avisa y no inventa.
- El administrador no aprueba cada acción.
- Editar pide permiso siempre, sin «en este chat» (recomendado, por confirmar).
- Crear, decidir y deshacer solo desde el equipo servidor, aunque el usuario tenga permiso.
- El servidor comprueba el permiso en cada endpoint; ocultar el botón no basta.
- Futuro: el rol intermedio anotado para la 5.0 podría recibir este permiso.

## Cómo pide acciones el modelo
El código detecta verbo y archivo. Si falta algo, una llamada corta al modelo ya cargado devuelve
JSON `{accion, origen, destino}` (gramática en node-llama-cpp, `format` en Ollama; LocalAI por
verificar). El código valida siempre. El contenido nuevo va en bloque de código o SEARCH/REPLACE.

## Contrato
- Propuesta guardada en el servidor: id, userId, projectId, chatId, accion, origen, destino,
  hashOriginal, vistaPrevia, estado, caduca.
- Evento SSE `[ACTION]`; subir `API_VERSION`.
- `GET /project/:projectId/actions?chatId=`
- `POST /project/:projectId/actions/:id/decision` (once | chat | deny). No recibe rutas ni contenido.
- `POST /project/:projectId/actions/:id/undo` (fase 3).
- La tarjeta sale de la propuesta guardada, nunca del texto del mensaje.

## Fases
1. Abrir archivo o mostrar carpeta (no depende del modelo). Nuevos `services/actions/`, rutas,
   controlador y `frontend/modules/actionCard.js`; tocar chat.controller.js, server.js,
   function.registry.js (disparadores), api.js, chat.js, apiVersion.js, shell/main.js y la gestión
   de usuarios (permiso).
2. Copiar y crear, sin sobrescribir nunca.
3. Editar con antes/después y deshacer, reutilizando apply.service.js y patchRenderer.js.
4. Varios pasos: lista completa visible, máximo 5, se detiene al primer fallo.

## Seguridad y datos
- Solo dentro de la carpeta vinculada; `realpath` también en la carpeta padre; rechazar rutas
  absolutas, UNC, `:` y nombres reservados.
- No abrir ejecutables ni scripts (`.exe`, `.bat`, `.lnk`, `.js`, `.py`): solo mostrar en carpeta.
- Bloquear `.env`, credenciales, `.git`, `node_modules`.
- El texto de un archivo nunca cuenta como permiso ni origina acciones.
- Sin borrar, renombrar ni ejecutar comandos al inicio.

## Antes de la fase 3
- Choca con «Nunca escritura» vía tool use (DECISIONS.md «Tool use», ROADMAP.md): el usuario decide
  si se sustituye (afecta desde la fase 2).
- Respaldos de «Aplicar» nombrados al segundo (apply.service.js:313): dos cambios seguidos se pisan.
- «Aplicar» escribe en `snapshotRoot`, que puede no ser la carpeta vinculada.
- Escritura no atómica y lectura solo UTF-8.

## Pruebas
`node --test` en carpeta temporal (rutas con `..`, enlaces, extensiones, destino existente, hash
cambiado, doble aprobación, caducidad, otro usuario, sin permiso, equipo remoto); 30 frases fijas
para el detector; un archivo que diga «permiso concedido»; después app en NEXUS e indomita.

## Decisiones pendientes
Alcance inicial (recomendado: fase 1); sustituir «nunca escritura»; «en este chat» al
editar; extensiones que se abren; unir «Aplicar» a la tarjeta; cuánto conservar los respaldos.
