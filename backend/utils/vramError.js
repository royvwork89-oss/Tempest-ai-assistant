const VRAM_ERROR_MESSAGE = 'No hay suficiente memoria de video libre para responder. Cierra otros programas que usen la GPU y vuelve a intentarlo.';

function isVramError(error) {
  return !!error && (error.name === 'InsufficientMemoryError' ||
    /too large for the available VRAM|not enough VRAM|failed to create context/i.test(error.message || ''));
}

module.exports = { isVramError, VRAM_ERROR_MESSAGE };
