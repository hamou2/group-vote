// Web Crypto implementation matching base44/shared/crypto.ts exactly.
// Keep the PBKDF2 parameters stable so existing participant/admin password
// hashes remain verifiable after migration.
const encoder = new TextEncoder();

export function bytesToHex(bytes) {
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(hex)) {
    throw new TypeError('Invalid hexadecimal input.');
  }
  const output = new Uint8Array(hex.length / 2);
  for (let index = 0; index < output.length; index += 1) {
    output[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return output;
}

export function randomToken(byteLength = 32) {
  if (!Number.isInteger(byteLength) || byteLength < 1 || byteLength > 1024) {
    throw new RangeError('Invalid token length.');
  }
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(value)));
  return bytesToHex(new Uint8Array(digest));
}

export async function hashPassword(password, saltHex) {
  const salt = saltHex || randomToken(16);
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(String(password)),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(salt), iterations: 100000, hash: 'SHA-256' },
    key,
    256,
  );
  return { salt, hash: bytesToHex(new Uint8Array(bits)) };
}

export async function verifyPassword(password, salt, expectedHash) {
  if (!salt || !expectedHash || !/^[0-9a-f]{64}$/i.test(expectedHash)) return false;
  const { hash } = await hashPassword(password, salt);
  let difference = hash.length ^ expectedHash.length;
  for (let index = 0; index < hash.length; index += 1) {
    difference |= hash.charCodeAt(index) ^ (expectedHash.charCodeAt(index) || 0);
  }
  return difference === 0;
}

export function normalizeCode(input) {
  return String(input || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
}

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function randomRecoveryCode() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes).map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
  return `3B-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

export function randomPersonalCode() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes).map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
  return `ID-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}
