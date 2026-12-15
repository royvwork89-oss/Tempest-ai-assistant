const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { createTranscriptionDelivery } = require('../../shell/transcription.delivery');

async function setup(pickDestination) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'delivery-'));
  const sourceDir = path.join(root, 'source');
  const targetDir = path.join(root, 'target');
  await fsp.mkdir(sourceDir);
  await fsp.mkdir(targetDir);

  const delivery = createTranscriptionDelivery({
    getDefaultDir: () => targetDir,
    getSourceDir: () => sourceDir,
    showSaveDialog: async options => ({ canceled: false, filePath: pickDestination(options, targetDir) }),
    showItemInFolder: () => {}
  });

  const createSource = async () => {
    const sourcePath = path.join(sourceDir, 'generado.txt');
    await fsp.writeFile(sourcePath, 'nuevo');
    return sourcePath;
  };

  return { root, targetDir, delivery, createSource, clean: () => fsp.rm(root, { recursive: true, force: true }) };
}

test('copia al destino sugerido y borra el origen', async () => {
  const context = await setup(options => options.defaultPath);

  try {
    const chosen = await context.delivery.choose({ originalName: 'Muestra.mp3', format: 'txt' });
    const sourcePath = await context.createSource();
    const saved = await context.delivery.save({ ticket: chosen.ticket, sourcePath });

    assert.strictEqual(path.basename(saved.path), 'Muestra-transcript.txt');
    assert.strictEqual(fs.existsSync(sourcePath), false);
  } finally {
    await context.clean();
  }
});

test('no sobrescribe un archivo que apareció después de elegir', async () => {
  const context = await setup(options => options.defaultPath);

  try {
    const chosen = await context.delivery.choose({ originalName: 'Muestra.mp3', format: 'txt' });
    await fsp.writeFile(chosen.destination, 'previo');
    const saved = await context.delivery.save({ ticket: chosen.ticket, sourcePath: await context.createSource() });

    assert.strictEqual(path.basename(saved.path), 'Muestra-transcript-2.txt');
    assert.strictEqual(await fsp.readFile(chosen.destination, 'utf8'), 'previo');
  } finally {
    await context.clean();
  }
});

test('reemplaza solo si el archivo ya existía al confirmarlo', async () => {
  const context = await setup((options, targetDir) => path.join(targetDir, 'elegido.txt'));

  try {
    await fsp.writeFile(path.join(context.targetDir, 'elegido.txt'), 'previo');
    const chosen = await context.delivery.choose({ originalName: 'Muestra.mp3', format: 'txt' });
    const saved = await context.delivery.save({ ticket: chosen.ticket, sourcePath: await context.createSource() });

    assert.strictEqual(await fsp.readFile(saved.path, 'utf8'), 'nuevo');
  } finally {
    await context.clean();
  }
});

test('rechaza un origen fuera de la carpeta interna', async () => {
  const context = await setup(options => options.defaultPath);

  try {
    const chosen = await context.delivery.choose({ originalName: 'Muestra.mp3', format: 'txt' });
    const outside = path.join(context.root, 'ajeno.txt');
    await fsp.writeFile(outside, 'ajeno');
    const saved = await context.delivery.save({ ticket: chosen.ticket, sourcePath: outside });

    assert.strictEqual(saved.ok, false);
    assert.strictEqual(fs.existsSync(outside), true);
  } finally {
    await context.clean();
  }
});
