import { describe, expect, it } from 'vitest';
import {
  decryptItem,
  encryptItem,
  formatRecoveryCode,
  generateDeviceKeypair,
  generateFamilyKey,
  isValidFamilyKey,
  parseRecoveryCode,
  unwrapFamilyKey,
  wrapFamilyKey,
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

  it('wraps the family key to another device and only that device can unwrap it', async () => {
    const fk = generateFamilyKey();
    const alice = await generateDeviceKeypair();
    const bob = await generateDeviceKeypair();
    const eve = await generateDeviceKeypair();
    const wrapped = await wrapFamilyKey(fk, alice, bob.publicKey, 'fam-1', 2, 'dev-bob');
    expect(wrapped.wrappedKey).not.toContain(fk);
    // Bob unwraps with his private key + Alice's public key (the sender).
    await expect(unwrapFamilyKey(bob, alice.publicKey, 'fam-1', 2, 'dev-bob', wrapped)).resolves.toBe(fk);
    // Eve cannot, and neither can Bob with the wrong epoch / recipient.
    await expect(unwrapFamilyKey(eve, alice.publicKey, 'fam-1', 2, 'dev-bob', wrapped)).resolves.toBeNull();
    await expect(unwrapFamilyKey(bob, alice.publicKey, 'fam-1', 3, 'dev-bob', wrapped)).resolves.toBeNull();
    await expect(unwrapFamilyKey(bob, alice.publicKey, 'fam-1', 2, 'dev-eve', wrapped)).resolves.toBeNull();
  });

  it('lets a device wrap to itself (self-envelope at family creation)', async () => {
    const fk = generateFamilyKey();
    const alice = await generateDeviceKeypair();
    const wrapped = await wrapFamilyKey(fk, alice, alice.publicKey, 'fam-1', 1, 'dev-alice');
    await expect(unwrapFamilyKey(alice, alice.publicKey, 'fam-1', 1, 'dev-alice', wrapped)).resolves.toBe(fk);
  });
});
