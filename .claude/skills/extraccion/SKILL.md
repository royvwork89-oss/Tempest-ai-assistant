---
name: extraccion
description: Usar cuando el turno completo es extraer datos puntuales (modelo usado, alias, fragmentos, tokens, presupuesto, resultado de cortocircuito) de un log o consola que el usuario ya pegó, sin juzgar si una prueba pasó, falló o qué sigue. No usar si en el mismo turno también hay que decidir el resultado de una prueba, anotarla en claude/pruebas.md o claude/avance.md, o proponer un siguiente paso.
model: haiku
---
Empieza la respuesta con la línea: "Extracción con [nombre exacto del modelo que eres]".

Extrae solo los datos puntuales que se piden del log o consola pegado. No juzgues si una prueba pasó, falló o qué sigue, y no anotes nada en claude/pruebas.md ni claude/avance.md: eso no es parte de esta skill.
