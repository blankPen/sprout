/**
 * End-to-end encryption for family sync. Everything here runs on the device:
 * the family key never leaves it in the clear. The server only ever receives
 * random IVs, ciphertexts and public keys.
 *
 *  - Family key (FK): 32 random bytes, shared by every device of a family.
 *  - Item cipher: AES-GCM-256 with a key derived from FK via HKDF; the AAD
 *    binds family, item id and kind so ciphertexts cannot be swapped.
 *  - Pairing code: 6 digits shown to the user. The family keyring is sealed
 *    with a PBKDF2-SHA256 key derived from the code (random salt); the server
 *    only stores a separate slow-KDF lookup value and the sealed keyring.
 *  - Recovery code: the FK itself, grouped, shown once when a family is made.
 */

export interface Cipher {
  iv: string;
  ciphertext: string;
}

const te = new TextEncoder();
const td = new TextDecoder();

export function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function b64ToBytes(value: string): Uint8Array {
  const bin = atob(value);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToB64url(bytes: Uint8Array): string {
  return bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function b64urlToBytes(value: string): Uint8Array {
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return b64ToBytes(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
}

function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out;
}

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

const subtle = () => crypto.subtle;

export function generateFamilyKey(): string {
  return bytesToB64url(randomBytes(32));
}

export function isValidFamilyKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) return false;
  try {
    return b64urlToBytes(value).length === 32;
  } catch {
    return false;
  }
}

/**
 * Human-transcribable recovery code: the family key in groups of four.
 * Groups are separated by spaces, never by '-' or '_': both characters are
 * part of the base64url alphabet and would make the key ambiguous.
 */
export function formatRecoveryCode(fk: string): string {
  const chunks = fk.match(/.{1,4}/g) ?? [];
  return chunks.join(' ');
}

export function parseRecoveryCode(code: string): string | null {
  const cleaned = code.replace(/[\s\u200b-\u200d\u2060\ufeff]+/g, '');
  return isValidFamilyKey(cleaned) ? cleaned : null;
}

async function itemKey(fk: string, familyId: string): Promise<CryptoKey> {
  const material = await subtle().importKey('raw', toBuffer(b64urlToBytes(fk)), 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: toBuffer(te.encode(`sprout-family:${familyId}`)), info: toBuffer(te.encode('sprout-item-v1')) },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function itemAad(familyId: string, itemId: string, kind: string): Uint8Array {
  return te.encode(`${familyId}|${itemId}|${kind}`);
}

export async function encryptItem(fk: string, familyId: string, itemId: string, kind: string, plaintext: unknown): Promise<Cipher> {
  const key = await itemKey(fk, familyId);
  const iv = randomBytes(12);
  const buf = await subtle().encrypt(
    { name: 'AES-GCM', iv: toBuffer(iv), additionalData: toBuffer(itemAad(familyId, itemId, kind)) },
    key,
    toBuffer(te.encode(JSON.stringify(plaintext))),
  );
  return { iv: bytesToB64(iv), ciphertext: bytesToB64(new Uint8Array(buf)) };
}

export async function decryptItem<T = unknown>(fk: string, familyId: string, itemId: string, kind: string, ivB64: string, ciphertextB64: string): Promise<T> {
  const key = await itemKey(fk, familyId);
  const buf = await subtle().decrypt(
    { name: 'AES-GCM', iv: toBuffer(b64ToBytes(ivB64)), additionalData: toBuffer(itemAad(familyId, itemId, kind)) },
    key,
    toBuffer(b64ToBytes(ciphertextB64)),
  );
  return JSON.parse(td.decode(buf)) as T;
}

/* ---------- 6-digit pairing codes ---------- */

export const PAIRING_ITERATIONS = 310000;
/** Fixed public salt for the deterministic lookup value sent to the server. */
const PAIR_LOOKUP_SALT = 'sprout-pair-lookup:v1';
const PAIR_WRAP_AAD = 'sprout-pair-wrap:v1';

export interface PairingWrap {
  /** Random salt, base64url (16 bytes). */
  salt: string;
  /** AES-GCM IV, base64 (12 bytes). */
  iv: string;
  /** AES-GCM ciphertext of the keyring JSON, base64. */
  cipher: string;
  iterations: number;
}

export interface KeyringPayload {
  keyEpoch: number;
  keys: Record<string, string>;
}

/** Uniform random 6-digit code (leading zeros kept). */
export function generatePairingCode(): string {
  const buf = new Uint8Array(4);
  const limit = 4_000_000_000; // 2^32 - (2^32 % 1_000_000)
  for (;;) {
    crypto.getRandomValues(buf);
    const v = ((buf[0] << 24) | (buf[1] << 16) | (buf[2] << 8) | buf[3]) >>> 0;
    if (v < limit) return String(v % 1_000_000).padStart(6, '0');
  }
}

/** Accepts "123456", "123 456", "123-456" and returns the 6 digits, or null. */
export function normalizePairingCode(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-_.·]+/g, '');
  return /^\d{6}$/.test(cleaned) ? cleaned : null;
}

