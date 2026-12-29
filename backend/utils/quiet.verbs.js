'use strict';

const QUIET = new Set(['toca', 'arranca', 'comienza', 'empieza', 'termina', 'dura', 'duran', 'tiempo']);
const KEEP = new Set(['firmo', 'cuesta', 'deposito']);
const VERB_END = /(?:a|e|an|en|ar|er|ir|o|ado|ada|ido|ida|ando|iendo|aron|ieron)$/;
const VERB_FORM = /(?:[aei]|[ae]n|[aei]r|[áé]|ó|aba|aban|ía|ían|ado|ido|ando|iendo|aron|ieron|[aei]rá|[aei]rán)$/;
const STEM = 5;

const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function dropQuietVerbs(words, sources) {
  const stems = new Set((plain(sources).match(/\p{L}+/gu) || []).filter((w) => w.length >= STEM).map((w) => w.slice(0, STEM)));
  return words.filter((word) => {
    const bare = plain(word);
    if (KEEP.has(bare)) return true;
    if (QUIET.has(bare)) return false;
    return !(bare.length > STEM && VERB_END.test(bare) && VERB_FORM.test(word) && stems.has(bare.slice(0, STEM)));
  });
}

module.exports = { dropQuietVerbs };
