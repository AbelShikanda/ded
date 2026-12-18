const enc = new TextEncoder();

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
export function randomHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return toHex(digest);
}
async function pbkdf2(secret: string, saltHex: string, iterations: number, bits: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveBits']);
  const out = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: fromHex(saltHex) as unknown as BufferSource, iterations, hash: 'SHA-256' }, key, bits);
  return toHex(out);
}
const PASSWORD_ITERATIONS = 210_000;
const PIN_ITERATIONS = 120_000;

export async function createPasswordHash(password: string): Promise<string> {
  const salt = randomHex(16);
  const hash = await pbkdf2(password, salt, PASSWORD_ITERATIONS, 256);
  return `${salt}:${PASSWORD_ITERATIONS}:${hash}`;
}
export async function verifyPasswordHash(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(':');
  if (parts.length !== 3) return false;
  const [salt, iterStr, expected] = parts;
  const iterations = Number(iterStr);
  if (!Number.isFinite(iterations) || iterations <= 0) return false;
  const actual = await pbkdf2(password, salt, iterations, 256);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
export async function createPinVerifier(pin: string): Promise<string> {
  const salt = randomHex(16);
  const hash = await pbkdf2(pin, salt, PIN_ITERATIONS, 256);
  return `${salt}:${hash}`;
}
export async function verifyPinVerifier(pin: string, stored: string): Promise<boolean> {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expected] = parts;
  const actual = await pbkdf2(pin, salt, PIN_ITERATIONS, 256);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
