; ─── Script NSIS custom para el instalador de Tempest IA ────────────────────
; electron-builder carga este archivo automáticamente si existe en
; build/installer.nsh (no hace falta declarar nsis.include en package.json).
;
; Qué hace: si ya hay una instalación previa de Tempest IA en la máquina,
; muestra un mensaje ANTES de empezar a copiar archivos avisando si es la
; misma versión ("se va a reinstalar") o una versión más vieja ("se va a
; actualizar a la vX"). Pedido explícito del usuario — ver DECISIONS.md.
;
; IMPORTANTE — esto NO es una función nativa de electron-builder. Se
; confirmó contra su código fuente real (electron-userland/electron-builder,
; issue #2939: "no plans to implement, help wanted") que no existe un diálogo
; de reinstalar/actualizar de fábrica. Este archivo lo arma a mano sobre:
;   - $hasPerMachineInstallation / $hasPerUserInstallation — variables que
;     electron-builder ya deja seteadas ("1"/"0") después de initMultiUser,
;     ver templates/nsis/assistedInstaller.nsh del propio electron-builder.
;   - ${UNINSTALL_REGISTRY_KEY} — constante que electron-builder inyecta,
;     apunta a la clave de desinstalación estándar de Windows donde queda
;     escrito DisplayVersion (templates/nsis/include/installer.nsh,
;     macro registryAddInstallInfo).
;
; Solo aplica al instalador "asistido" (oneClick: false) — con oneClick:
; true esas variables ni se declaran (ver multiUser.nsh:
; "!ifndef ONE_CLICK Var hasPerUserInstallation ... !endif"), por eso todo
; el bloque queda protegido con !ifndef ONE_CLICK: si en algún momento se
; vuelve a oneClick:true, este archivo no rompe la compilación, simplemente
; no hace nada.
;
; NO probado todavía contra un build real (requiere compilar en Windows,
; ver DECISIONS.md "Pendiente"). Si npm run build falla por este archivo,
; el error de NSIS va a señalar la línea exacta — es seguro de intentar,
; en el peor caso solo falla la compilación, no corrompe nada.

!include "WordFunc.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "WinMessages.nsh"

; ─── Páginas custom: equipo y motores, y modelo recomendado ─────────────────
; Solo se muestran en una instalación nueva: al actualizar (hay
; DisplayVersion en el registro) se saltan y en modo silencioso no existen.
;
; El instalador no descarga nada: guarda la elección en
; install-choice.json ("tempest" viene de "name" en package.json, no de
; productName) y la app descarga al primer arranque. settings.service.js la
; fusiona en app-settings.json y borra el archivo.

; TODO EL BLOQUE va envuelto en !ifndef BUILD_UNINSTALLER: electron-builder
; compila el instalador en DOS pasadas separadas que comparten este mismo
; archivo incluido (sharedHeader) — una pasada para el uninstaller.exe
; embebido (con BUILD_UNINSTALLER definido) y otra para el instalador final.
; En la pasada del uninstaller, assistedInstaller.nsh salta por completo la
; rama que contiene el chequeo de customPageAfterChangeDir (esa rama es
; !ifndef BUILD_UNINSTALLER), así que "Page custom TempestEnginePageCreate"
; nunca se emite ahí — pero como las Function de abajo NO estaban protegidas,
; SÍ se compilaban igual en esa pasada, quedando huérfanas (nadie las
; referencia) → NSIS tira "warning 6010: install function
; TempestEnginePageCreate not referenced", y con warnings-as-errors eso
; rompe el build ANTES de llegar siquiera a compilar el instalador real.
; Se descubrió comparando install/installer.nsi (línea ~40: !include
; assistedInstaller.nsh, sin guard) contra assistedInstaller.nsh (línea 42:
; el chequeo de customPageAfterChangeDir SÍ vive dentro de !ifndef
; BUILD_UNINSTALLER) y NsisTarget.js (computeCommonInstallerScriptHeader
; arma un solo sharedHeader que se reusa en las dos pasadas — computeScript-
; AndSignUninstaller y el build principal). Solución: que todo este bloque
; (Vars, macro, ambas Functions) quede definido SOLO en la pasada que no es
; uninstaller — así en la pasada del uninstaller directamente no existe nada
; que pueda quedar sin referenciar.
!ifndef BUILD_UNINSTALLER

!ifndef TEMPEST_DATA_DIR
  !define TEMPEST_DATA_DIR "$APPDATA\tempest\data"
!endif
!ifndef TEMPEST_USER_DIR
  !define TEMPEST_USER_DIR "$APPDATA\tempest"
!endif
!ifndef TEMPEST_OLLAMA_EXE
  !define TEMPEST_OLLAMA_EXE "$LOCALAPPDATA\Programs\Ollama\ollama.exe"
!endif
!ifndef TEMPEST_CUDA_ROOT
  !define TEMPEST_CUDA_ROOT "$PROGRAMFILES64\NVIDIA GPU Computing Toolkit\CUDA"
!endif

Var TempestDialog
Var TempestProfileList
Var TempestProfile
Var TempestNoProfile
Var TempestVramMiB
Var TempestProfileIndex
Var TempestOllamaCheck
Var TempestWantsOllama
Var TempestLocalAICheck
Var TempestWantsLocalAI
Var TempestCudaCheck
Var TempestIsUpdate
Var TempestWantsCuda
Var OllamaLinkCtrl
Var OllamaLinkFont
Var TempestModelCheck
Var TempestDownloadModel
Var TempestAsked
Var TempestMode
Var TempestLocalRadio
Var TempestClientRadio
Var TempestServerField
Var TempestServerUrl
Var TempestFirewallCheck
Var TempestFirewall

; ─── Botón "Cancelar" funcional durante toda la instalación ─────────────────
; Pedido explícito del usuario: probó el instalador y, después de apretar
; "Instalar", Cancelar dejaba de responder. Causa real, confirmada contra las
; plantillas NSIS que usa electron-builder (node_modules/app-builder-lib/
; templates/nsis/assistedInstaller.nsh) — NO es un bug de este proyecto: la
; página `MUI_PAGE_INSTFILES` (la que copia archivos) trae el botón Cancelar
; DESHABILITADO por diseño en cualquier instalador NSIS/MUI2, es el único
; paso del wizard donde viene así de fábrica. En todas las demás páginas
; (bienvenida, perfil de hardware, Ollama, etc.) Cancelar ya funcionaba bien
; sin tocar nada.
;
; Fix (técnica documentada del propio NSIS, no una reimplementación propia):
; `MUI_PAGE_CUSTOMFUNCTION_SHOW` permite engancharse al momento justo antes
; de que la página de instalación se muestre, y ahí reactivar el botón a
; mano con GetDlgItem + EnableWindow (control ID 2 = IDCANCEL, el Cancelar
; estándar de Windows en cualquier diálogo). Se define DENTRO de
; customPageAfterChangeDir — es el mismo macro que ya usa este archivo para
; agregar las páginas de perfil/Ollama, y electron-builder lo inserta
; (assistedInstaller.nsh línea 43) INMEDIATAMENTE antes de
; `!insertmacro MUI_PAGE_INSTFILES` (línea 46) — el único punto del script
; donde puedo garantizar que este define llegue a tiempo para esa página
; específica, sin que otra página intermedia lo consuma primero.
;
; `MUI_ABORTWARNING` es la confirmación "¿Seguro que querés cancelar?" que
; pide el usuario antes de cerrar — funcionalidad nativa de MUI2 (no hace
; falta escribirla a mano), aplica a todo el wizard, no solo a esta página.
; Al confirmar, NSIS corta la ejecución del installer.exe completo: como
; `installSection.nsh` (la copia real de archivos) no lanza ningún proceso
; externo — solo copia archivos y escribe el registro (confirmado revisando
; esa plantilla) — no queda nada corriendo en segundo plano al cerrar.
!define MUI_ABORTWARNING
!define MUI_ABORTWARNING_TEXT "¿Seguro que querés cancelar la instalación de Tempest IA?"

Function InstFilesEnableCancel
  GetDlgItem $0 $HWNDPARENT 2
  EnableWindow $0 1
FunctionEnd

!macro customPageAfterChangeDir
  Page custom TempestModePageCreate TempestModePageLeave
  Page custom TempestEnginePageCreate TempestEnginePageLeave
  Page custom OllamaPromptPageCreate OllamaPromptPageLeave
  Page custom TempestModelPageCreate TempestModelPageLeave
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW InstFilesEnableCancel
!macroend

; El encabezado se escribe en los controles 1037/1038: electron-builder incluye
; este archivo antes de MUI2.nsh y MUI_HEADER_TEXT todavía no existe.
!macro TempestHeader TITLE SUBTITLE
  GetDlgItem $0 $HWNDPARENT 1037
  SendMessage $0 ${WM_SETTEXT} 0 "STR:${TITLE}"
  GetDlgItem $0 $HWNDPARENT 1038
  SendMessage $0 ${WM_SETTEXT} 0 "STR:${SUBTITLE}"
!macroend

!define /ifndef UNINSTALL_REGISTRY_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}"

!macro TempestSkipOnUpdate
  ${If} $TempestIsUpdate == "1"
    Abort
  ${EndIf}
  ReadRegStr $0 HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
  ${If} $0 == ""
    ReadRegStr $0 HKLM "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
  ${EndIf}
  ${If} $0 != ""
    Abort
  ${EndIf}
!macroend

; Sin nvidia-smi la VRAM queda en 0 (desconocida). El instalador es de 32 bits,
; por eso se prueba primero Sysnative.
Function TempestDetectVram
  StrCpy $TempestVramMiB 0
  StrCpy $1 "$WINDIR\Sysnative\nvidia-smi.exe"
  ${IfNot} ${FileExists} "$1"
    StrCpy $1 "$SYSDIR\nvidia-smi.exe"
  ${EndIf}
  ${IfNot} ${FileExists} "$1"
    Return
  ${EndIf}
  nsExec::ExecToStack '"$1" --query-gpu=memory.total --format=csv,noheader,nounits'
  Pop $0
  Pop $2
  ${If} $0 == 0
    IntOp $TempestVramMiB $2 + 0
  ${EndIf}
FunctionEnd

Function TempestModePageCreate
  !insertmacro TempestSkipOnUpdate
  !insertmacro TempestHeader "Cómo usará este equipo" "Puedes usar los modelos aquí o conectarte a otro equipo con Tempest."

  nsDialogs::Create 1018
  Pop $TempestDialog
  ${If} $TempestDialog == error
    Abort
  ${EndIf}

  ${NSD_CreateRadioButton} 0 0 100% 12u "Usar los modelos en este equipo"
  Pop $TempestLocalRadio
  ${NSD_AddStyle} $TempestLocalRadio ${WS_GROUP}
  ${NSD_OnClick} $TempestLocalRadio TempestModeChanged

  ${NSD_CreateCheckbox} 12u 15u 95% 12u "Permitir conexiones de mi red privada (pide permiso de administrador)"
  Pop $TempestFirewallCheck

  ${NSD_CreateRadioButton} 0 36u 100% 12u "Conectarme a un servidor de mi red (no descarga modelos)"
  Pop $TempestClientRadio
  ${NSD_OnClick} $TempestClientRadio TempestModeChanged

  ${NSD_CreateLabel} 12u 51u 95% 12u "Dirección del servidor, por ejemplo 192.168.1.10"
  Pop $0
  ${NSD_CreateText} 12u 64u 70% 12u "$TempestServerUrl"
  Pop $TempestServerField

  ${NSD_CreateLabel} 0 84u 100% 24u "El modo servidor se activa después, en Configuración, Preferencias, con una contraseña distinta de la inicial."
  Pop $0

  ${If} $TempestFirewall == "1"
    ${NSD_Check} $TempestFirewallCheck
  ${EndIf}
  ${If} $TempestMode == "client"
    ${NSD_Check} $TempestClientRadio
  ${Else}
    ${NSD_Check} $TempestLocalRadio
  ${EndIf}
  Call TempestModeRefresh

  nsDialogs::Show
FunctionEnd

Function TempestModeChanged
  Pop $0
  Call TempestModeRefresh
FunctionEnd

Function TempestModeRefresh
  ${NSD_GetState} $TempestClientRadio $0
  ${If} $0 == ${BST_CHECKED}
    EnableWindow $TempestServerField 1
    EnableWindow $TempestFirewallCheck 0
  ${Else}
    EnableWindow $TempestServerField 0
    EnableWindow $TempestFirewallCheck 1
  ${EndIf}
FunctionEnd

Function TempestModePageLeave
  ${NSD_GetState} $TempestClientRadio $0
  StrCpy $TempestFirewall "0"
  ${If} $0 != ${BST_CHECKED}
    StrCpy $TempestMode "local"
    ${NSD_GetState} $TempestFirewallCheck $0
    ${If} $0 == ${BST_CHECKED}
      StrCpy $TempestFirewall "1"
    ${EndIf}
    Return
  ${EndIf}

  StrCpy $TempestMode "client"
  ${NSD_GetText} $TempestServerField $TempestServerUrl
  ; Sin comillas, barras invertidas ni espacios: el valor va dentro de un JSON.
  ${WordReplace} "$TempestServerUrl" " " "" "+" $TempestServerUrl
  ${WordReplace} "$TempestServerUrl" '"' "" "+" $TempestServerUrl
  ${WordReplace} "$TempestServerUrl" "\" "" "+" $TempestServerUrl
  ${If} $TempestServerUrl == ""
    MessageBox MB_OK|MB_ICONEXCLAMATION "Escribe la dirección del servidor."
    Abort
  ${EndIf}
FunctionEnd

Function TempestEnginePageCreate
  !insertmacro TempestSkipOnUpdate
  ${If} $TempestMode == "client"
    Abort
  ${EndIf}
  !insertmacro TempestHeader "Tu equipo y los motores" "Tempest recomienda un perfil según tu tarjeta gráfica. Podrás cambiarlo después."
  Call TempestDetectVram

  nsDialogs::Create 1018
  Pop $TempestDialog
  ${If} $TempestDialog == error
    Abort
  ${EndIf}

  ${If} $TempestVramMiB > 0
    IntOp $4 $TempestVramMiB + 512
    IntOp $4 $4 / 1024
    ${NSD_CreateLabel} 0 0 100% 12u "Tarjeta NVIDIA detectada, $4 GB de VRAM"
  ${Else}
    ${NSD_CreateLabel} 0 0 100% 12u "No se detectó una tarjeta NVIDIA"
  ${EndIf}
  Pop $0

  ; Cortes por VRAM; desde 9 GB la app usa los modelos de Storm.
  ${If} $TempestVramMiB >= 15360
    StrCpy $3 3
  ${ElseIf} $TempestVramMiB >= 9216
    StrCpy $3 2
  ${ElseIf} $TempestVramMiB >= 7168
    StrCpy $3 1
  ${Else}
    StrCpy $3 0
  ${EndIf}
  StrCpy $5 ""
  StrCpy $6 ""
  StrCpy $7 ""
  StrCpy $8 ""
  ${If} $3 == 0
    StrCpy $5 ", recomendado"
  ${ElseIf} $3 == 1
    StrCpy $6 ", recomendado"
  ${ElseIf} $3 == 2
    StrCpy $7 ", recomendado"
  ${Else}
    StrCpy $8 ", recomendado"
  ${EndIf}
  ${If} $TempestProfileIndex == ""
    StrCpy $TempestProfileIndex $3
  ${EndIf}

  ${NSD_CreateLabel} 0 14u 100% 10u "Perfil"
  Pop $0
  ${NSD_CreateDropList} 0 25u 100% 80u ""
  Pop $TempestProfileList
  ${NSD_CB_AddString} $TempestProfileList "🌬️ Breeze (6 GB)$5"
  ${NSD_CB_AddString} $TempestProfileList "💨 Gale (8 GB), usa los modelos de Breeze$6"
  ${NSD_CB_AddString} $TempestProfileList "⛈️ Storm (12 GB)$7"
  ${NSD_CB_AddString} $TempestProfileList "🌪️ Tempest (16 GB o más), usa los modelos de Storm$8"
  ${NSD_CB_AddString} $TempestProfileList "🛠️ Ninguno: crearé mi propio perfil"
  SendMessage $TempestProfileList ${CB_SETCURSEL} $TempestProfileIndex 0

  ${NSD_CreateLabel} 0 44u 100% 10u "Motores"
  Pop $0
  ${NSD_CreateCheckbox} 0 55u 100% 12u "⚙️ llama.cpp: incluido siempre"
  Pop $0
  ${NSD_Check} $0
  EnableWindow $0 0

  ${If} ${FileExists} "${TEMPEST_OLLAMA_EXE}"
    ${NSD_CreateCheckbox} 0 68u 100% 12u "🖼️ Ollama (análisis de imágenes): ya está instalado"
    Pop $TempestOllamaCheck
    ${NSD_Check} $TempestOllamaCheck
    EnableWindow $TempestOllamaCheck 0
  ${Else}
    ${NSD_CreateCheckbox} 0 68u 100% 12u "🖼️ Ollama: necesario para analizar imágenes"
    Pop $TempestOllamaCheck
    ${If} $TempestWantsOllama != "0"
      ${NSD_Check} $TempestOllamaCheck
    ${EndIf}
  ${EndIf}

  ${NSD_CreateCheckbox} 0 81u 100% 12u "🧪 LocalAI (avanzado, sin firma digital): abrir su descarga"
  Pop $TempestLocalAICheck
  ${If} $TempestWantsLocalAI == "1"
    ${NSD_Check} $TempestLocalAICheck
  ${EndIf}

  StrCpy $TempestCudaCheck ""
  ${If} $TempestVramMiB > 0
    ${IfNot} ${FileExists} "${TEMPEST_CUDA_ROOT}\v13.*"
    ${AndIfNot} ${FileExists} "${TEMPEST_CUDA_ROOT}\v12.*"
      ${NSD_CreateLabel} 0 98u 100% 18u "⚠️ Falta CUDA Toolkit. Sin él, el chat no usa CUDA y puede ir más lento."
      Pop $0
      ${NSD_CreateCheckbox} 0 118u 100% 12u "Abrir la descarga de CUDA Toolkit (varios GB)"
      Pop $TempestCudaCheck
      ${If} $TempestWantsCuda != "0"
        ${NSD_Check} $TempestCudaCheck
      ${EndIf}
    ${EndIf}
  ${Else}
    ${NSD_CreateLabel} 0 98u 100% 24u "⚠️ Si tienes tarjeta NVIDIA, instala primero su controlador y CUDA Toolkit."
    Pop $0
  ${EndIf}

  nsDialogs::Show
FunctionEnd

Function TempestEnginePageLeave
  SendMessage $TempestProfileList ${CB_GETCURSEL} 0 0 $TempestProfileIndex
  ${If} $TempestProfileIndex >= 2
    StrCpy $TempestProfile "desktop"
  ${Else}
    StrCpy $TempestProfile "laptop"
  ${EndIf}
  StrCpy $TempestNoProfile "false"
  ${If} $TempestProfileIndex == 4
    StrCpy $TempestNoProfile "true"
    StrCpy $TempestDownloadModel "false"
    StrCpy $TempestAsked "1"
  ${EndIf}

  StrCpy $TempestWantsOllama "0"
  ${NSD_GetState} $TempestOllamaCheck $0
  ${If} $0 == ${BST_CHECKED}
  ${AndIfNot} ${FileExists} "${TEMPEST_OLLAMA_EXE}"
    StrCpy $TempestWantsOllama "1"
  ${EndIf}

  StrCpy $TempestWantsLocalAI "0"
  ${NSD_GetState} $TempestLocalAICheck $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $TempestWantsLocalAI "1"
  ${EndIf}

  ${If} $TempestCudaCheck != ""
    StrCpy $TempestWantsCuda "0"
    ${NSD_GetState} $TempestCudaCheck $0
    ${If} $0 == ${BST_CHECKED}
      StrCpy $TempestWantsCuda "1"
    ${EndIf}
  ${EndIf}
FunctionEnd

; Ventana informativa de Ollama: solo si se marcó en la de motores.
Function OllamaPromptPageCreate
  !insertmacro TempestSkipOnUpdate
  ${If} $TempestMode == "client"
  ${OrIf} $TempestWantsOllama != "1"
    Abort
  ${EndIf}
  !insertmacro TempestHeader "Análisis de imágenes con IA Opcional" "Un componente externo, gratuito, que le suma a Tempest la capacidad de describir imágenes."

  nsDialogs::Create 1018
  Pop $TempestDialog
  ${If} $TempestDialog == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 60u "Tempest puede analizar imágenes mediante Ollama.$\r$\nOllama no es necesario para utilizar el resto de Tempest.$\r$\nSi no lo instalas, el análisis de imágenes permanecerá desactivado hasta que Ollama esté disponible.$\r$\nPuedes instalarlo ahora o hacerlo posteriormente. Tempest lo detectará automáticamente."
  Pop $0

  ; Etiqueta azul subrayada en vez de NSD_CreateLink, que sin ComCtl32 v6
  ; muestra el markup crudo.
  ${NSD_CreateLabel} 0 66u 100% 12u "🔗 Descargar Ollama"
  Pop $OllamaLinkCtrl
  CreateFont $OllamaLinkFont "MS Shell Dlg" "8" "400" /UNDERLINE
  SendMessage $OllamaLinkCtrl ${WM_SETFONT} $OllamaLinkFont 1
  SetCtlColors $OllamaLinkCtrl 0x0000FF transparent
  ${NSD_OnClick} $OllamaLinkCtrl OllamaLinkClick

  nsDialogs::Show
FunctionEnd

Function OllamaLinkClick
  Pop $0
  ExecShell "open" "https://ollama.com/download"
FunctionEnd

Function OllamaPromptPageLeave
FunctionEnd

Function TempestModelPageCreate
  !insertmacro TempestSkipOnUpdate
  ${If} $TempestMode == "client"
    Abort
  ${EndIf}
  ${If} $TempestNoProfile == "true"
    Abort
  ${EndIf}
  !insertmacro TempestHeader "Modelo recomendado" "Para chatear, Tempest necesita al menos un modelo."

  nsDialogs::Create 1018
  Pop $TempestDialog
  ${If} $TempestDialog == error
    Abort
  ${EndIf}

  ${If} $TempestProfile == "desktop"
    StrCpy $3 "4.6 GB"
  ${Else}
    StrCpy $3 "2 GB"
  ${EndIf}
  ${NSD_CreateCheckbox} 0 0 100% 12u "Descargar el modelo recomendado (unos $3)"
  Pop $TempestModelCheck
  ${NSD_Check} $TempestModelCheck

  ${NSD_CreateLabel} 0 20u 100% 36u "Se descarga al abrir Tempest por primera vez, mostrando el avance. Si prefieres usar tu propio modelo, desmarca la casilla y agrégalo desde Tempest."
  Pop $0
  ${NSD_CreateLabel} 0 62u 100% 24u "El modelo de voz (Whisper) y los componentes básicos se descargan igual."
  Pop $0

  nsDialogs::Show
FunctionEnd

Function TempestModelPageLeave
  ${NSD_GetState} $TempestModelCheck $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $TempestDownloadModel "true"
  ${Else}
    StrCpy $TempestDownloadModel "false"
  ${EndIf}
  StrCpy $TempestAsked "1"
FunctionEnd

; Se escribe al instalar y no al salir de la página: cancelar no deja nada.
!macro customInstall
  ${If} $TempestMode == "client"
    CreateDirectory "${TEMPEST_USER_DIR}"
    FileOpen $R5 "${TEMPEST_USER_DIR}\client.json" w
    FileWrite $R5 '{$\r$\n  "serverUrl": "$TempestServerUrl"$\r$\n}$\r$\n'
    FileClose $R5
  ${ElseIf} $TempestMode == "local"
    Delete "${TEMPEST_USER_DIR}\client.json"
    ; El instalador es por usuario: solo la regla del firewall pide elevación.
    ${If} $TempestFirewall == "1"
      ExecShell "runas" "$SYSDIR\cmd.exe" '/c netsh advfirewall firewall delete rule name="Tempest IA" & netsh advfirewall firewall add rule name="Tempest IA" dir=in action=allow protocol=TCP localport=3005 profile=private program="$INSTDIR\${APP_EXECUTABLE_FILENAME}"' SW_HIDE
    ${EndIf}
  ${EndIf}
  ${If} $TempestAsked == "1"
  ${AndIf} $TempestMode != "client"
    CreateDirectory "${TEMPEST_DATA_DIR}"
    FileOpen $R5 "${TEMPEST_DATA_DIR}\install-choice.json" w
    ${If} $TempestNoProfile == "true"
      FileWrite $R5 '{$\r$\n  "noProfile": true,$\r$\n  "downloadDefaultModel": false$\r$\n}$\r$\n'
    ${Else}
      FileWrite $R5 '{$\r$\n  "hardwareProfile": "$TempestProfile",$\r$\n  "noProfile": false,$\r$\n  "downloadDefaultModel": $TempestDownloadModel$\r$\n}$\r$\n'
    ${EndIf}
    FileClose $R5
    ${If} $TempestWantsLocalAI == "1"
      ExecShell "open" "https://github.com/mudler/LocalAI/releases"
    ${EndIf}
    ${If} $TempestWantsCuda == "1"
      ExecShell "open" "https://developer.nvidia.com/cuda-downloads?target_os=Windows&target_arch=x86_64"
    ${EndIf}
  ${EndIf}
!macroend

!endif ; BUILD_UNINSTALLER

; ─── Forzar "solo para mí" sin mostrar la página ni pedir admin ─────────────
; Hook oficial de electron-builder, verificado contra el código fuente real
; (templates/nsis/multiUserUi.nsh, función Pre de PAGE_INSTALL_MODE): si el
; macro "customInstallMode" existe, se inserta ANTES de decidir si mostrar la
; página, y si seteamos $isForceCurrentInstall="1" ahí adentro, la página se
; salta con Abort() y el instalador queda fijo en modo por-usuario — sin
; UAC, nunca. Esto es distinto de perMachine:true (que fuerza TODOS LOS
; USUARIOS y sí pide UAC siempre) — acá se logra lo pedido sin ese costo.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customInit
  !ifndef ONE_CLICK
    ${If} $hasPerMachineInstallation == "1"
      ReadRegStr $R0 HKLM "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
    ${ElseIf} $hasPerUserInstallation == "1"
      ReadRegStr $R0 HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
    ${EndIf}

    ${If} $R0 != ""
      StrCpy $TempestIsUpdate "1"
      ${VersionCompare} "$R0" "${VERSION}" $R1
      ${If} $R1 == "0"
        MessageBox MB_OK|MB_ICONINFORMATION "Tempest IA v${VERSION} ya está instalado. Se va a reinstalar." /SD IDOK
      ${ElseIf} $R1 == "2"
        MessageBox MB_OK|MB_ICONINFORMATION "Tenés instalada una versión anterior de Tempest IA (v$R0). Se va a actualizar a la v${VERSION}." /SD IDOK
      ${ElseIf} $R1 == "1"
        MessageBox MB_OK|MB_ICONEXCLAMATION "Tenés instalada una versión más nueva de Tempest IA (v$R0) que la de este instalador (v${VERSION}). Vas a instalar una versión más vieja." /SD IDOK
      ${EndIf}
    ${EndIf}
  !endif
!macroend
