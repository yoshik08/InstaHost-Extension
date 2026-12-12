/**
 * Encryption for protected gallery collections (CLAUDE.md: "appropriate
 * encryption and key management for protected data").
 *
 * - The key is derived from the collection's passcode with PBKDF2-SHA-256
 *   (PBKDF2_ITERATIONS, a random 16-byte salt per collection) and is an
 *   AES-GCM 256 key that cannot be exported. It exists only in memory while
 *   the collection is unlocked; neither the passcode nor the key is stored.
 * - Each sealed value is a fresh random 12-byte IV followed by the AES-GCM
 *   ciphertext and tag, so tampering is detected on opening.
 * - A sealed constant (the "check") tells a right passcode from a wrong one
 *   without decrypting any file.
 */
export const PBKDF2_ITERATIONS = 310_000;
const IV_BYTES = 12;
const CHECK_TEXT = 'thegram-gallery-check-v1';
/**
 * Checks sealed before the rename to TheGram hold this text. Every app lock and
 * protected collection made by InstaHost 1.0.0 needs it to open: never remove it.
 */
const LEGACY_CHECK_TEXTS: readonly string[] = ['instahost-gallery-check-v1'];
const subtle = () => globalThis.crypto.subtle;

export function randomBytes(length: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(length));
}

export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export function fromBase64(text: string): Uint8Array {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export async function deriveKey(passcode: string, salt: Uint8Array, iterations = PBKDF2_ITERATIONS): Promise<CryptoKey> {
  const material = await subtle().importKey('raw', new TextEncoder().encode(passcode), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function seal(key: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
  const iv = randomBytes(IV_BYTES);
  const cipher = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, data as BufferSource));
  const out = new Uint8Array(IV_BYTES + cipher.length);
  out.set(iv);
  out.set(cipher, IV_BYTES);
  return out;
}

/** Throws when the key is wrong or the data was changed. */
export async function open(key: CryptoKey, sealed: Uint8Array): Promise<Uint8Array> {
  const iv = sealed.subarray(0, IV_BYTES);
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, sealed.subarray(IV_BYTES) as BufferSource));
}

export async function sealText(key: CryptoKey, text: string): Promise<string> {
  return toBase64(await seal(key, new TextEncoder().encode(text)));
}

export async function openText(key: CryptoKey, sealed: string): Promise<string> {
  return new TextDecoder().decode(await open(key, fromBase64(sealed)));
}

export function makeCheck(key: CryptoKey): Promise<string> {
  return sealText(key, CHECK_TEXT);
}

export async function verifyCheck(key: CryptoKey, check: string): Promise<boolean> {
  try {
    const text = await openText(key, check);
    return text === CHECK_TEXT || LEGACY_CHECK_TEXTS.includes(text);
  } catch {
    return false;
  }
}