export function formatPairingCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

async function pbkdf2Bits(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const base = await subtle().importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle().deriveBits({ name: 'PBKDF2', salt: toBuffer(salt), iterations, hash: 'SHA-256' }, base, 256);
  return new Uint8Array(bits);
}

/**
 * Deterministic slow-KDF value used by the server to find the invite row.
 * The server never sees the code itself and cannot cheaply brute-force a
 * 6-digit space through PBKDF2.
 */
export async function pairingLookup(code: string): Promise<string> {
  return bytesToB64url(await pbkdf2Bits(code, te.encode(PAIR_LOOKUP_SALT), PAIRING_ITERATIONS));
}

export function isValidKeyring(value: unknown): value is KeyringPayload {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (typeof v.keyEpoch !== 'number' || !Number.isInteger(v.keyEpoch) || v.keyEpoch < 1 || v.keyEpoch > 100000) return false;
  if (!v.keys || typeof v.keys !== 'object' || Array.isArray(v.keys)) return false;
  const entries = Object.entries(v.keys as Record<string, unknown>);
  if (entries.length === 0 || entries.length > 1000) return false;
  return entries.every(([k, fk]) => /^\d+$/.test(k) && isValidFamilyKey(fk));
}

/** Seals the family keyring with a key derived from the 6-digit code. */
export async function sealPairingKeyring(
  code: string,
  keyring: KeyringPayload,
  iterations = PAIRING_ITERATIONS,
): Promise<{ lookup: string; wrap: PairingWrap }> {
  if (!/^\d{6}$/.test(code)) throw new Error('pairing code must be 6 digits');
  if (!isValidKeyring(keyring)) throw new Error('invalid keyring');
  const salt = randomBytes(16);
  const bits = await pbkdf2Bits(code, salt, iterations);
  const key = await subtle().importKey('raw', toBuffer(bits), { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = randomBytes(12);
  const buf = await subtle().encrypt(
    { name: 'AES-GCM', iv: toBuffer(iv), additionalData: toBuffer(te.encode(PAIR_WRAP_AAD)) },
    key,
    toBuffer(te.encode(JSON.stringify({ keyEpoch: keyring.keyEpoch, keys: keyring.keys }))),
  );
  return {
    lookup: await pairingLookup(code),
    wrap: { salt: bytesToB64url(salt), iv: bytesToB64(iv), cipher: bytesToB64(new Uint8Array(buf)), iterations },
  };
}

export async function openPairingKeyring(code: string, wrap: PairingWrap): Promise<KeyringPayload | null> {
  try {
    if (!/^\d{6}$/.test(code)) return null;
    if (!wrap || typeof wrap !== 'object') return null;
    if (!Number.isInteger(wrap.iterations) || wrap.iterations < 10000 || wrap.iterations > 1000000) return null;
    const bits = await pbkdf2Bits(code, b64urlToBytes(wrap.salt), wrap.iterations);
    const key = await subtle().importKey('raw', toBuffer(bits), { name: 'AES-GCM' }, false, ['decrypt']);
    const buf = await subtle().decrypt(
      { name: 'AES-GCM', iv: toBuffer(b64ToBytes(wrap.iv)), additionalData: toBuffer(te.encode(PAIR_WRAP_AAD)) },
      key,
      toBuffer(b64ToBytes(wrap.cipher)),
    );
    const parsed = JSON.parse(td.decode(buf)) as unknown;
    return isValidKeyring(parsed) ? { keyEpoch: parsed.keyEpoch, keys: { ...parsed.keys } } : null;
  } catch {
    return null;
  }
}
