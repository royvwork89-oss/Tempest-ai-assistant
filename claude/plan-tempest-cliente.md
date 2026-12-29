# Plan de «Tempest Cliente» (28/12, análisis con Claude Opus 5.6; sin aprobar, sin construir)

Solo lectura del código: nada compilado ni ejecutado.

## Ya sirve hoy
- El modo cliente existe dentro del instalador completo (923 MB en la v3.0.10): no carga backend ni modelos, reintenta la conexión, exige la misma versión de API y no expone funciones de disco local.
- HTTPS opcional con huella fijada (`tls.service.js`, `certPin.js`). Sin probar en la app real ni desde otro equipo.
- El frontend no carga nada de internet.
- Corregidos en código los pendientes «(Antes)»: carpetas, snapshot y parches solo desde el equipo servidor; dueño de `/outputs` y `/documents`; validación de `projectId` y `chatId`. Sin probar desde un segundo equipo. Sin revisar: transcripción y doblaje.
- Abiertos: cerrar sesión no invalida el token, sin registro de accesos ni largo mínimo de contraseña, `xlsx` 0.18.5.

## Falta
1. Marca «solo cliente» (hoy, sin `client.json`, intenta arrancar el backend).
2. Pantalla para escribir o cambiar la dirección del servidor.
3. Exportar chat o proyecto como descarga (hoy queda en el servidor).
4. Ocultar «Buscar actualizaciones» y las opciones de modelos y motores.

## Empaquetado
- Configuración aparte de electron-builder, otro `appId` y nombre interno `tempest-cliente`.
- Incluye `shell/`, `frontend/`, `assets/` y los pocos archivos de `backend/` que usa `shell/`; sin `backend/node_modules`.
- Estimado: instalador de 90 a 120 MB; 310 a 360 MB instalado.
- Descargas para compilar: previsiblemente ninguna (Electron, NSIS y 7zip en caché), sin confirmar.

## Ethernet o VPN en red cerrada
- IP fija o reservada para el servidor; sin descubrimiento automático.
- La regla de firewall actual solo vale para red privada; Windows suele marcar pública una VPN. Regla para cualquier perfil limitada a los rangos de la LAN y la VPN, también en instalaciones ya hechas.
- El servidor debe tener antes los modelos y motores. Cliente y servidor con la misma versión de API.

## Pasos
1. Probar lo que hay: escritorio como servidor (contraseña distinta de la inicial, modo servidor y cifrado) y laptop como cliente con `TEMPEST_SERVER_URL=https://IP:3005`.
2. Corregir lo que falle e invalidar el token al cerrar sesión.
3. Marca «solo cliente», pantalla de dirección y exportación como descarga.
4. Empaquetar e instalar en la laptop.
5. Prueba sin internet por Ethernet y por VPN con dos usuarios a la vez.

## Archivos
Nuevos `build/client.config.js`, `build/installer-client.nsh`, `shell/connect.html`. Cambios en `shell/main.js`, `shell/serverUrl.js`, `shell/preload.js`, `package.json`, `build/installer.nsh`, `frontend/modules/settings.js`, `settings.css`, `frontend/api.js`, controlador de exportación, `auth.routes.js`, `claude/contratos.md`, `ROADMAP.md`.

## Riesgos
Firewall con VPN, un «bloquear» previo de Windows, instalador sin firma, turnos de una sola generación a la vez, aceptar la huella sin compararla.

## Decisiones del usuario (sin contestar)
1. ¿Cifrado obligatorio en el cliente? Recomendado: sí.
2. ¿Actualizar por USB o carpeta compartida, o desde el servidor? Recomendado: USB o carpeta en la primera versión.
