const { recognizeImage } = require('../ocr/ocr.service');
const { describeImage, isVisionAvailable, getVisionModel, getMissingVisionRequirement } = require('../vision.service');
const { computeBackgroundVariance, classifyImage } = require('../image.classifier');
const { fuseImageAnalysis } = require('../image.fusion');
const residency = require('../../engine/gpu.residency');
// ─── Extractor de imágenes — orquestador del pipeline ────────────────────────

/**
 * Orquesta el pipeline de análisis de una imagen adjunta. Encadena cada
 * etapa y le pasa a la siguiente el resultado COMPLETO de la anterior, sin
 * interpretar ni recortar sus campos — cada etapa es dueña de su propio
 * contrato (ver DECISIONS.md → "Pipeline de imágenes: etapas separadas,
 * fusión sin LLM"):
 *
 *   1. Clasificación de confianza/palabras/varianza → image.classifier.js
 *   2. OCR                                          → ocr.service.js
 *   3. Modelo de visión (si la categoría lo pide)    → vision.service.js
 *   4. Fusión determinista (sin LLM)                 → image.fusion.js
 *
 * Categorías (`image.classifier.js`):
 *   - 'document' → solo OCR, no se llama al modelo de visión.
 *   - 'hybrid'   → OCR + visión, fusionados por reglas.
 *   - 'visual'   → solo visión, el OCR no aportaba nada confiable.
 *
 * Antes la decisión de usar o no visión era binaria (solo confianza OCR) y
 * dejaba pasar imágenes sin analizar de verdad; y cuando sí usaba OCR+visión
 * juntos, la fusión pasaba por dentro del prompt del modelo (un `hint`
 * opaco, no inspeccionable). Ver DECISIONS.md para el detalle completo.
 *
 * Sigue el contrato estándar de extractores de attachment.service.js:
 * { name, type, content, truncated, original? }
 *
 * @param {object} file — objeto multer (diskStorage)
 * @returns {Promise<{ name, type, content, truncated, meta }>}
 */
// Qué decirle al usuario cuando la imagen no se pudo analizar.
//
// Primera versión: un texto largo con las instrucciones completas (ruta del
// panel, los tres pasos) metido acá, esperando que el modelo de chat lo
// repitiera. Mal enfoque, por dos razones que se vieron enseguida: este texto
// llega como CONTENIDO del adjunto y el modelo lo parafrasea antes de
// mostrarlo — un modelo de 3B resume y se come justo la parte accionable — y
// además un hipervínculo no sobrevive a esa paráfrasis de ninguna forma.
//
// Ahora la división es clara: acá queda una frase corta y honesta, lo único
// que el modelo necesita saber para no inventar una descripción; y el aviso
// completo (con el enlace de descarga de Ollama) lo dibuja el frontend como
// una tarjeta, sin que ningún modelo lo toque. La señal para eso es
// `visionUnavailable` en meta, que viaja hasta el frontend en el evento
// [DONE]. Ver DECISIONS.md.
const VISION_SETUP_HINT =
  'El análisis de imágenes no está disponible en esta instalación.';

const VISION_FAILED_HINT =
  'El análisis de imágenes está habilitado pero esta vez no pudo completarse.';

const VISION_DEFERRED_HINT =
  'El análisis visual se omitió para no sacar de la GPU al modelo de chat en uso; solo se hizo OCR.';

