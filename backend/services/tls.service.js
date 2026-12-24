'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config/appPaths');
const { lanAddresses } = require('./network.service');

const TLS_DIR = path.join(DATA_DIR, 'tls');
const YEARS_VALID = 10;

const OID_ECDSA_SHA256 = [0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02];
const OID_COMMON_NAME = [0x55, 0x04, 0x03];
const OID_SUBJECT_ALT_NAME = [0x55, 0x1d, 0x11];
const OID_BASIC_CONSTRAINTS = [0x55, 0x1d, 0x13];
const OID_EXT_KEY_USAGE = [0x55, 0x1d, 0x25];
const OID_SERVER_AUTH = [0x2b, 0x06, 0x01, 0x05, 0x05, 0x07, 0x03, 0x01];

function der(tag, ...parts) {
  const body = Buffer.concat(parts.map((part) => Buffer.from(part)));
  const length = [];
  for (let n = body.length; n > 0; n >>= 8) length.unshift(n & 0xff);
  const header = body.length < 128 ? [tag, body.length] : [tag, 0x80 | length.length, ...length];
  return Buffer.concat([Buffer.from(header), body]);
}

const sequence = (...parts) => der(0x30, ...parts);
const oid = (bytes) => der(0x06, bytes);

function utcTime(date) {
  return der(0x17, Buffer.from(`${date.toISOString().replace(/\D/g, '').slice(2, 14)}Z`));
}

function ipBytes(address) {
  if (address === '::1') return [...Array(15).fill(0), 1];
  return address.split('.').map(Number);
}

function createCertificate(addresses = lanAddresses()) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const algorithm = sequence(oid(OID_ECDSA_SHA256));
  const name = sequence(der(0x31, sequence(oid(OID_COMMON_NAME), der(0x0c, Buffer.from('Tempest')))));

  const notBefore = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const notAfter = new Date(notBefore);
  notAfter.setUTCFullYear(notAfter.getUTCFullYear() + YEARS_VALID);

  const altNames = sequence(
    der(0x82, Buffer.from('localhost')),
    ...['127.0.0.1', '::1', ...addresses].map((address) => der(0x87, ipBytes(address)))
  );
  const extension = (id, value) => sequence(oid(id), der(0x04, value));
  const extensions = sequence(
    extension(OID_BASIC_CONSTRAINTS, sequence()),
    extension(OID_EXT_KEY_USAGE, sequence(oid(OID_SERVER_AUTH))),
    extension(OID_SUBJECT_ALT_NAME, altNames)
  );

  const serial = crypto.randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x40;

  const body = sequence(
    der(0xa0, der(0x02, [2])),
    der(0x02, serial),
    algorithm,
    name,
    sequence(utcTime(notBefore), utcTime(notAfter)),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, extensions)
  );
  const signature = crypto.sign('sha256', body, privateKey);
  const certificate = sequence(body, algorithm, der(0x03, [0], signature));

  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: new crypto.X509Certificate(certificate).toString()
  };
}

function describe(key, cert) {
  const certificate = new crypto.X509Certificate(cert);
  if (!certificate.checkPrivateKey(crypto.createPrivateKey(key))) {
    throw new Error('La clave no corresponde al certificado');
  }
  return { key, cert, fingerprint: certificate.fingerprint256 };
}

function writeAtomic(file, content) {
  fs.writeFileSync(`${file}.tmp`, content, { mode: 0o600 });
  fs.renameSync(`${file}.tmp`, file);
}

// El certificado no se regenera solo: cambiaría la huella que fijaron los clientes.
function loadOrCreate(dir = TLS_DIR) {
  const keyFile = path.join(dir, 'server.key');
  const certFile = path.join(dir, 'server.crt');
  const present = [keyFile, certFile].filter((file) => fs.existsSync(file));

  if (present.length === 1) {
    throw new Error(`Falta una parte del certificado. Borra la carpeta ${dir} para crear uno nuevo.`);
  }
  if (!present.length) {
    const created = createCertificate();
    fs.mkdirSync(dir, { recursive: true });
    writeAtomic(keyFile, created.key);
    writeAtomic(certFile, created.cert);
  }
  try {
    return describe(fs.readFileSync(keyFile, 'utf8'), fs.readFileSync(certFile, 'utf8'));
  } catch (err) {
    throw new Error(`Certificado no válido (${err.message}). Borra la carpeta ${dir} para crear uno nuevo.`);
  }
}

function currentFingerprint(dir = TLS_DIR) {
  try {
    return new crypto.X509Certificate(fs.readFileSync(path.join(dir, 'server.crt'))).fingerprint256;
  } catch {
    return null;
  }
}

module.exports = { createCertificate, loadOrCreate, currentFingerprint };
