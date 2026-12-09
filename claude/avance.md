Versión en curso: v3.1.1

# Avance v3.1.1 — Pendientes de Documentos persistentes por chat

## Estado

- **Versión en curso:** v3.1.1 (pendientes chicos surgidos en v3.1.0, ninguno bloqueó ese cierre).
- **Último cierre:** v3.1.0 (03/12/2026). Documentación completa en DECISIONS.md → "v3.1.0",
  ROADMAP.md → historial, `claude/contratos.md` → "DOCUMENTOS DEL CHAT (v3.1.0)" y
  ARCHITECTURE.md/FLOW.md/MODELS.md/README.md (secciones de Documentos persistentes por chat).
  Commit, tag `v3.1.0` y push: los hace el usuario, pendiente de su confirmación.
- **Siguiente paso:** decidir con cuál de los pendientes de abajo se empieza.

## Hecho

(nada todavía en esta versión)

## Pendiente

Asignados a v3.1.1 el 03/12 por el usuario (detalle completo de cada uno en DECISIONS.md →
"v3.1.0" y ROADMAP.md → "🩹 v3.1.1 — Pendientes de Documentos persistentes por chat"):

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
7. **Visión abortada con LLaVA en laptop / error de VRAM en la primera consulta tras
   reiniciar** (laptop y desktop) — patrón de poca VRAM libre justo después del arranque o tras
   usar visión. Sin cambio de código propuesto todavía.

**Sin asignar a ninguna versión** (issues de GitHub, los crea el usuario — ver DECISIONS.md y
`claude/contratos.md` para el detalle):
8. Bug: `contextFileTypes` no llega a `detect()` (`model.router/index.js`).
9. Bug de Patch Mode: el router decide con una regex en vez de `findItemNamedInMessage()`
   (`mode.router.js:235`).

**Observación sin investigar** (03/12, laptop): la línea `[CONFIG]` de la consola dice
`hardwareProfile: 'desktop'` aunque el servidor y el router usan `laptop`.

**Sin asignar a ninguna versión** (instalador, 03/12): la pantalla "Análisis de imágenes con IA
Opcional" del instalador (NSIS) ofrece descargar Ollama pero no menciona CUDA. Si el usuario no
tiene CUDA instalado, Ollama puede terminar corriendo visión en CPU sin que quede claro por qué es
lento. Evaluar agregar una sugerencia de instalar CUDA junto al enlace de Ollama.

## Dónde se probó

(nada todavía en esta versión)

## Módulos relevantes

Ver ARCHITECTURE.md → "Documentos persistentes por chat (v3.1.0)" y `claude/contratos.md` →
"DOCUMENTOS DEL CHAT (v3.1.0)" para la arquitectura y los contratos ya cerrados de
`backend/services/chatdocs/`.

## Borrador para DECISIONS.md

Borrador sin revisar contra el código real. Al cerrar la versión se revisa y se propone como
ANTES/DESPUÉS. Los resultados de pruebas van en `claude/pruebas.md`, no aquí. Donde dice "sin
registro" no hay dato anotado.

(sin decisiones nuevas todavía)
