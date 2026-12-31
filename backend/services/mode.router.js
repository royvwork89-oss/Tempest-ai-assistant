const { codeIntent, hasCodeVerb } = require('./model.router/function.registry');

const CODE_EXTENSIONS = new Set([
    'js', 'ts', 'jsx', 'tsx', 'py', 'java', 'c', 'cpp', 'h', 'cs',
    'php', 'rb', 'go', 'rs', 'sh', 'bash', 'sql', 'json', 'yaml',
    'yml', 'toml', 'env', 'ini', 'xml', 'html', 'css', 'scss', 'md'
]);

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tiff', 'tif']);

const EXPLAIN_TRIGGERS = [
    'explicame', 'explica', 'que es', 'que son', 'como funciona',
    'como funcionan', 'cuentame', 'describeme', 'describe',
    'en que consiste', 'para que sirve', 'para que sirven',
    'que significa', 'defineme', 'define ', 'por que', 'diferencia entre',
    'concepto', 'teoria', 'que hace', 'como se usa', 'como se usan'
];

const CODER_STRICT_TRIGGERS = [
    'implementa', 'implementame', 'crea', 'genera', 'haz ', 'dame el codigo',
    'dame los archivos', 'escribe', 'construye', 'desarrolla', 'programa',
    'refactoriza', 'optimiza', 'depura', 'simplifica', 'corrige', 'arregla', 'agrega', 'añade', 'modifica',
    'actualiza', 'endpoint', 'ruta ', 'función', 'funcion', 'clase ',
    'componente', 'archivo ', 'archivos '
];

const PATCH_TRIGGERS = [
    'solo el cambio', 'solo los cambios', 'en formato patch', 'en formato diff',
    'dame el diff', 'dame el patch', 'patch de', 'diff de',
    'sin repetir el archivo', 'sin reescribir', 'cambio puntual',
    'cambio quirurgico', 'cambio quirúrgico', 'edita solo', 'modifica solo',
    'generame un dif', 'generame un diff', 'dame un diff', 'dame un dif',
    'genera un diff', 'genera un dif', 'hazme un diff', 'hazme un dif'
];

// Red de respaldo de PATCH_TRIGGERS (v3.0.3, ver DECISIONS.md): en vez de
// exigir una de las frases exactas de arriba, dispara patch mode si el
// mensaje combina un verbo de intención (PATCH_VERBS) CON una palabra
// clave de patch/diff (PATCH_KEYWORDS), en cualquier parte del mensaje —
// no hace falta que estén pegadas. Cubre fraseo natural no anticipado
// (ej. "aplicá un patch a X que...") sin depender de las 22 frases curadas.
const PATCH_VERBS = [
    'aplica', 'aplicame', 'haz', 'hazme', 'genera', 'generame',
    'dame', 'quiero', 'necesito'
];

const PATCH_KEYWORDS = ['patch', 'parche', 'diff', 'dif'];

const READ_TRIGGERS = [
    'resume', 'resumen', 'analiza', 'analisis', 'que dice', 'que contiene',
    'lee ', 'leer', 'revisa', 'revision', 'extrae', 'extraccion',
    'traduce', 'traduccion', 'interpreta'
];

// Verbos de modificación de archivo existente (sin frase mágica de patch).
// Subconjunto de CODER_STRICT_TRIGGERS — acá importa la intención de EDITAR
// algo que ya existe, no de crear código nuevo.
const MODIFY_VERBS = [
    'corrige', 'corrigeme', 'corrigele', 'arregla', 'arreglame', 'arreglale',
    'modifica', 'modificame', 'modificale', 'actualiza', 'actualizame', 'actualizale',
    'soluciona', 'solucioname', 'solucionale', 'repara', 'reparame', 'reparale',
    'cambia', 'cambiame', 'cambiale', 'quita', 'quitame', 'quitale',
    'elimina', 'eliminame', 'eliminale', 'borra', 'borrame', 'borrale',
    'reemplaza', 'reemplazame', 'reemplazale'
];

