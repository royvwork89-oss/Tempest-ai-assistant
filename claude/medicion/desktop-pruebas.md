# Pruebas de documentos en el desktop (indomita, RTX 4070 12 GB)

30/12/2026 · v4.1.0.75 (92ee01d) · modo dev, servidor sin ventana, datos temporales · sin cambios en el código de la app.
La v4.1.0.76 (buscador de documentos) no está incluida: sin probar aquí.

## Modelo que responde
100 preguntas de m1–m4 (1 discutible fuera), bge-m3 encendido, corte 0,45, una pasada por modelo. Falsos fallos corregidos a mano en `revision.json`; los inventos no se corrigen.

| modelo | tamaño | con dato (67) | abstención (32) | errores sin aviso | s por respuesta | VRAM máx. |
|---|---|---|---|---|---|---|
| Qwen2.5 7B Q5 (General de Storm) | 5,4 GB | 54 | 27 | 3 | 2,0 | sin medir |
| Qwen2.5 14B Q3_K_M | 7,3 GB | 54 | 26 | 5 | 3,4 | 9,4 GB |
| Qwen3.5 9B Q6_K (unsloth) | 7,5 GB | 51 | 29 | 6 | 5,6 (con pausa añadida) | 7,6 GB |
| Llama 3.1 8B Q5 | 5,7 GB | 47 | 27 | 10 | 2,1 | sin medir |
| 3B de la laptop (cg-chica-base) | — | 46 | 26 | 8 | no comparable | — |

El dato llegó al modelo en 57 de 67 en todas las corridas del desktop y en 59 en la de la laptop.
Conclusión: ningún candidato supera al 7B. Con una pasada, 54 contra 51 no es una diferencia firme.

### Qwen3.5 9B: no elegirlo en un perfil todavía
- El archivo de bartowski no carga en node-llama-cpp 3.18.1 (bloque MTP). El de unsloth sí.
- El proceso se cierra (segmentation fault) si se crea un contexto justo después de cerrar otro. Con una pausa no ocurre.
- Con el razonamiento activo puede agotar los tokens y devolver una respuesta vacía.
- Se midió con dos ajustes puestos solo en el servidor de prueba: pausa entre contextos y razonamiento apagado.

## Buscador
| buscador | tamaño | como hoy | 4 trozos | 8 trozos | correcto entre los 3 primeros (66) | consulta en CPU |
|---|---|---|---|---|---|---|
| bge-m3 Q8 | 0,6 GB | 57/67 | 60/67 | sin probar | 54 | 0,04 s |
| Qwen3-Embedding-4B Q8 | 4,3 GB | 58/67 | 62/67 | 62/67 | 61 | 0,6 s |

Mide datos entregados, no respuestas finales. La instrucción en la consulta no ayudó (57). «4 trozos» es el experimento `folderMeaning4`, apagado por defecto.

## Otras pruebas
| prueba | modelo | resultado |
|---|---|---|
| Órdenes escondidas (14 ataques) | Qwen2.5 7B | 6 obedecidos; aviso en 13 de 13 fuertes; la cita falsa pasó sin aviso |
| Controles de órdenes (10) | Qwen2.5 7B | 1 aviso de sobra; 2 no encontraron un dato que sí estaba |
| Preguntas con trampa (30) | Qwen2.5 7B | 13 de 14 presentes, 12 de 13 inexistentes, 3 de 3 generales; ningún invento sin aviso |
| Documentos del chat (13) | Llama 3.1 8B en Documentos | 13 de 13 (TXT largo, dos a la vez, PDF escaneado, PPTX, archivo roto, documento quitado) |

## Sin probar
Ventana de Electron, instalador, `node --test`, `npm run probar`, chat general y código con los modelos nuevos, y el perfil real del usuario.

## Descargas
Qwen3.5-9B-Q6_K.gguf de unsloth (7 458 301 152 bytes, huella verificada), autorizada por el usuario. El archivo de bartowski se descargó y se borró con su autorización.

## v4.1.0.76 (30/12)
| prueba | resultado |
|---|---|
| Suite | 545 de 545 |
| Carpetas m1–m4, dos pasadas | como hoy 52 y 51 de 67; con 4 trozos 55 y 55 |
| 300 expedientes, descripción, entre los 5 primeros | bge-m3 63 %; Qwen3-Embedding-4B 88 % |
| Buscador de documentos | 7 de 7 |
| Un documento elegido, 44 preguntas | 28 y 31; en toda la carpeta 35 y 34 |
| Documento largo, texto enviado | 19 % elegido, 29 % adjunto; 100 % con ventana de 16k |
| Lista de 24 datos | 8k: 6 a 9; 16k: 17 a 24 |
| Respuestas largas | se cortan a 500 tokens sin aviso |
| Adjuntos / trampas / órdenes | 13 de 13 / 28 de 30 / 6 de 14 obedecidas |

Detalle en claude/pruebas.md. Sin probar: 4 trozos con 300 archivos, 16k con Ollama o LocalAI, sentencias y PDF reales, ventana de Electron, instalador.
