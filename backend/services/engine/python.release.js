'use strict';

const REVISION = '89644892e4d85e24eaac8bacfd4f463576704203';
const REPO = 'Qwen/Qwen3-VL-2B-Instruct';

const RELEASE = {
  python: { minMinor: 12, maxMinor: 14, testedMinor: 14 },
  torchIndex: 'https://download.pytorch.org/whl/cu130',
  pypiIndex: 'https://pypi.org/simple',
  requirements: { torch: 'requirements-torch.txt', packages: 'requirements.txt' },
  estimatedBytes: { torch: 2010000000, packages: 90000000 },
  requiredFreeBytes: 14 * 1024 * 1024 * 1024,
  model: {
    repo: REPO,
    revision: REVISION,
    dirName: `Qwen3-VL-2B-Instruct-${REVISION.slice(0, 12)}`,
    license: { name: 'Apache-2.0', url: `https://huggingface.co/${REPO}` },
    files: [
      { name: 'chat_template.json', size: 5502, gitSha1: 'e49e75bdda104c8de941eb20e0b3765184fb27bc' },
      { name: 'config.json', size: 1505, gitSha1: '0cd8c646eb55794594b14fefcd1d3acea5cc000f' },
      { name: 'generation_config.json', size: 269, gitSha1: '7bb37933d2d86e4ceaabcc6540be989658f238e9' },
      { name: 'merges.txt', size: 1671839, gitSha1: '20024bfe7c83998e9aeaf98a0cd6a2ce6306c2f0' },
      { name: 'preprocessor_config.json', size: 390, gitSha1: '2ea84a437d448ff71b08df68fdd949d5cc4ebb64' },
      { name: 'tokenizer.json', size: 7032403, gitSha1: 'c6cc1014128b19d1fc46b1d30a23e3b1d35db421' },
      { name: 'tokenizer_config.json', size: 10868, gitSha1: 'd3d3763207692c78780f4bf42d4dadf49a5c8012' },
      { name: 'video_preprocessor_config.json', size: 385, gitSha1: '3ba673a5ad7d4d13f54155ecd38b2a94a6dac8fe' },
      { name: 'vocab.json', size: 2776833, gitSha1: '4783fe10ac3adce15ac8f358ef5462739852c569' },
      { name: 'model.safetensors', size: 4255140312, sha256: '7de1838c87a5349b016c26a1c3f7d2bc400a3d485f95ef39a7059ffd734977a0' }
    ]
  },
  imageConfig: {
    repo: 'stable-diffusion-v1-5/stable-diffusion-v1-5',
    revision: null,
    dirName: 'sd15-config',
    files: []
  },
  maxPixels: 1024 * 1024,
  idleSeconds: 300
};

function fileUrl(model, name) {
  return `https://huggingface.co/${model.repo}/resolve/${model.revision}/${name}`;
}

module.exports = { RELEASE, fileUrl };