// Verbos que pueden pedir código nuevo (un archivo nuevo) o editar uno
// existente. Solo activan patch si el archivo nombrado está en el snapshot
// del proyecto (namesProjectFile).
const ADD_VERBS = [
    'agrega', 'agregame', 'agregale', 'añade', 'añademe', 'añadele',
    'inserta', 'insertame', 'insertale'
];

// Detecta mención de un archivo existente por nombre + extensión de código
// (ej. "archivo.js", "utils.py"). Reusa el mismo criterio de extensión que
// CODE_EXTENSIONS, en forma de regex para buscarlo dentro del texto libre.
const FILE_MENTION_REGEX = /\b[\w-]+\.(js|ts|jsx|tsx|py|java|c|cpp|h|cs|php|rb|go|rs|sh|bash|sql|json|yaml|yml|toml|html|css|scss)\b/;

function normalize(text) {
    return String(text || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
}

const DEFAULT_MESSAGE = 'analiza los archivos adjuntos.';

const isAttachmentOnly = (text) => ['', DEFAULT_MESSAGE].includes(normalize(text));

function isCodeFile(filename) {
    const ext = String(filename || '').split('.').pop().toLowerCase();
    return CODE_EXTENSIONS.has(ext);
}

function isImageFile(filename) {
    const ext = String(filename || '').split('.').pop().toLowerCase();
    return IMAGE_EXTENSIONS.has(ext);
}

// BUG REAL, encontrado en pruebas de v3.0.0 (ver ROADMAP.md → "Router de
// modos"): `text.includes(t)` matchea por substring plano, sin límite de
// palabra. El trigger 'crea' (pensado para "crea un componente") también
// matcheaba "crear", "increíble", "recrea" — reproducido en vivo con "puedes
// crear un documento... de la segunda guerra mundial", que cayó en modo
// código por la palabra "crear" y cargó el modelo equivocado para responder
// una pregunta de historia.
//
// Fix: cada lista de triggers se compila UNA VEZ a una regex con `\b` (límite
// de palabra) en los dos extremos, en vez de comparar substring en cada
// llamada. `\s+` entre palabras de una frase tolera espacios múltiples/
// distintos sin ser tan laxo como substring plano.
//
// De paso, mismo arreglo resuelve un segundo bug menor: varios triggers están
// escritos con tilde en el código fuente ('añade', 'función', 'quirúrgico')
// pero se comparaban contra `text`, que ya pasó por `normalize()` (sin
// tildes) — esos triggers nunca podían matchear. Acá se normalizan los
// triggers con la misma función antes de armar la regex, así los dos lados
// de la comparación quedan en el mismo formato.
//
// Los espacios finales que ya tenía la lista ('lee ', 'ruta ', 'clase ',
// 'archivo ', 'haz ', 'define ') eran un intento manual de exigir límite de
// palabra por el lado derecho — ya no hacen falta, `\b` lo cubre solo; se
// recortan al compilar para no armar una regex con un espacio colgando.
function _escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function _buildTriggerRegex(triggers) {
    const parts = triggers
        .map(t => normalize(t).trim())
        .filter(Boolean)
        .map(t => _escapeRegex(t).replace(/ /g, '\\s+'));
    if (parts.length === 0) return /(?!)/; // no matchea nunca — lista vacía
    return new RegExp(`\\b(?:${parts.join('|')})\\b`);
}

const EXPLAIN_TRIGGERS_RE      = _buildTriggerRegex(EXPLAIN_TRIGGERS);
const CODER_STRICT_TRIGGERS_RE = _buildTriggerRegex(CODER_STRICT_TRIGGERS);
const PATCH_TRIGGERS_RE        = _buildTriggerRegex(PATCH_TRIGGERS);
const PATCH_VERBS_RE           = _buildTriggerRegex(PATCH_VERBS);
const PATCH_KEYWORDS_RE        = _buildTriggerRegex(PATCH_KEYWORDS);
const READ_TRIGGERS_RE         = _buildTriggerRegex(READ_TRIGGERS);
const MODIFY_VERBS_RE          = _buildTriggerRegex(MODIFY_VERBS);
const ADD_VERBS_RE             = _buildTriggerRegex(ADD_VERBS);

function hasPatchTrigger(text) {
    if (PATCH_TRIGGERS_RE.test(text)) return true;
    // Verbo + palabra clave, en cualquier parte del mensaje — excluye
    // triggers de explicación para no confundir "¿qué es un patch?" con
    // un pedido real (mismo criterio que la excepción de la línea ~188).
    return PATCH_VERBS_RE.test(text) && PATCH_KEYWORDS_RE.test(text) && !hasExplainTrigger(text);
}

function hasStrictCodeTrigger(text) {
    return CODER_STRICT_TRIGGERS_RE.test(text);
}

function hasExplainTrigger(text) {
    return EXPLAIN_TRIGGERS_RE.test(text);
}

function hasReadTrigger(text) {
    return READ_TRIGGERS_RE.test(text);
}

function hasModifyVerb(text) {
    return MODIFY_VERBS_RE.test(text);
}

function hasAddVerb(text) {
    return ADD_VERBS_RE.test(text);
}

function mentionsExistingFile(text) {
    return FILE_MENTION_REGEX.test(text);
}

/**
 * Detecta el modo de respuesta según el mensaje y los archivos adjuntos.
 * @param {Object} params
 * @param {string} params.rawMessage
 * @param {Array}  params.files        — array de objetos multer (req.files)
 * @param {string} params.configMode   — override manual desde el frontend
 * @param {boolean} params.hasProjectContext — true si el proyecto tiene snapshot o
 *        carpeta vinculada habilitados (hay contenido real para armar un patch)
 * @param {boolean} params.hasSemanticPatchMatch — true si chat.controller.js ya
 *        resolvió (vía resolvePatchIntent, embeddings) que el mensaje se relaciona
 *        con contenido real del snapshot por encima del umbral de confianza —
 *        "modo Proyecto": no hace falta verbo ni nombre de archivo explícito.
 * @param {boolean} params.namesProjectFile — true si chat.controller.js comprobó
 *        que el mensaje nombra un archivo que existe en el snapshot del proyecto.
 *        Sin este dato, los verbos de ADD_VERBS no activan patch.
 * @returns {{ mode: 'coder'|'explain'|'general', variant: 'strict'|'hybrid'|null, reason: string }}
 */
function detectMode({ rawMessage = '', files = [], configMode = null, hasProjectContext = false, hasSemanticPatchMatch = false, namesProjectFile = false, documentProject = false, codeProject = false, recentCode = false } = {}) {

    // 1. Override manual del frontend
    if (configMode && ['coder', 'explain', 'general', 'coder/patch'].includes(configMode)) {
        if (configMode === 'coder/patch') {
            return { mode: 'coder', variant: 'patch', reason: 'override manual patch' };
        }
        return { mode: configMode, variant: configMode === 'coder' ? 'strict' : null, reason: 'override manual' };
    }

    const text = normalize(rawMessage);
    const hasFiles = files.length > 0;

    // 1b. Patch trigger — prioridad sobre strict
    if (hasPatchTrigger(text)
        || (/\bparche(?:a|ar|ame|alo|ala)\b/.test(text) && (hasProjectContext || codeIntent(rawMessage) === 'code'))) {
        return { mode: 'coder', variant: 'patch', reason: 'patch trigger explícito' };
    }

    // 1c. Modo Proyecto — intención de edición detectada por relevancia
    // semántica del snapshot (sin verbo ni nombre de archivo explícito). Esto
    // es lo que permite pedidos puramente funcionales como "quiero que el
    // botón Copiar también copie el Markdown". Si chat.controller.js no
    // encontró relación semántica clara, este flag viene en false y el
    // mensaje sigue el flujo normal — nunca fuerza patch a ciegas.
    //
    // Excepción — hasExplainTrigger(text): el score semántico mide "el
    // mensaje está relacionado con este archivo", no "el usuario quiere
    // EDITAR este archivo". Una pregunta como "¿qué hace la función
    // checkEdad?" da score alto contra edad.middleware.js por el simple
    // hecho de preguntar sobre esa función — sin esta excepción, cualquier
    // pregunta específica sobre código real del proyecto termina forzando
    // Patch Mode. Encontrado en pruebas de v3.0.0 (ver DECISIONS.md). Si el
    // mensaje además matchea un trigger de explicación explícito, se
    // prioriza esa lectura y se deja caer al flujo normal (más abajo ya
    // existe el chequeo de EXPLAIN_TRIGGERS que lo va a rutear a `explain`).
    if (hasSemanticPatchMatch && !hasExplainTrigger(text)) {
        return { mode: 'coder', variant: 'patch', reason: 'intención de edición detectada por relevancia semántica del snapshot' };
    }

    // 1d. Edición implícita de archivo existente por texto — sin frase mágica
    // ni embeddings, solo verbo de modificación + nombre de archivo mencionado.
    // Queda como red de respaldo cuando el proyecto todavía no tiene
    // embeddings generados (snapshot recién creado, en background).
    if (hasProjectContext && hasModifyVerb(text) && mentionsExistingFile(text)) {
        return { mode: 'coder', variant: 'patch', reason: 'edición de archivo existente detectada automáticamente (texto)' };
    }

    if (hasProjectContext && namesProjectFile && hasAddVerb(text)) {
        return { mode: 'coder', variant: 'patch', reason: 'agregado a archivo existente del proyecto detectado automáticamente (texto)' };
    }

    const hasText = text.length > 0 && text !== DEFAULT_MESSAGE;
    const codeFiles  = hasFiles ? files.filter(f => isCodeFile(f.originalname))  : [];
    const imageFiles = hasFiles ? files.filter(f => isImageFile(f.originalname)) : [];
    const hasCodeFiles  = codeFiles.length > 0;
    const hasImageFiles = imageFiles.length > 0;
    const avoidCode = documentProject && !hasProjectContext && !hasCodeFiles;
    const intent = codeIntent(rawMessage);
    const codeContext = hasProjectContext || codeProject || hasCodeFiles || (recentCode && intent !== 'prose');
    const technical = codeContext || intent === 'code';
    const wantsCode = !avoidCode && technical
        && (hasStrictCodeTrigger(text) || (!codeContext && hasCodeVerb(rawMessage)));
    // «cuéntame» solo pide Explicación si el tema es técnico
    const wantsExplain = hasExplainTrigger(text)
        && (technical || (intent !== 'prose' && hasExplainTrigger(text.replace(/\bcuentame\b/g, ' '))));

    // 1e. Solo imágenes (sin texto o sin código) — modo visual
    if (hasImageFiles && !hasCodeFiles) {
        return { mode: 'visual', variant: null, reason: 'adjunto de imagen sin código' };
    }

    // 2. Sin texto + adjuntos
    if (!hasText && hasFiles) {
        if (hasCodeFiles) {
            return { mode: 'coder', variant: 'strict', reason: 'adjunto de código sin texto' };
        }
        return { mode: 'explain', variant: null, reason: 'adjunto no-código sin texto' };
    }

    // 3. Adjuntos + verbo técnico
    if (hasFiles && wantsCode) {
        return { mode: 'coder', variant: 'strict', reason: 'adjunto + verbo técnico' };
    }

    // 4. Adjuntos + verbo de lectura
    if (hasFiles && hasReadTrigger(text)) {
        return { mode: 'explain', variant: null, reason: 'adjunto + verbo de lectura' };
    }

    // 5. Trigger mixto: código explícito + explicación
    if (wantsCode && wantsExplain) {
        return { mode: 'coder', variant: 'hybrid', reason: 'trigger mixto: explicación + código explícito' };
    }

    // 6. Explicación fuerte + tecnología mencionada (sin código explícito)
    if (wantsExplain) {
        return { mode: 'explain', variant: null, reason: 'trigger de explicación' };
    }

    // 7. Solo código
    if (wantsCode) {
        return { mode: 'coder', variant: 'strict', reason: 'trigger de código' };
    }

    // 8. Default
    return { mode: 'general', variant: null, reason: 'default' };
}

module.exports = { detectMode, isAttachmentOnly };