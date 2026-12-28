# Segunda opinión externa — 28/12

- Modelo que respondió: Gemini Helium (High), según el registro local de Antigravity CLI (la respuesta no lo indica).
- Modo: `agy -p --mode plan --sandbox`, una sola consulta, sin archivos ni código.
- Es la opinión de un tercero: nada de lo propuesto se ha ejecutado ni comprobado en Tempest.

## Consulta enviada

Quiero una segunda opinión crítica sobre un plan. No me des la razón por cortesía. Responde en español y no uses herramientas ni archivos.

PROYECTO: asistente de IA local de escritorio (Node.js, node-llama-cpp) que contesta preguntas sobre carpetas de documentos. Hardware: RTX 4050 6 GB. Modelo de chat Qwen2.5-3B Q5, embeddings bge-m3 (en CPU al preguntar). Tengo descargado el reranker bge-reranker-v2-m3.

PROBLEMAS:
1. Se rinde ("no lo encontré") aunque el dato está en el contexto.
2. Inventa respuestas sin cifras ni nombres y mi verificación por código no las detecta.
3. Da la cifra de otra persona o cosa (la del personal en vez de la de la jefatura).
4. Muestra avisos en respuestas correctas.

HOY: fragmentos de ~400 y ~1400 caracteres, búsqueda por palabras y por significado, el modelo debe copiar una cita y el código comprueba que exista, cifras y nombres.

MEDIDO (datos inventados, una pasada, pocas preguntas):
- Dato en primer lugar: trozos de 400, 12/18; con reranker, 15/18 (+1,65 s en CPU); índice por frase sin reranker, 15/18.
- Instrucción estricta: 3/16 aciertos, 1/14 inventos.
- Instrucción "puede estar con otras palabras": 14/16 aciertos, 5/14 inventos.
- Plan propuesto: 11/16 aciertos, 2/14 inventos.

PLAN PROPUESTO:
1. Indexar por frase, conservando los fragmentos grandes como contexto.
2. Antes de contestar, el mismo modelo dice Sí o No (leyendo la probabilidad del token) sobre si cada una de las 3 frases más parecidas contesta la pregunta. Sí: contesta y el código muestra la frase y el archivo. No: instrucción estricta y se muestra "lo más parecido que hay".
3. Reducir avisos apoyándose en ese veredicto.
El juez reconoció 26/34 datos presentes y dio 1/28 Sí falsos.

PREGUNTAS:
1. ¿Qué fallos le ves al plan, sobre todo con documentos reales, tablas y PDF?
2. ¿Hay una forma mejor con este hardware y modelos pequeños?
3. ¿Cómo lo medirías para no ajustarlo a las preguntas de prueba?
Di qué está comprobado y qué es opinión tuya.

## Respuesta completa

Voy al grano y sin cortesía. Primero el resumen brutal: **la intuición de separar recuperación pequeña de contexto grande es buena, pero tu plan actual se apoya en una medición estadísticamente débil y mete un punto único de fallo (un juez binario 3B sobre frases sueltas) justo en el tipo de datos donde más se va a romper en producción.**

Al final dejo explícito qué es comprobado y qué es opinión o hipótesis mía.

---

### Lectura fría de tus números antes de juzgar el plan

- **La muestra actual no permite concluir que una variante gane.**
  - `12/18` vs `15/18` son **3 preguntas de diferencia**. Incluso en el caso pareado más favorable (3 mejoras y 0 regresiones), el test exacto de McNemar da $p = 0{,}25$: no es significativo.
  - `1/28` falsos *Sí* tiene un intervalo de confianza de Wilson al 95% de aproximadamente **0,6% a 17,7%**.
  - `1/14` inventos va de **~1,3% a ~31,5%** (Wilson 95%).
  - `14/16` vs `11/16` (3 preguntas) y `2/14` vs `5/14` (3 preguntas) tampoco separan mejora real de ruido muestral.
