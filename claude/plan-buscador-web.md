# Plan: buscador web (SearXNG) y navegador sin pantalla (Obscura), opcionales

Estado: **SIN APROBAR**. No se ha construido ni descargado nada.
Análisis con Claude Opus 5.6 (claude-opus-5-6), 30/12, a partir del código y de metadatos en la web.

## En corto

- Lo que más debería mejorar las respuestas es **leer el texto de las páginas** (fase 1), y no necesita instalar ninguno de los dos.
- **Obscura** es viable. Riesgo: su .exe no está firmado y Windows puede bloquearlo.
- **SearXNG** no tiene soporte oficial en Windows. Solo se construye si pasa su prueba.
- Ambos serían opcionales: sin ellos Tempest funciona como hoy; si fallan, avisa y no inventa.

## Datos verificados

| | Obscura | SearXNG |
|---|---|---|
| Qué es | Navegador sin pantalla (Rust + V8, no es Chromium) | Buscador que consulta otros buscadores |
| Licencia | Apache-2.0 | AGPL-3.0 |
| Peso | 42,3 MB sin dibujo; 69,8 MB normal (v0.3.0, Windows x64) | unos 30 MB estimados |
| Control | `fetch URL --dump text\|markdown`, CDP o MCP | HTTP local, salida JSON |
| Madurez | Repositorio de abril de 2026; versiones cada 2 semanas | Maduro en Linux |
| Problemas en Windows | #1886 (Smart App Control lo bloquea), #1695 (falla tras antivirus o proxy que inspecciona HTTPS) | `searx/valkeydb.py` importa `pwd`; el arreglo se cerró sin unirse |

- En NEXUS ya hay un Obscura 0.2.9 en `%LOCALAPPDATA%\obscura` (unos 154 MB en disco).
- La versión actual de SearXNG ya no pide `uvloop`; es mejor base que el paquete `simplexng`.
- El paquete `searxng` de PyPI **no es el buscador**: no instalarlo.
- Sin confirmar: que SearXNG arranque y busque en Windows, su memoria, la calidad de lectura de Obscura, falsos positivos de antivirus.

## Pruebas de humo (carpeta aparte, fuera del repo)

| # | Qué | Descarga | Pasa si |
|---|---|---|---|
| H1 | Obscura 0.2.9 ya instalado: 10 páginas públicas, 5 con JavaScript | 0 MB | Texto útil en 8 de 10, ≤10 s cada una, sin procesos colgados |
| H2 | Obscura, seguridad, con servidor local de prueba | 0 MB | Rechaza 127.0.0.1, 192.168.x, `[::1]`, redirecciones hacia ellas y `file://` |
| H3 | Obscura 0.3.0 sin dibujo: repetir H1 y H2 con usuario estándar | 42 MB | Igual; si Windows lo bloquea, error reconocible |
| H4 | SearXNG: commit fijo, entorno Python propio | ~30 MB | Arranca sin administrador, solo en 127.0.0.1, JSON con ≥5 resultados en 16 de 20 consultas en ≤8 s, cierra limpio; repetir al día siguiente. Más de 2-3 parches = no se construye |

## Fases

1. **Leer páginas sin navegador.** Nuevos `search/page.reader.js`, `search/safe.fetch.js`, `search/page.extract.worker.js`; cambian `search.service.js`, `chat.controller.js` y `backend/package.json` (`@mozilla/readability`, `linkedom`). Máximo 2 MB por página, 4 s por página y 6 s en total; si falla, queda el resumen de hoy.
2. **Instalador común y Obscura.** Nuevos `services/webtools/webtools.release.js`, `webtools.installer.js`, `obscura.runner.js`, `routes/webtools.routes.js`. Un proceso por página, sin puerto y sin `--stealth`. Solo cuando la fase 1 obtenga muy poco texto.
3. **SearXNG administrado**, solo si pasa H4. Nuevo `searxng.runtime.js`, entorno propio en `motores/searxng`, sin exigir el motor Python.
4. **Actualizar y documentar.** Instalar la versión nueva al lado, probarla y conservar la anterior.

Endpoints: `GET /webtools`; `POST` y `DELETE /webtools/:id/install`; `PATCH /webtools/:id`; `POST /webtools/:id/update`; `POST /webtools/:id/test`; `DELETE /webtools/:id`.
Permisos: solo el administrador de Tempest; no hace falta administrador de Windows.
Interfaz: Configuración → Servicios, dos tarjetas con peso, licencia, versión, interruptor, Instalar, Actualizar, Probar y Desinstalar.

## Seguridad

- Solo http/https, puertos 80 y 443; bloquear direcciones internas tras resolver DNS y en cada redirección (máximo 3).
- Quitar scripts, comentarios y elementos ocultos; pasar el texto por las defensas de órdenes escondidas. Reducen el riesgo, no lo eliminan.
- El texto de una web no va a la memoria ni activa funciones.
- Versiones, tamaños y huellas SHA-256 fijos en el código.

## Licencias (orientación técnica; confirmar con un abogado antes de vender)

- Obscura permite uso comercial; incluir licencia y avisos.
- SearXNG no impide vender si se descarga del origen y corre aparte. No incluirlo en el instalador; si se redistribuye o modifica, hay que ofrecer su código.
- SearXNG consulta buscadores comerciales sin contrato; para empresas, Tavily es la opción más clara.

## Descartadas

`simplexng` (de tercero y atrasado); Docker o WSL2 (peso y permisos); instancias públicas (privacidad); Obscura por CDP o MCP (puerto o complejidad de más); Chromium con Playwright (descarga mucho mayor). Plan B si fallan H1-H3: una ventana oculta de Electron, bien aislada.

## Decisiones pendientes del usuario

1. ¿Empezar por la fase 1, seguir con Obscura y dejar SearXNG condicionado a H4? Recomendado: sí.
2. ¿Autorizar unos 72 MB para H3 y H4? Recomendado: sí, después de H1 y H2, que no descargan nada.
3. ¿Cómo llegan las versiones probadas? Recomendado: con cada versión de Tempest.

## Desktop y laptop (sin probar)

No usan la GPU. Cambia cuánto texto cabe: desktop 3 páginas de hasta 3.000 caracteres; laptop 2 de hasta 1.500. Obscura: 2 procesos a la vez en desktop y 1 en laptop.
