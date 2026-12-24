'use strict';

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-tls-'));
const tlsService = require('../services/tls.service');
const network = require('../services/network.service');
const pin = require('../../shell/certPin');
const { resolveServerUrl } = require('../../shell/serverUrl');

function get(lib, port, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    lib.get({ host, port, path: '/', rejectUnauthorized: false, agent: false }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve(body));
    }).on('error', reject);
  });
}

const app = (req, res) => res.end(req.socket.encrypted ? 'cifrado' : 'plano');
const close = (servers) => servers.forEach((server) => server.close());

test('el certificado es válido, tiene las direcciones y no se regenera', () => {
  const dir = tempDir();
  const first = tlsService.loadOrCreate(dir);
  const certificate = new crypto.X509Certificate(first.cert);
  assert.ok(certificate.verify(certificate.publicKey));
  assert.match(certificate.subjectAltName, /localhost/);
  assert.match(certificate.subjectAltName, /127\.0\.0\.1/);
  assert.ok(new Date(certificate.validFrom) < new Date());
  assert.strictEqual(tlsService.loadOrCreate(dir).fingerprint, first.fingerprint);
  assert.strictEqual(tlsService.currentFingerprint(dir), first.fingerprint);
});

test('un certificado incompleto o que no corresponde a la clave no se regenera', () => {
  const dir = tempDir();
  tlsService.loadOrCreate(dir);
  fs.writeFileSync(path.join(dir, 'server.key'), tlsService.createCertificate([]).key);
  assert.throws(() => tlsService.loadOrCreate(dir), /Borra la carpeta/);
  fs.rmSync(path.join(dir, 'server.key'));
  assert.throws(() => tlsService.loadOrCreate(dir), /Falta una parte/);
});

test('con cifrado: HTTP local, HTTPS en el mismo puerto y huella verificable', async () => {
  const credentials = tlsService.createCertificate([]);
  let ready;
  const opened = new Promise((resolve) => { ready = resolve; });
  const servers = await network.listen(app, 0, true, () => ready(), credentials);
  await opened;
  try {
    const port = servers[0].address().port;
    assert.strictEqual(network.state().tlsActive, true);
    assert.strictEqual(await get(http, port), 'plano');
    const secure = servers[servers.length - 1];
    assert.strictEqual(secure.address().port, port);
    const lan = network.lanAddresses()[0];
    if (lan) assert.strictEqual(await get(https, port, lan), 'cifrado');

    const other = https.createServer(credentials, app).listen(0, '127.0.0.1');
    await new Promise((resolve) => other.once('listening', resolve));
    const url = `https://127.0.0.1:${other.address().port}`;
    const peer = await pin.readPeerCertificate(url);
    assert.strictEqual(peer.authorized, false);
    assert.strictEqual(peer.fingerprint, new crypto.X509Certificate(credentials.cert).fingerprint256);
    other.close();
  } finally {
    close(servers);
  }
});

test('si el cifrado falla, la red no se abre y este equipo sigue funcionando', async () => {
  const servers = await network.listen(app, 0, true, () => {}, { error: 'certificado dañado' });
  try {
    const state = network.state();
    assert.strictEqual(state.active, false);
    assert.strictEqual(state.tlsActive, false);
    assert.strictEqual(state.tlsError, 'certificado dañado');
    assert.ok(servers.every((server) => ['127.0.0.1', '::1'].includes(server.address().address)));
    assert.strictEqual(await get(http, servers[0].address().port), 'plano');
  } finally {
    close(servers);
  }
});

test('huella: primera vez, conocida, cambiada, otra dirección y certificado del sistema', () => {
  const file = path.join(tempDir(), 'client-pins.json');
  const peer = { fingerprint: 'AA', authorized: false };
  const judge = (origin, value) => pin.judge({ pins: pin.loadPins(file).pins, origin, peer: value });

  assert.strictEqual(pin.loadPins(file).damaged, false);
  assert.strictEqual(judge('https://a:3005', peer), 'unknown');
  assert.strictEqual(judge('https://a:3005', { fingerprint: 'CC', authorized: true }), 'system');
  pin.savePin(file, 'https://a:3005', 'AA');
  assert.strictEqual(judge('https://a:3005', peer), 'match');
  assert.strictEqual(judge('https://a:3005', { fingerprint: 'BB', authorized: true }), 'changed');
  assert.strictEqual(judge('https://b:3005', peer), 'match');
  fs.writeFileSync(file, '{');
  assert.strictEqual(pin.loadPins(file).damaged, true);
});

test('la verificación solo acepta la huella fijada y no toca otros servidores', () => {
  const credentials = tlsService.createCertificate([]);
  const fingerprint = new crypto.X509Certificate(credentials.cert).fingerprint256;
  const request = (hostname, data) => ({ hostname, certificate: { data } });

  assert.strictEqual(pin.verifyResult(request('::1', credentials.cert), { host: '[::1]', fingerprint }), 0);
  assert.strictEqual(pin.verifyResult(request('equipo', tlsService.createCertificate([]).cert), { host: 'EQUIPO', fingerprint }), -2);
  assert.strictEqual(pin.verifyResult(request('otro', credentials.cert), { host: 'equipo', fingerprint }), -3);
});

test('una dirección https sin puerto usa el 3005', () => {
  const env = { TEMPEST_SERVER_URL: 'https://192.168.1.10' };
  assert.strictEqual(resolveServerUrl(tempDir(), env), 'https://192.168.1.10:3005');
});
