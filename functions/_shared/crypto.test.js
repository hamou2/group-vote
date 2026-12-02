import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { hashPassword, normalizeCode, randomPersonalCode, randomRecoveryCode, sha256Hex, verifyPassword } from './crypto.js';

globalThis.crypto ||= webcrypto;

test('SHA-256 output matches the existing Base44 token-hash format', async () => {
  assert.equal(
    await sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});

test('PBKDF2-SHA256 verifies legacy password hashes with their original salt', async () => {
  const legacySalt = '00112233445566778899aabbccddeeff';
  const legacyHash = await hashPassword('legacy-password', legacySalt);
  assert.equal(legacyHash.salt, legacySalt);
  assert.equal(await verifyPassword('legacy-password', legacySalt, legacyHash.hash), true);
  assert.equal(await verifyPassword('wrong-password', legacySalt, legacyHash.hash), false);
});

test('recovery codes normalize exactly as in the Base44 implementation', () => {
  assert.equal(normalizeCode('3b-abcd-1234'), '3BABCD1234');
});

test('generated recovery and personal codes preserve the legacy formats', () => {
  const recovery = randomRecoveryCode();
  const personal = randomPersonalCode();
  assert.match(recovery, /^3B-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/);
  assert.match(personal, /^ID-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/);
  assert.equal(normalizeCode(recovery).length, 10);
});
