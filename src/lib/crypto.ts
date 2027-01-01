/**
 * End-to-end encryption for family sync. Everything here runs on the device:
 * the family key never leaves it in the clear. The server only ever receives
 * random IVs, ciphertexts and public keys.
 *
 *  - Family key (FK): 32 random bytes, shared by every device of a family.
 *  - Item cipher: AES-GCM-256 with a key derived from FK via HKDF; the AAD
 *    binds family, item id and kind so ciphertexts cannot be swapped.
 *  - Key envelope: FK encrypted to one device's ECDH P-256 public key.
 *  - Recovery code: the FK itself, grouped, shown once when a family is made.
 */

export interface Cipher {
  iv: string;
  ciphertext: string;
}

export interface WrappedKey {
  iv: string;
  wrappedKey: string;
}

export interface DeviceKeypair {
  /** Raw uncompressed P-256 public point, base64. */
  publicKey: string;
  /** Private key as JWK for IndexedDB storage. */
  privateKeyJwk: JsonWebKey;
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

/* ---------- device identity & key envelopes ---------- */

export async function generateDeviceKeypair(): Promise<DeviceKeypair> {
  const pair = (await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const publicKey = bytesToB64(new Uint8Array(await subtle().exportKey('raw', pair.publicKey)));
  const privateKeyJwk = await subtle().exportKey('jwk', pair.privateKey);
  return { publicKey, privateKeyJwk };
}

async function importPrivateKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return subtle().importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
}

async function importPublicKey(rawB64: string): Promise<CryptoKey> {
  return subtle().importKey('raw', toBuffer(b64ToBytes(rawB64)), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
}

async function envelopeKey(myPrivateJwk: JsonWebKey, otherPublicB64: string, familyId: string, epoch: number, recipientDeviceId: string, usage: 'wrap' | 'unwrap'): Promise<CryptoKey> {
  const priv = await importPrivateKey(myPrivateJwk);
  const pub = await importPublicKey(otherPublicB64);
  const bits = await subtle().deriveBits({ name: 'ECDH', public: pub }, priv, 256);
  const material = await subtle().importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toBuffer(te.encode(`${familyId}|${epoch}|${recipientDeviceId}`)),
      info: toBuffer(te.encode('sprout-envelope-v1')),
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    usage === 'wrap' ? ['encrypt'] : ['decrypt'],
  );
}

/**
 * Wraps the family key for one recipient device. `sender` is the wrapping
 * device's own identity; the recipient unwraps with its private key + the
 * sender's public key (stored next to the envelope by the server).
 */
export async function wrapFamilyKey(
  fk: string,
  sender: DeviceKeypair,
  recipientPublicKey: string,
  familyId: string,
  epoch: number,
  recipientDeviceId: string,
): Promise<WrappedKey> {
  const key = await envelopeKey(sender.privateKeyJwk, recipientPublicKey, familyId, epoch, recipientDeviceId, 'wrap');
  const iv = randomBytes(12);
  const buf = await subtle().encrypt({ name: 'AES-GCM', iv: toBuffer(iv) }, key, toBuffer(b64urlToBytes(fk)));
  return { iv: bytesToB64(iv), wrappedKey: bytesToB64(new Uint8Array(buf)) };
}

export async function unwrapFamilyKey(
  recipient: DeviceKeypair,
  senderPublicKey: string,
  familyId: string,
  epoch: number,
  recipientDeviceId: string,
  wrapped: WrappedKey,
): Promise<string | null> {
  try {
    const key = await envelopeKey(recipient.privateKeyJwk, senderPublicKey, familyId, epoch, recipientDeviceId, 'unwrap');
    const buf = await subtle().decrypt({ name: 'AES-GCM', iv: toBuffer(b64ToBytes(wrapped.iv)) }, key, toBuffer(b64ToBytes(wrapped.wrappedKey)));
    const fk = bytesToB64url(new Uint8Array(buf));
    return isValidFamilyKey(fk) ? fk : null;
  } catch {
    return null;
  }
}
