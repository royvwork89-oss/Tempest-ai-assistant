'use strict';

const VERSION = '5.2.0';
const EXE_NAME = `local-ai-v${VERSION}-windows-amd64.exe`;
const BACKEND_IMAGE = 'quay.io/go-skynet/local-ai-backends';
const BACKEND_TAG = `v${VERSION}-windows-amd64-llama-cpp`;

const RELEASE = {
  version: VERSION,
  license: { name: 'MIT', url: 'https://github.com/mudler/LocalAI/blob/master/LICENSE' },
  exe: {
    name: EXE_NAME,
    url: `https://github.com/mudler/LocalAI/releases/download/v${VERSION}/${EXE_NAME}`,
    size: 224007680,
    sha256: '8c14e00c7b1f638313d050210eb299678c2498f50a9f7fa2a556fdce84327790'
  },
  backend: {
    url: 'https://quay.io/v2/go-skynet/local-ai-backends/blobs/sha256:61b946fc0b07977609471d0c1c3ea382c0bbd090a04d5cacd53246335a1f9cfd',
    size: 80258261,
    sha256: '61b946fc0b07977609471d0c1c3ea382c0bbd090a04d5cacd53246335a1f9cfd',
    uri: `${BACKEND_IMAGE}:${BACKEND_TAG}`,
    digest: 'sha256:82fb0d5a780b54288445784b68731f541430b5e9994faf11013fe7ea7924ee24',
    dirName: 'windows-llama-cpp',
    binary: 'llama-cpp-cpu-all.exe'
  }
};

module.exports = { RELEASE };