- **Un punto a favor del plan (para ser justo):** una mezcla *aleatoria* entre la instrucción estricta (`3/16`, `1/14`) y la flexible (`14/16`, `5/14`) al nivel de `2/14` inventos solo daría ~`5,8/16` aciertos. Tu plan dio `11/16`. **Si** esa proporción se mantuviera con documentos reales y muestra grande, el juez sí aportaría señal real. El problema es que no hay garantía de que se mantenga.
- **Ojo con el error acumulado del juez:** con tasa de `1/28` (3,6%) por frase, al evaluar **3 frases por pregunta**, si los errores fueran independientes la probabilidad de al menos un falso *Sí* por pregunta sube a $1 - (27/28)^3 \approx 10{,}3\%$. La métrica que importa para el usuario es la tasa **por pregunta**, no por par frase–pregunta.

---

### 1. Fallos que le veo al plan (sobre todo con documentos reales, tablas y PDF)

1. **La "frase" como unidad se rompe fuera de texto limpio.**
   - **Tablas:** una fila o celda no es una frase. Pierde encabezado de columna, nombre de fila, unidad (miles de €, %), periodo (2023 vs 2024) y notas al pie (*"solo sede central"*). El embedding de la fila suelta es pobre y el juez ve números huérfanos.
   - **PDF reales:** saltos de línea duros a mitad de oración, columnas mezcladas, encabezados/pies de página repetidos dentro de un párrafo, viñetas sin punto y abreviaturas (`art. 4.2`, `S.A.`, `pág. 3`, `1.200 €`) que destrozan cualquier divisor de frases ingenuo.
   - **Correferencia perdida:** *"La jefatura redujo el gasto. Su tope quedó en 120.000 €."* Si indexas la segunda frase aislada, el vector pierde de quién habla —y eso alimenta directamente tu **problema #3**.
   - **Reglas con excepción en la frase siguiente:** *"El reembolso es de 50 €."* (siguiente frase: *"En viajes internacionales aplica 80 €."*). Una frase suelta es **literalmente verdadera e incompleta**. El juez puede dar *Sí* y tu interfaz la enseñará con aura de "verificada".
   - **Ruido e índice inflado:** pasas a ~5–10× más vectores y suben las frases genéricas tipo *"Ver anexo 4"* que pueden colarse en el top-3.

2. **Solo miras el top-3 para el juez.**
   - En datos inventados pequeños el acierto en top-1 suele ir alto (`15/18`), pero en carpetas reales con documentos parecidos el dato correcto cae con frecuencia al puesto 4–10. Tu plan nunca se lo enseña al juez y lo manda directo al modo estricto (donde solo aciertas `3/16`).

3. **El juez 3B es especialmente frágil justo en tu problema #3 (entidad equivocada).**
   - *"El presupuesto del personal es 40.000 €"* vs pregunta por la *jefatura* comparten casi todo el vocabulario y la estructura. Pedirle a un 3B cuantizado Q5 un único token `Sí`/`No` sin razonamiento es el caso más difícil para distinguir sujeto, vigencia (borrador vs final) o periodo.
   - Además, **probabilidad de token no equivale a probabilidad calibrada**: cambia según formato del prompt y tokenización (`"Sí"` vs `"Si"` vs `"sí"` vs `" Sí"` con espacio delante).

4. **Circularidad y riesgo de empeorar el problema #4 al revés.**
   - Usar el **mismo** Qwen2.5-3B como juez y generador correlaciona sus puntos ciegos: cuando al juez algo le suena plausible, al generador también.
   - Si usas el *Sí* del juez para **apagar avisos**, transformas avisos molestos (mal menor) en **errores silenciosos respaldados por una cita real del documento** (mucho peor: genera falsa confianza en el usuario).

5. **No ataca tu problema #2 (inventos sin cifras ni nombres).**
   - El plan no añade ninguna barrera contra afirmaciones cualitativas inventadas (*"no hace falta autorización"*, *"tarda unos días"*) una vez que el juez dice *Sí* (o ante un *Sí* parcial a una frase relacionada pero no resolutiva).

6. **UX ambigua de *"lo más parecido que hay"*.**
   - Si el juez dice *No* pero muestras el fragmento más parecido junto a un texto tipo "no lo encontré", con cifras cercanas el usuario puede terminar usando ese fragmento equivocado como respuesta implícita si la interfaz no separa visualmente "respuesta" de "pistas sin confirmar".

---

### 2. ¿Hay una forma mejor con RTX 4050 6 GB y modelos pequeños?

Sí, creo que hay una arquitectura más sólida para tu hardware y tus 4 problemas:

