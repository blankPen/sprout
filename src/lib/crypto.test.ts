import { describe, expect, it } from 'vitest';
import {
  decryptItem,
  encryptItem,
  formatPairingCode,
  formatRecoveryCode,
  generateFamilyKey,
  generatePairingCode,
  isValidFamilyKey,
  isValidKeyring,
  normalizePairingCode,
  openPairingKeyring,
  pairingLookup,
  parseRecoveryCode,
  sealPairingKeyring,
} from './crypto';

describe('family crypto', () => {
  it('generates keys that validate and survive recovery-code formatting', () => {
    const fk = generateFamilyKey();
    expect(isValidFamilyKey(fk)).toBe(true);
    const code = formatRecoveryCode(fk);
    expect(code).toMatch(/^([A-Za-z0-9_-]{4} ){10}[A-Za-z0-9_-]{3}$/);
    expect(parseRecoveryCode(code)).toBe(fk);
    expect(parseRecoveryCode(` \t${code.replace(/ /g, '  ')}\n `)).toBe(fk);
    expect(parseRecoveryCode('nope')).toBeNull();
    expect(isValidFamilyKey('short')).toBe(false);
  });

  it('round-trips keys that contain url-safe "-" and "_" characters', () => {
    for (let i = 0; i < 40; i++) {
      const raw = generateFamilyKey();
      const fk = `-_${raw.slice(2, 21)}-_${raw.slice(23)}`;
      expect(isValidFamilyKey(fk)).toBe(true);
      const code = formatRecoveryCode(fk);
      expect(code).toContain('-_');
      expect(parseRecoveryCode(code)).toBe(fk);
      expect(parseRecoveryCode(`  ${code.replace(/ /g, '\n')}  `)).toBe(fk);
    }
  });

  it('encrypts and decrypts an item, binding family, id and kind', async () => {
    const fk = generateFamilyKey();
    const plain = { date: '2026-12-19', height: 108.4, note: '小芽' };
    const cipher = await encryptItem(fk, 'fam-1', 'rec-1', 'record', plain);
    expect(cipher.ciphertext).not.toContain('108.4');
    expect(cipher.iv.length).toBeGreaterThan(10);
    await expect(decryptItem(fk, 'fam-1', 'rec-1', 'record', cipher.iv, cipher.ciphertext)).resolves.toEqual(plain);
    // Right key, wrong context → fails.
    const other = generateFamilyKey();
    await expect(decryptItem(other, 'fam-1', 'rec-1', 'record', cipher.iv, cipher.ciphertext)).rejects.toThrow();
    await expect(decryptItem(fk, 'fam-2', 'rec-1', 'record', cipher.iv, cipher.ciphertext)).rejects.toThrow();
    await expect(decryptItem(fk, 'fam-1', 'rec-2', 'record', cipher.iv, cipher.ciphertext)).rejects.toThrow();
    await expect(decryptItem(fk, 'fam-1', 'rec-1', 'baby', cipher.iv, cipher.ciphertext)).rejects.toThrow();
  });

  it('uses a fresh IV for every encryption', async () => {
    const fk = generateFamilyKey();
    const a = await encryptItem(fk, 'f', 'i', 'record', { x: 1 });
    const b = await encryptItem(fk, 'f', 'i', 'record', { x: 1 });
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });
});

describe('6-digit pairing codes', () => {
  it('generates 6-digit codes, including leading zeros, and formats/normalizes them', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const code = generatePairingCode();
      expect(code).toMatch(/^\d{6}$/);
      seen.add(code);
    }
    expect(seen.size).toBeGreaterThan(190);
    expect(formatPairingCode('012345')).toBe('012 345');
    expect(normalizePairingCode('012 345')).toBe('012345');
    expect(normalizePairingCode(' 012-345 ')).toBe('012345');
    expect(normalizePairingCode('012345')).toBe('012345');
    expect(normalizePairingCode('01234')).toBeNull();
    expect(normalizePairingCode('0123456')).toBeNull();
    expect(normalizePairingCode('12a456')).toBeNull();
  });

  it('derives a stable lookup value that is not the code itself', async () => {
    const a = await pairingLookup('123456');
    const b = await pairingLookup('123456');
    const c = await pairingLookup('123457');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toContain('123456');
  });

  it('seals and opens the keyring with the right code only', async () => {
    const fk1 = generateFamilyKey();
    const fk2 = generateFamilyKey();
    const keyring = { keyEpoch: 2, keys: { '1': fk1, '2': fk2 } };
    const { lookup, wrap } = await sealPairingKeyring('042817', keyring);
    expect(wrap.cipher).not.toContain(fk1);
    expect(wrap.cipher).not.toContain(fk2);
    expect(lookup).toBe(await pairingLookup('042817'));
    expect(wrap.iterations).toBeGreaterThanOrEqual(10000);
    await expect(openPairingKeyring('042817', wrap)).resolves.toEqual(keyring);
    await expect(openPairingKeyring('042818', wrap)).resolves.toBeNull();
    await expect(openPairingKeyring('042817', { ...wrap, iterations: 1000 })).resolves.toBeNull();
    await expect(openPairingKeyring('042817', { ...wrap, cipher: `${wrap.cipher.slice(0, -4)}AAAA` })).resolves.toBeNull();
  });

  it('validates keyring payloads', () => {
    const fk = generateFamilyKey();
    expect(isValidKeyring({ keyEpoch: 1, keys: { '1': fk } })).toBe(true);
    expect(isValidKeyring({ keyEpoch: 0, keys: { '1': fk } })).toBe(false);
    expect(isValidKeyring({ keyEpoch: 1, keys: {} })).toBe(false);
    expect(isValidKeyring({ keyEpoch: 1, keys: { '1': 'short' } })).toBe(false);
    expect(isValidKeyring({ keyEpoch: 1, keys: { x: fk } })).toBe(false);
    expect(isValidKeyring(null)).toBe(false);
  });
});
