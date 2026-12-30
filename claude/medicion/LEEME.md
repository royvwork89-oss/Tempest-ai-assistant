# Medición de respuestas sobre carpetas (fase 1, TEM-31)

Todo es inventado. Documentos y clave: Codex. Preguntas: Gemini (vio tema y dato buscado, no la frase).

- `m1`–`m4`: conjunto para medir y ajustar.
- `s1`–`s4`: SELLADAS para el examen final, una sola vez. No abrir ni leer sus archivos antes.

Pasos: `node crear.js <ids>` → `node materializar.js <ids>` → `node preguntas.js <ids>` → con la app abierta, `node medir.js <etiqueta> [--con pdfColumns,excelRows,rowCheck,typeCheck,quietVerbs] m1 m2 m3 m4` → `node clasificar.js <etiqueta> [base]` (las correcciones revisadas a mano van en `revision.json`).
Interruptores: abrir la app y medir con `TEMPEST_EXPERIMENTS` apuntando al mismo JSON fuera del repo; sin la variable van encendidos `pdfColumns`, `excelRows` y `rowCheck`; para medir «todo apagado» hace falta la variable (etiqueta base).
Carpeta grande: `node medir.js <etiqueta> --relleno 297 --mantener m1 m2 m3 m4` añade archivos inventados (`relleno.js`) y reutiliza los proyectos; al final `node medir.js --borrar --relleno 297 m1 m2 m3 m4`. `--segunda` mide la segunda vuelta; `--sin-responder` solo cuenta el dato entregado.
