const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { issue, verify } = require('../desktop/license.js');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const DAY = 86400000;
const now = Date.now();

test('a signed code is accepted until it expires', () => {
  const code = issue(privateKey, { name: 'มายด์', expiresAt: now + DAY });
  assert.deepEqual(verify(publicKey, code, 'AAAA1111', now), { ok: true, name: 'มายด์', expiresAt: now + DAY });
  assert.equal(verify(publicKey, `  ${code.slice(0, 20)}\n${code.slice(20)} `, 'AAAA1111', now).ok, true);
  assert.equal(verify(publicKey, code, 'AAAA1111', now + 2 * DAY).reason, 'โค้ดหมดอายุแล้ว');
});

test('a machine-bound code works on that machine only', () => {
  const code = issue(privateKey, { name: 'A', expiresAt: now + DAY, machine: 'AAAA1111' });
  assert.equal(verify(publicKey, code, 'AAAA1111', now).ok, true);
  assert.equal(verify(publicKey, code, 'BBBB2222', now).reason, 'โค้ดนี้ออกให้เครื่องอื่น');
});

test('edited or foreign codes are rejected', () => {
  const code = issue(privateKey, { name: 'A', expiresAt: now + DAY });
  const [payload, signature] = code.slice(4).split('.');
  const longer = Buffer.from(JSON.stringify({ n: 'A', e: now + 365 * DAY, m: '' })).toString('base64url');
  assert.equal(verify(publicKey, `QR1.${longer}.${signature}`, 'X', now).ok, false);
  const other = crypto.generateKeyPairSync('ed25519');
  assert.equal(verify(publicKey, issue(other.privateKey, { name: 'A', expiresAt: now + DAY }), 'X', now).ok, false);
  for (const junk of ['', 'hello', 'QR1.', 'QR1.abc', `QR1.${payload}.`]) assert.equal(verify(publicKey, junk, 'X', now).ok, false);
});

test('AI codes: valid, old license code refused, expired, wrong machine, tampered', () => {
  const { issueAi, verifyAi, issue: issueOld } = require('../desktop/license.js');
  const { publicKey, privateKey } = require('crypto').generateKeyPairSync('ed25519');
  const pub = publicKey.export({ type: 'spki', format: 'pem' });
  const priv = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const now = Date.now();
  const code = issueAi(priv, { name: 'ร้าน A', expiresAt: now + 86400000, machine: 'ABCD1234', quota: 300 });
  assert.ok(code.startsWith('QA1.'));
  const ok = verifyAi(pub, code, 'ABCD1234', now);
  assert.equal(ok.ok, true);
  assert.equal(ok.quota, 300);
  assert.equal(ok.name, 'ร้าน A');
  assert.equal(verifyAi(pub, code, 'OTHER000', now).ok, false);
  assert.equal(verifyAi(pub, code, 'ABCD1234', now + 2 * 86400000).ok, false);
  const old = issueOld(priv, { name: 'x', expiresAt: now + 86400000 });
  assert.equal(verifyAi(pub, old, '', now).ok, false);
  assert.match(verifyAi(pub, old, '', now).reason, /แบบเก่า/);
  // Change a character inside the signature; the last one can carry unused bits.
  const cut = code.lastIndexOf('.') + 5;
  const tampered = code.slice(0, cut) + (code[cut] === 'A' ? 'B' : 'A') + code.slice(cut + 1);
  assert.equal(verifyAi(pub, tampered, 'ABCD1234', now).ok, false);
  assert.equal(verifyAi(pub, ' ' + code.slice(0, 20) + '\n' + code.slice(20), 'ABCD1234', now).ok, true);
});