async function extractImage(file, question = '', language = 'es', { noVision = false } = {}) {
  const { originalname, mimetype, size, path: filePath } = file;
  const sizeKB = (size / 1024).toFixed(1);

  console.log(`[image.extractor] OCR iniciado: ${originalname}`);

  try {
    const [ocr, variance] = await Promise.all([
      recognizeImage(filePath),
      computeBackgroundVariance(filePath)
    ]);

    const classified = classifyImage({ confidence: ocr.confidence, wordCount: ocr.wordCount, variance });
    if (noVision && classified === 'visual') {
      return {
        name: originalname,
        type: 'image',
        content: `[Imagen: ${originalname} | sin describir: la carpeta está en «Solo texto» y no se le encontraron letras]`,
        truncated: false,
        meta: { confidence: ocr.confidence, wordCount: ocr.wordCount, category: classified, ocrAttempted: true, undescribed: true }
      };
    }
    const category = classified === 'hybrid' && (noVision || !getVisionModel()) ? 'document' : classified;
    console.log(
      `[image.extractor] OCR completo: ${originalname} | confianza: ${ocr.confidence}% | ` +
      `palabras: ${ocr.wordCount} | varianza: ${variance.toFixed(1)} | cached: ${ocr.cached} | categoría: ${category}`
    );

    let vision = null;
    let visionAttempted = false;
    let visionMissing = null;
    let visionError = null;
    let residencyNotice = null;

    if (category === 'hybrid' || category === 'visual') {
      const visionAvailable = await isVisionAvailable();
      if (visionAvailable) {
        visionAttempted = true;
        console.log(`[image.extractor] Categoría "${category}" — analizando con ${getVisionModel()}`);
        try {
          const slot = await residency.runVisionTask(() => describeImage(filePath, question, language));
          if (slot.ran) {
            vision = slot.result;
            if (!vision?.description) vision = null;
          } else {
            visionAttempted = false;
            residencyNotice = slot.notice;
            console.warn(`[image.extractor] Visión omitida (${slot.skipped}) — ${originalname}`);
          }
        } catch (vErr) {
          console.warn(`[image.extractor] Vision fallback falló: ${vErr.message}`);
          visionError = vErr.message;
          vision = null;
        }
      } else {
        // Cuál de los tres requisitos falta. El usuario no hace lo mismo en
        // cada caso (instalar Ollama / descargar archivos / apretar registrar),
        // así que un "no disponible" genérico lo dejaría igual de trabado.
        visionMissing = await getMissingVisionRequirement();
        console.warn(`[image.extractor] Visión no disponible (falta: ${visionMissing || 'desconocido'}) — ${originalname}`);
      }
    }

    // La categoría pedía visión (hybrid/visual) pero no hubo forma de
    // conseguirla (Ollama no disponible, o describeImage() falló/vacío) —
    // no hay nada real para fusionar. Mismo criterio que el resto del
    // pipeline: un placeholder honesto en vez de dejar que algo más adelante
    // le pida a un modelo que adivine sin datos (ver DECISIONS.md, bug del
    // fallback ciego al pipeline de texto).
    if ((category === 'hybrid' || category === 'visual') && !vision) {
      return {
        name: originalname,
        type: 'image',
        content:
          `[Imagen adjunta: ${originalname} | Tamaño: ${sizeKB} KB | Tipo: ${mimetype}]\n` +
          `[OCR procesado pero no se detectó texto legible con suficiente confianza (confianza: ${ocr.confidence}%). ` +
          `${residencyNotice ? VISION_DEFERRED_HINT : (visionAttempted ? VISION_FAILED_HINT : VISION_SETUP_HINT)} ` +
          `Mientras tanto, si querés, describí la imagen con tus palabras y te ayudo con eso.]`,
        truncated: false,
        error: residencyNotice ? 'la visión está ocupada; inténtalo de nuevo' : 'la imagen no tiene texto legible y no hubo análisis visual',
        meta: {
          confidence: ocr.confidence, wordCount: ocr.wordCount, variance, category, cached: ocr.cached,
          ocrAttempted: true, visionAttempted, residencyNotice,
          // La imagen NECESITABA visión y no la hubo (faltaba un requisito o
          // el intento falló): no se genera respuesta, para no inventar, y el
          // frontend muestra qué pasó.
          visionUnavailable: !residencyNotice,
          visionMissing: visionAttempted ? 'failed' : visionMissing,
          visionError
        }
      };
    }

    const { content: fusedContent, ocrTokens, ocrTokensOmitted } = fuseImageAnalysis({ category, ocr, vision });

    // ocrTokens/ocrTokensOmitted (solo en categoría 'hybrid') no se agregan
    // al content que ve el usuario — quedan en meta para log/depuración. Ver
    // nota en image.fusion.js: ese bloque se pensó como contexto para un
    // modelo, no como texto para mostrar tal cual en el chat.
    if (category === 'hybrid' && ocrTokens?.length) {
      console.log(
        `[image.extractor] OCR tokens (hybrid, no mostrados en chat): ${ocrTokens.join(', ')}` +
        `${ocrTokensOmitted > 0 ? ` (+${ocrTokensOmitted} omitidos)` : ''}`
      );
    }

    const header = category === 'document'
      ? `OCR confianza: ${ocr.confidence}%`
      : category === 'visual'
        ? `Análisis visual: ${vision.model}`
        : `Análisis visual: ${vision.model} (híbrido, fusión con OCR)`;

    return {
      name: originalname,
      type: 'image',
      content: `[Imagen adjunta: ${originalname} | Tamaño: ${sizeKB} KB | ${header}]\n\n${fusedContent}`,
      truncated: !!vision?.truncated,
      meta: {
        confidence: ocr.confidence, wordCount: ocr.wordCount, variance, category, cached: ocr.cached,
        ocrAttempted: true, visionUsed: !!vision, visionModel: vision?.model || null, truncated: !!vision?.truncated,
        visionEngine: vision?.engine || null, visionTimings: vision?.timings || null, visionTokens: vision?.tokens || null,
        visionVramPeakBytes: vision?.vramPeakBytes ?? null,
        ocrTokens: ocrTokens || null, ocrTokensOmitted: ocrTokensOmitted || 0
      }
    };

  } catch (err) {
    console.error(`[image.extractor] Error OCR: ${originalname}`, err.message);

    // BUG ENCONTRADO EN PRUEBAS: cuando OCR falla ACÁ (timeout u otro error),
    // el catch devolvía directo un placeholder de error, sin intentar visión
    // — aunque `describeImage()` no depende para nada de que el OCR haya
    // funcionado. Resultado real: un screenshot con OCR_TIMEOUT terminaba
    // sin NINGÚN análisis (ni texto ni descripción), contradiciendo el
    // diseño documentado ("hybrid y visual pasan siempre por
    // describeImage()" — ver DECISIONS.md) porque ese diseño asume que se
    // llega a clasificar, y un timeout de OCR aborta el pipeline ANTES de
    // clasificar (sin `ocr.confidence`/`wordCount` no hay cómo llamar a
    // `classifyImage()`). Sin datos de OCR no podemos elegir entre
    // 'document'/'hybrid'/'visual', pero eso no debería significar "sin
    // análisis" si hay visión disponible — mejor una descripción visual
    // sola que nada.
    let vision = null;
    let visionAttempted = false;
    let deferredNotice = null;
    try {
      if (!noVision && await isVisionAvailable()) {
        visionAttempted = true;
        console.log(`[image.extractor] OCR falló — intentando visión como último recurso: ${originalname}`);
        const slot = await residency.runVisionTask(() => describeImage(filePath, question, language));
        if (slot.ran) vision = slot.result;
        else { visionAttempted = false; deferredNotice = slot.notice; }
        if (!vision?.description) vision = null;
      }
    } catch (vErr) {
      console.warn(`[image.extractor] Vision fallback (tras error de OCR) también falló: ${vErr.message}`);
      vision = null;
    }

    if (vision) {
      return {
        name: originalname,
        type: 'image',
        content:
          `[Imagen adjunta: ${originalname} | Tamaño: ${sizeKB} KB | Análisis visual: ${vision.model} ` +
          `(OCR no disponible: ${err.message})]\n\n${vision.description}`,
        truncated: !!vision.truncated,
        meta: {
          ocrAttempted: true, error: err.message,
          visionAttempted, visionUsed: true, visionModel: vision.model, truncated: !!vision.truncated,
          visionTokens: vision.tokens || null
        }
      };
    }

    // Ni OCR ni visión — mismo placeholder honesto de siempre, pero ahora
    // indicando si visión se llegó a intentar o directamente no estaba
    // disponible (mismo criterio que el resto del pipeline).
    return {
      name: originalname,
      type: 'image',
      content:
        `[Imagen adjunta: ${originalname} | Tamaño: ${sizeKB} KB | Tipo: ${mimetype}]\n` +
        `[Error al procesar OCR: ${err.message}. ` +
        `${deferredNotice ? VISION_DEFERRED_HINT : (visionAttempted ? VISION_FAILED_HINT : VISION_SETUP_HINT)} ` +
        `Mientras tanto, si querés, describí la imagen con tus palabras y te ayudo con eso.]`,
      truncated: false,
      error: `no se pudo leer la imagen: ${err.message}`,
      meta: {
        ocrAttempted: true, error: err.message, visionAttempted, residencyNotice: deferredNotice,
        visionUnavailable: !deferredNotice,
        visionMissing: visionAttempted ? 'failed' : await getMissingVisionRequirement().catch(() => null)
      }
    };
  }
}

module.exports = { extractImage };
