Versión en curso: v3.1.1

# Avance v3.1.1 — Pendientes de Documentos persistentes por chat

## Estado

- **Versión en curso:** v3.1.1 (pendientes chicos surgidos en v3.1.0, ninguno bloqueó ese cierre).
- **Último cierre:** v3.1.0 (03/12/2026). Documentación completa en DECISIONS.md → "v3.1.0",
  ROADMAP.md → historial, `claude/contratos.md` → "DOCUMENTOS DEL CHAT (v3.1.0)" y
  ARCHITECTURE.md/FLOW.md/MODELS.md/README.md (secciones de Documentos persistentes por chat).
  Commit `b8f345a`, tag `v3.1.0` y release Latest (instalador, blockmap y latest.yml) ya publicados.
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

## Dónde se probó

- **Build empaquetado 3.1.0, laptop (NEXUS), 07/12:** dos documentos juntos pasó (una sección por
  documento). Antes falló porque en el instalador se eligió Storm por error (no es falla de la
  app); corregido a Breeze en Configuración. Seguimientos sin adjuntar (gemela, Belcher): mismos fragmentos y resultado que
  dev en laptop; el 3B repite el error de cifras en la gemela. Detalle en `claude/pruebas.md` → v3.1.1.

## Módulos relevantes

Ver ARCHITECTURE.md → "Documentos persistentes por chat (v3.1.0)" y `claude/contratos.md` →
"DOCUMENTOS DEL CHAT (v3.1.0)" para la arquitectura y los contratos ya cerrados de
`backend/services/chatdocs/`.

## Borrador para DECISIONS.md

Borrador sin revisar contra el código real. Al cerrar la versión se revisa y se propone como
ANTES/DESPUÉS. Los resultados de pruebas van en `claude/pruebas.md`, no aquí. Donde dice "sin
registro" no hay dato anotado.

### Nombres de los perfiles de hardware en la interfaz (07/12, decisión del usuario)
- **Opciones evaluadas:** mostrar "laptop/desktop" junto a Breeze/Storm, o dejar solo Breeze/Storm.
- **Elegida:** solo Breeze y Storm, sin "laptop" ni "desktop" (decisión del usuario).
- **Contexto:** surgió al probar el build 3.1.0 en laptop, donde el perfil había quedado en Storm
  y la app pedía el 8B sin descargar.
