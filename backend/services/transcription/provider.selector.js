const settings = require('../settings.service');

function getTranscriptionProvider() {
  if (settings.getTranscriptionProviderId() === 'nemo') return require('./provider.nemo');
  return require('./provider.whisper');
}

module.exports = { getTranscriptionProvider };
