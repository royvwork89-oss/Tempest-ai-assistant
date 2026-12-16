/**
 * Ensambla las capas del system prompt.
 * No lee disco, no valida rutas — solo une piezas.
 *
 * @param {Object} params
 * @param {string} params.globalPrompt
 * @param {string} params.projectPrompt
 * @param {string} params.modePrompt
 * @param {string} params.memoryBlock   — perfil + memoria del proyecto
 * @param {string} [params.languagePrompt] — va al final: es lo último que lee el modelo
 * @returns {string}
 */
function buildPrompt({ globalPrompt, projectPrompt, modePrompt, memoryBlock, contextBlock, languagePrompt }) {
  const layers = [globalPrompt];

  if (modePrompt)    layers.push(modePrompt);
  if (projectPrompt) layers.push(`INSTRUCCIONES DEL PROYECTO (tienen prioridad sobre las anteriores):\n${projectPrompt.trim()}`);
  if (memoryBlock)   layers.push(memoryBlock);
  if (contextBlock)  layers.push(contextBlock);
  if (languagePrompt) layers.push(languagePrompt);

  return layers
    .map(layer => layer.trim())
    .filter(Boolean)
    .join('\n\n');
}

module.exports = { buildPrompt };