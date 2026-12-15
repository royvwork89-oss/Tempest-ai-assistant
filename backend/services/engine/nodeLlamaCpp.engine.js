'use strict';

const fs = require('fs');
const path = require('path');
const llamaProvider = require('../localai/llama.provider');
const { assertEngine } = require('./engine.interface');

function describe() {
  let version = null;
  try {
    const pkgPath = path.join(__dirname, '../../node_modules/node-llama-cpp/package.json');
    version = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version;
  } catch { /* sin versión */ }
  return { id: 'node-llama-cpp', version };
}

async function detectHardware() {
  let llama;
  try {
    llama = await llamaProvider.ensureLlama();
  } catch (err) {
    return { gpu: false, backend: null, deviceNames: [], vramTotal: null, vramFree: null, error: err.message };
  }

  const backend = llama.gpu || null;
  if (!backend) {
    return { gpu: false, backend: null, deviceNames: [], vramTotal: null, vramFree: null };
  }

  const [vram, deviceNames] = await Promise.all([
    llama.getVramState().catch(() => null),
    llama.getGpuDeviceNames().catch(() => [])
  ]);

  return {
    gpu: true,
    backend,
    deviceNames,
    vramTotal: vram ? vram.total : null,
    vramFree: vram ? vram.free : null
  };
}

async function _insights(modelPath) {
  const llama = await llamaProvider.ensureLlama();
  const { readGgufFileInfo, GgufInsights } = await import('node-llama-cpp');
  const info = await readGgufFileInfo(modelPath);
  const insights = await GgufInsights.from(info, llama);
  return { info, insights };
}

async function inspectModel(modelPath) {
  const { info, insights } = await _insights(modelPath);
  const general = (info.metadata && info.metadata.general) || {};
  const trainContextSize = insights.trainContextSize || null;
  return {
    architecture: general.architecture || null,
    name: general.name || null,
    sizeLabel: general.size_label || null,
    trainContextSize,
    totalLayers: insights.totalLayers,
    hasChatTemplate: Boolean(info.metadata && info.metadata.tokenizer && info.metadata.tokenizer.chat_template),
    fileBytes: fs.statSync(modelPath).size,
    suggested: { contextSize: Math.min(trainContextSize || 8192, 8192), gpuLayers: 99 }
  };
}

async function estimate({ modelPath, gpuLayers = 99, contextSize = 4096 }) {
  const { insights } = await _insights(modelPath);
  const layers = Math.min(gpuLayers, insights.totalLayers);
  const model = insights.estimateModelResourceRequirements({ gpuLayers: layers });
  const context = insights.estimateContextResourceRequirements({ contextSize, modelGpuLayers: layers });
  return {
    gpuVramBytes: model.gpuVram + context.gpuVram,
    cpuRamBytes: model.cpuRam + context.cpuRam,
    totalLayers: insights.totalLayers
  };
}

async function load(modelPath, opts = {}) {
  if (!llamaProvider.getLlama()) {
    await llamaProvider.init(modelPath, opts.gpuLayers ?? 99);
    const { status, error } = llamaProvider.getStatus();
    if (status === 'error') throw new Error(error || 'No se pudo cargar el modelo');
    return;
  }
  await llamaProvider.switchModel(modelPath, opts.gpuLayers ?? 99);
}

module.exports = assertEngine({
  id: 'node-llama-cpp',
  describe,
  detectHardware,
  inspectModel,
  estimate,
  load,
  unload: llamaProvider.unload,
  getStatus: llamaProvider.getStatus,
  getLoadedModelInfo: llamaProvider.getLoadedModelInfo,
  generate: llamaProvider.generate,
  stream: llamaProvider.stream,
  countTokens: llamaProvider.countTokens
});