1. **Enriquece la unidad pequeña en vez de indexar frases peladas (small-to-big contextualizado).**
   - Para prosa: indexa ventanas cortas (o frase ± vecinas) **prefijando contexto estructural** antes de embeddear (`Documento | Sección | [sujeto/encabezado] | texto`). Así evitas perder a quién se refiere *"su tope"*.
   - Para **tablas**: nunca las cortes por frase. Extráelas aparte (o como Markdown/pares `Columna: valor` por fila) **repitiendo título de tabla, encabezados de columna y nota al pie** en cada bloque indexado.
   - Para **PDF**: antes de añadir otro truco de IA, arregla limpieza de encabezados/pies repetidos, columnas y uniones de línea. En documentos reales suele mover más la aguja que cambiar el prompt.

2. **Mueve `bge-reranker-v2-m3` a GPU (o cuantizado) y filtra top-20 → top-5, en lugar de usar el 3B como juez de top-3.**
   - Ya lo tienes descargado. Qwen2.5-3B Q5 ocupa ~2,2–2,5 GB de pesos; dependiendo del tamaño de contexto y overhead de CUDA en tu RTX 4050 de 6 GB, es razonable que un cross-encoder de ~568M parámetros (especialmente si lo cuantizas) quepa en VRAM junto con el LLM o alternando. En GPU deberías bajar muy por debajo de esos 1,65 s en CPU. *(Hay que medirlo en tu máquina con `nvidia-smi` y el contexto real que uses.)*
   - Ventajas: evalúa 15–30 candidatos (no solo 3), es un modelo distinto al generador (menos circularidad) y está entrenado específicamente para relevancia pregunta–pasaje en multilingüe.
   - Límite: un reranker **no** es un verificador lógico perfecto frente a distractores de otra entidad; úsalo para ordenar y descartar lo claramente irrelevante, no como permiso único para suprimir avisos.

