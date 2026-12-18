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
  videoConfig: {
    repo: 'Wan-AI/Wan2.1-T2V-1.3B-Diffusers',
    revision: '0fad780a534b6463e45facd96134c9f345acfa5b',
    dirName: 'wan21-config',
    files: [
      { name: 'model_index.json', size: 400, sha256: 'b8b28e022329acf975e027579a1d2dc3de44dba28f4c909b98a880fbf5b0de7d' },
      { name: 'scheduler/scheduler_config.json', size: 751, sha256: '3fed2abbd9bbc301a74db01947198057ec5049808910dccab320925bf27bea6e' },
      { name: 'text_encoder/config.json', size: 854, sha256: '4087b6192155a4643f6d29fd326c4610103130674011ef4d0a53f8bce5de967d' },
      { name: 'tokenizer/special_tokens_map.json', size: 7079, sha256: '456b58fd240a06c743a7c2cf8008bec501240d68ebd1fc4018ea569505fea270' },
      { name: 'tokenizer/spiece.model', size: 4548313, sha256: 'e3909a67b780650b35cf529ac782ad2b6b26e6d1f849d3fbb6a872905f452458' },
      { name: 'tokenizer/tokenizer.json', size: 16837459, sha256: '20a46ac256746594ed7e1e3ef733b83fbc5a6f0922aa7480eda961743de080ef' },
      { name: 'tokenizer/tokenizer_config.json', size: 61758, sha256: '1d8d2a216bf8e70ac15b7ddcea566c4dd0433c024b39a58ca5e4c66bd78defbd' },
      { name: 'transformer/config.json', size: 465, sha256: '0b093fa072e9ff28763febe9b964ee582f566733a6d6709deb9dfba1bde16b81' },
      { name: 'vae/config.json', size: 724, sha256: 'f0c1cc1d7decb5badc384f54691746a27a9aeff49f7ebca974e583389342d527' }
    ]
  },
  maxPixels: 1024 * 1024,
  idleSeconds: 300
};

function fileUrl(model, name) {
  return `https://huggingface.co/${model.repo}/resolve/${model.revision}/${name}`;
}

module.exports = { RELEASE, fileUrl };
