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
    revision: '451f4fe16113bff5a5d2269ed5ad43b0592e9a14',
    dirName: 'sd15-config',
    files: [
      { name: 'feature_extractor/preprocessor_config.json', size: 342, gitSha1: '5294955ff7801083f720b34b55d0f1f51313c5c5' },
      { name: 'model_index.json', size: 541, gitSha1: 'daf7e2e2dfc64fb437a2b44525667111b00cb9fc' },
      { name: 'safety_checker/config.json', size: 4723, gitSha1: '5dbd88952e7e521aa665e5052e6db7def3641d03' },
      { name: 'scheduler/scheduler_config.json', size: 308, gitSha1: '82d05b0e688d7ea94675678646c427907419346e' },
      { name: 'text_encoder/config.json', size: 617, gitSha1: '4d3e873ab5086ad989f407abd50fdce66db8d657' },
      { name: 'tokenizer/merges.txt', size: 524619, gitSha1: '76e821f1b6f0a9709293c3b6b51ed90980b3166b' },
      { name: 'tokenizer/special_tokens_map.json', size: 472, gitSha1: '2c2130b544c0c5a72d5d00da071ba130a9800fb2' },
      { name: 'tokenizer/tokenizer_config.json', size: 806, gitSha1: '5ba7bf706515bc60487ad0e1816b4929b82542d6' },
      { name: 'tokenizer/vocab.json', size: 1059962, gitSha1: '469be27c5c010538f845f518c4f5e8574c78f7c8' },
      { name: 'unet/config.json', size: 743, gitSha1: '1a02ee8abc93e840ffbcb2d68b66ccbcb74b3ab3' },
      { name: 'vae/config.json', size: 547, gitSha1: '55d78924fee13e4220f24320127c5f16284e13b9' }
    ]
  },
  maxPixels: 1024 * 1024,
  idleSeconds: 300
};

function fileUrl(model, name) {
  return `https://huggingface.co/${model.repo}/resolve/${model.revision}/${name}`;
}

module.exports = { RELEASE, fileUrl };
