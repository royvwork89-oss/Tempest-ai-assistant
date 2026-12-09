---
name: linkedin
description: Usar cuando el usuario pida recomendar si publicar algo en LinkedIn, redactar una publicación, o saber qué capturas tomar para un post (antes/después de una versión o de una falla resuelta). También al cerrar una versión, después de preparar la información del release. No usar para el release de GitHub ni para documentación del repo.
---

# Publicaciones de LinkedIn

Las reglas de fondo están en CLAUDE.md → "LinkedIn". Esta skill dice cómo aplicarlas.

## Fuentes
- `claude/avance.md` (Hecho, borrador para DECISIONS.md) y la sección de la versión en `claude/pruebas.md`.
- DECISIONS.md solo con grep de la sección de la versión.
- Nunca `backend/data/`, logs ni documentos privados. Ejemplos y evidencia solo del documento de prueba publicable.

## 1. ¿Publicar o no?
Responder "Publicar" o "No publicar" con una o dos líneas de por qué. Solo se publica si hay historia: problema real, cómo se investigó, solución y aprendizaje. Si es "Publicar", dar esas cuatro partes en una línea cada una.

## 2. Capturas
Lista de pares antes/después, sacados de los intentos de `claude/pruebas.md` que anotaron la consulta. Por cada par:
- Versión del "antes" (tag anterior) y del "después" (la actual).
- Consulta exacta, documento de prueba y si va en un chat nuevo.
- Qué debe verse en la captura y qué se marcará (1, 2…).
Además, un diagrama limpio del cambio: sin código ilegible, terminales ni datos privados.

Cómo las toma el usuario (Claude no ejecuta estos comandos ni cambia de rama):
1. `git status` limpio; si no, hacer antes un guardado intermedio.
2. `git switch --detach vX.X.X` (versión anterior), `npm start` y capturas del "antes".
3. `git switch work`, `npm start` y capturas del "después" con las mismas consultas.

## 3. Texto (solo si el usuario lo pide)
1. Investigar primero qué publicaciones valoran los reclutadores al contratar juniors (búsqueda web).
2. Estructura: gancho → contexto → problema → investigación → solución → resultados honestos → lección → llamada a la acción → stack y hashtags.
3. Sin métricas inventadas: cada cifra sale de `claude/pruebas.md`. Lo que falló o quedó sin probar se dice.
4. Español, frases cortas, sin jerga innecesaria. Mostrar el borrador y esperar cambios del usuario.

## 4. Láminas (si el usuario las pide)
Formato vertical 1080×1350, una lámina por prueba:
- Etiqueta "ANTES · vX.X.X" (roja) o "DESPUÉS · vX.X.X" (verde), y "Prueba N de M · tema".
- Título de una línea con lo que pasa.
- La pregunta usada.
- Captura recortada a la parte importante, con marcas numeradas.
- Notas numeradas que explican cada marca, con cifras de `claude/pruebas.md`.
- Pie: "Tempest · asistente de IA local".
Se generan como HTML y PNG fuera del repo: en la carpeta que diga el usuario o en el scratchpad. Nunca en el repo.