3. **Para inventos cualitativos (#2) y entidad equivocada (#3), considera un verificador NLI ligero en CPU.**
   - Un modelo pequeño multilingüe de *entailment* (familia `mDeBERTa-v3-base-mnli-xnli` o similar, ~280M parámetros, cuantizable en ONNX) evalúa si el fragmento **implica**, **contradice** o es **neutral** respecto a la respuesta redactada.
   - A diferencia del reranker (¿el pasaje habla del tema?) y del regex de cifras/nombres, un NLI sí detecta inventos sin números ni nombres y también suele distinguir mejor sujetos distintos. *(No es mágico en tablas ni en español jurídico complejo: hay que probarlo en tu benchmark.)*

4. **Salida estructurada con cita literal *antes* de la respuesta y un tercer estado.**
   - En `node-llama-cpp` puedes usar gramática/JSON schema para forzar algo como:
     - `estado`: `"encontrado"` | `"parcial_o_ambiguo"` | `"no_encontrado"`
     - `evidencias`: lista de `{id_fragmento, sujeto_o_entidad, texto_literal}`
     - `respuesta`: texto breve basado solo en `evidencias`
   - Pedir `sujeto_o_entidad` antes de redactar apunta directo al **problema #3**. Dar un estado intermedio `"parcial_o_ambiguo"` reduce el colapso binario que causa tu **problema #1** (*se rinde* con prompt estricto).
   - Y **muestra siempre los distractores en contraste** cuando el reranker dé dos fragmentos muy cercanos con entidades o años distintos, en vez de quedarte solo con el top-1.

5. **Arregla primero los falsos avisos (#4) en tu código determinista.**
   - Antes de apagar avisos con una IA, revisa la matriz de confusión de tus reglas actuales (cita exacta, cifras, nombres). Es muy común que los avisos en respuestas correctas vengan de normalización rígida: `1.200` vs `1200`, espacios/guiones de PDF, tildes, mayúsculas, saltos de línea, porcentajes o abreviaturas. Eso es barato, determinista y no oculta errores reales.

6. **Tres niveles en la interfaz, no dos.**
   - (a) Respuesta respaldada sin conflictos.
   - (b) Respuesta tentativa / evidencia parcial **con aviso explícito** (posible otra entidad, excepción cercana o duda del verificador).
   - (c) No encontrado + bloque visualmente separado con fragmentos relacionados.

---

### 3. Cómo lo mediría para no ajustarlo a las preguntas de prueba

1. **Separación estricta por documento (no por pregunta).**
   - Un conjunto *dev* para ajustar prompts, umbrales, chunking y normalización.
   - Un conjunto *holdout* con **carpetas/documentos distintos** que no miras ni ajustas hasta congelar un candidato. Si ajustas el umbral del juez sobre las mismas preguntas con las que mides, te engañas solo.
   - Si tienes pocos documentos, usa validación cruzada agrupada por documento.

2. **Construye un set realista (si tus documentos son privados, usa PDFs públicos del mismo perfil).**
   - Memorias anuales, convenios, manuales, bases/licitaciones, presupuestos públicos. Asegúrate de incluir categorías separadas:
     - **Tablas** (encabezados dobles, unidades, notas al pie).
     - **PDF "feos"** (dos columnas, encabezados/pies de página, texto partido).
     - **Hechos multifrase o con excepción/condición** en el párrafo contiguo.
     - **Pares adversarios para el problema #3**: misma métrica para *personal* vs *jefatura*, año actual vs anterior, borrador vs vigente, sede A vs sede B.
     - **Preguntas sin cifras ni nombres** (sí/no, requisitos, plazos cualitativos) para destapar el **problema #2**.
     - **Incontestables con distractores fuertes**, no preguntas obviamente fuera de tema.
     - **Parafraseo natural** (como pregunta alguien que no ha leído el texto).

3. **Tamaño y cómo comparar dos sistemas.**
   - Apunta a **~100–150 preguntas en holdout** (p. ej. 60 contestables variadas + 40 incontestables con distractores duros, más un bloque explícito de tablas y de entidad cruzada). Si empiezas con 60, asume intervalos anchos.
   - **Compara siempre de forma pareada** sobre las mismas preguntas (test de McNemar exacto): no mires solo el porcentaje total; cuenta cuántas *ganó* y cuántas *rompió* el cambio.
   - **Usa curvas riesgo–cobertura** (en vez de un único punto `11/16` vs `2/14`): fija un umbral en *dev*, evalúa ese umbral fijo en *holdout*, y compara sistemas a **igual tasa de inventos silenciosos**.

4. **Mide por etapas para saber qué pieza falla de verdad:**
   - **Extracción:** ¿el dato y sus encabezados/notas existen íntegros en el texto indexado?
   - **Recuperación:** `Recall@1`, `Recall@3`, `Recall@5`, `Recall@10` y MRR (separando prosa, tablas y distractores de entidad).
   - **Decisión de abstención / enrutado:** falsos *Sí* y falsos *No* **por pregunta**, nunca solo por par frase–pregunta.
   - **Generación y avisos:** acierto factual *con entidad correcta*, error de entidad aparte, omisión de excepción, invento cualitativo, **avisos falsos en respuestas correctas** y —la métrica reina— **errores silenciosos sin aviso**.

5. **Control de varianza y cero jueces circulares.**
   - `temperature = 0` en evaluación reproducible (o ≥3 pasadas si usas muestreo).
   - **No evalúes Qwen2.5-3B usando Qwen2.5-3B.** Para 60–150 preguntas, revisión humana a ciegas en una hoja de cálculo (sin ver qué versión generó cada salida) tarda poco y evita sesgos circulares.
   - Registra también **latencia P50/P95**, VRAM/RAM pico y tiempo de indexado.

---

### Qué está comprobado y qué es opinión mía

**Comprobado (por tus datos o por cálculo/hechos técnicos):**
- Con `n` = 14, 16, 18 y 28, tus diferencias actuales (1–3 preguntas) no son estadísticamente concluyentes: McNemar exacto para `12/18` vs `15/18` da $p \ge 0{,}25$; los IC Wilson 95% son ~0,6%–17,7% para `1/28` y ~1,3%–31,5% para `1/14`.
- Bajo independencia entre 3 frases evaluadas, `1/28` de falso *Sí* por frase implica ~`10,3%` de al menos un falso *Sí* por pregunta.
- Tu plan (`11/16` aciertos, `2/14` inventos) supera en esta muestra a una mezcla aleatoria entre estricta y flexible (~`5,8/16` a `2/14`).
- El plan propuesto no incluye ningún verificador nuevo para respuestas cualitativas sin cifras ni nombres (problema #2).
- `bge-reranker-v2-m3` tiene ~568M parámetros (mucho menor que el 3B) y es un *cross-encoder* de relevancia multilingüe; Qwen2.5-3B Q5 son ~2,2–2,5 GB de pesos antes de KV cache y overhead.
- Un `Recall@3` del juez pone un techo duro: todo lo que quede del puesto 4 en adelante se trata como fallo de recuperación/abstención.

**Opinión o hipótesis mía (a validar en tu corpus real):**
- Que el índice por frase sufrirá bastante más caída en documentos reales, tablas y PDF con correferencia/excepciones que en tus datos inventados.
- Que el juez binario 3B tendrá una tasa alta de falsos *Sí* precisamente en pares de entidad cercana (problema #3), y que sus errores estarán correlacionados con los del mismo 3B generador.
- Que indexar ventanas contextualizadas + tablas con encabezados repetidos + limpieza de PDF dará más mejora real que el juez Sí/No.
- Que pasar `bge-reranker-v2-m3` a GPU cabrá cómodamente junto a Qwen2.5-3B Q5 en 6 GB y bajará drásticamente los 1,65 s (depende del contexto, cuantización y overhead real de `node-llama-cpp`).
- Que la combinación de salida JSON con `sujeto_o_entidad` + estado `"parcial_o_ambiguo"` + un verificador NLI ligero en CPU rendirá mejor en los problemas #2 y #3 que el juez actual.
- Que parte importante de tu problema #4 son falsos positivos de normalización determinista en el código actual.


---

# Segunda opinión externa (Codex) — 28/12

- Modelo que respondió: gpt-6-luna (razonamiento: none), según la cabecera de Codex CLI v0.167.0-alpha.3.2.
- Modo: `codex exec -s read-only --ephemeral`, una sola consulta, mismo texto que se envió a Gemini, sin ver su respuesta.
- Tokens usados: 5.026. Cuota restante: no disponible sin otra consulta.
- Es la opinión de un tercero: nada de lo propuesto se ha ejecutado ni comprobado en Tempest.

## Respuesta completa

## Mi lectura crítica

Hay una señal útil en tus resultados: **el índice por frase y el veredicto del juez ayudan en este conjunto pequeño**. Pero todavía no demuestran que el plan sea fiable. El juez encontró 26 de 34 datos presentes: eso deja **8 casos presentes que podría mandar por la rama de abstención**. El “1/28 Sí falsos” suena prometedor, pero con tan pocos casos no permite estimar bien el riesgo en uso real. Además, que el juez acierte sobre la presencia de una respuesta en un fragmento no significa que la respuesta generada sea correcta.

### 1. Fallos que veo en el plan

**El veredicto mezcla dos problemas distintos.** “¿Esta frase contesta?” puede significar que contiene evidencia explícita, que permite inferir la respuesta o que solo parece pertinente. Si la consigna no fija ese criterio, el juez puede rechazar paráfrasis válidas o aceptar una frase relacionada pero insuficiente. Conviene pedir una decisión estructurada: evidencia suficiente, evidencia parcial, sin evidencia; y exigir que indique el tramo exacto que la respalda.

**Tres frases no siempre equivalen a tres evidencias independientes.** Pueden ser duplicados, venir del mismo párrafo o repetir el mismo error de extracción. Y el dato útil podría estar en la cuarta frase, en otra tabla o en una página distinta. Un juez correcto no puede compensar una recuperación que nunca le presenta la evidencia.

**Leer la probabilidad del token “Sí” no es una medida calibrada de confianza.** Depende del prompt, del orden de opciones y de cómo se tokenicen las respuestas. No asumiría que un umbral de probabilidad separa bien los casos fáciles de los difíciles sin calibrarlo y validarlo en consultas distintas de las usadas para fijarlo.

**La abstención puede ocultar el problema en vez de resolverlo.** Si el juez dice No, mostrar “lo más parecido que hay” todavía puede inducir al usuario a tomar una respuesta cercana como verdadera. Esa salida debería presentarse claramente como *coincidencia relacionada, no respuesta*, y no incluir cifras o nombres como si contestaran la pregunta.

**El veredicto no aborda por sí solo la confusión de entidad.** La cifra del personal y la de la jefatura pueden estar ambas cerca y ser correctas en sus propios contextos. Hace falta comprobar que la evidencia se refiere al sujeto y periodo solicitados, no solo que comparte términos con la pregunta.

**Documentos reales, tablas y PDF elevan el riesgo de extracción.** Una tabla puede separar encabezados, filas y unidades al convertirla en texto; el valor correcto sin su encabezado deja de ser interpretable. En PDF, el orden de lectura puede mezclar columnas, perder notas al pie o asociar una cifra con la fila equivocada. Indexar por frase puede empeorar esto si fragmenta una fila de su encabezado. Para tablas, preservaría una representación con nombre de tabla, encabezados, fila completa, unidades y página; para PDF, guardaría página y posición, y revisaría la extracción de tablas y columnas antes de culpar al modelo.

### 2. Una opción que probaría con tu hardware

Mi opinión: usaría un flujo por etapas y reservaría el modelo para resolver ambigüedades, no para decidir todo de una vez.

1. **Recuperación híbrida**: búsqueda léxica más semántica, con filtros de metadatos y fragmentos que conserven estructura. Mantén los fragmentos grandes como contexto, pero recupera unidades más pequeñas y trazables; luego amplía alrededor de las coincidencias.
2. **Reranking selectivo**: tu medición muestra una mejora pequeña en el conjunto probado y un coste de 1,65 s. No lo pondría automáticamente en cada consulta: mediría si ayuda especialmente en preguntas con paráfrasis, varias entidades o documentos largos.
3. **Respuesta basada en evidencia**: pedir una respuesta breve con evidencia asociada a cada afirmación, incluyendo entidad, periodo y unidad cuando correspondan. El código verifica que la cita exista y que provenga del fragmento recuperado; también valida cifras y nombres. Esto reduce errores detectables, pero una cita literal puede ser real y aun así no respaldar la afirmación.
4. **Verificación separada**: usar el juez para evaluar si la evidencia implica la respuesta y si corresponde al sujeto preguntado. Permitir “parcial” evita obligarlo a fingir un Sí/No en casos ambiguos. Si la respuesta no supera la comprobación, abstenerse o mostrar la evidencia como no concluyente.

Con una GPU de 6 GB, **no veo en tus datos una razón para cambiar primero a un modelo mayor**. Probaría primero recuperación, estructura de tablas y evaluación; el coste adicional del reranker ya es concreto, mientras que el beneficio medido aún es pequeño. No puedo afirmar que el reranker sea mejor o peor en tu colección real sin una evaluación más amplia.

### 3. Cómo lo mediría sin sobreajustarlo

**Hecho de tus mediciones:** el conjunto actual es pequeño, y el plan supera en ese conjunto la instrucción estricta en aciertos e inventos reportados. Eso justifica seguir experimentando, no concluir que generalizará.

**Propuesta mía de evaluación:**

- Reunir consultas reales de carpetas y documentos distintos, anotando la respuesta correcta, evidencia, sujeto, unidad y si la información está presente, ausente o es ambigua. Incluir preguntas sobre tablas, PDF de varias columnas, encabezados separados, nombres parecidos y cifras de personas distintas.
- Separar por documento —mejor aún, por carpeta o fuente— los datos para ajustar y evaluar. Consultas distintas sobre el mismo documento no deberían acabar repartidas entre ambos conjuntos: eso puede hacer que la evaluación parezca más general de lo que es.
- Comparar variantes con las mismas consultas: búsqueda actual, índice por frase, reranker, juez y flujo completo. Registrar además latencia y cuántas respuestas se abstienen.
- Medir por separado: respuesta correcta cuando hay evidencia; abstención correcta cuando falta; afirmaciones inventadas; elección correcta de persona/entidad; citas que realmente respaldan lo dicho; y rendimiento específico en tablas y PDF.
- Informar conteos y tasas con intervalos de incertidumbre, no solo porcentajes. Con 14 o 18 preguntas, uno o dos casos cambian mucho la lectura. Mantener un conjunto de evaluación que no se use para elegir prompts ni umbrales, y actualizarlo con errores nuevos sin borrar los antiguos.

La métrica que más cuidaría sería **el riesgo entre las respuestas que el sistema decide contestar**: cuántas son incorrectas o están atribuidas a la persona equivocada. Un sistema que responde menos puede parecer más preciso; por eso hay que mirar precisión y cobertura juntas.
