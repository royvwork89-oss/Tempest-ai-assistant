const { execFile } = require('child_process');

const PROBE = 'ñ';
const CP1252_HIGH = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ';

const converters = {
  utf8: text => text,
  cp1252: text => Array.from(
    Buffer.from(text, 'utf8'),
    byte => (byte >= 0x80 && byte < 0xA0 ? CP1252_HIGH[byte - 0x80] : String.fromCharCode(byte))
  ).join(''),
  plain: text => text.normalize('NFD').replace(/[^\x20-\x7E]/g, '')
};

let detected = null;

function detectEncoding(binary) {
  return new Promise(resolve => {
    execFile(binary, [`--${PROBE}`], { encoding: 'buffer' }, (_error, stdout, stderr) => {
      const output = Buffer.concat([stderr || Buffer.alloc(0), stdout || Buffer.alloc(0)]);

      if (output.includes(Buffer.from(`--${PROBE}`, 'utf8'))) resolve('utf8');
      else if (output.includes(Buffer.from(`--${PROBE}`, 'latin1'))) resolve('cp1252');
      else resolve('plain');
    });
  });
}

async function toWhisperArgument(binary, text) {
  detected ??= detectEncoding(binary);
  const encoding = await detected;
  if (encoding === 'plain') detected = null;

  return converters[encoding](text);
}

module.exports = {
  converters,
  toWhisperArgument
};
