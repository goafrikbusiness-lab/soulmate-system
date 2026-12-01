// Chiffrement AES-GCM des clés (Ozon, YouCan) + hash des mots de passe (PBKDF2, compatible Workers).
const enc = new TextEncoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function aesKey(secret: string) {
  const h = await crypto.subtle.digest("SHA-256", enc.encode(secret));
  return crypto.subtle.importKey("raw", h, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function encrypt(text: string, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(secret), enc.encode(text)));
  return b64(iv) + "." + b64(ct);
}
export async function decrypt(blob: string, secret: string) {
  const [iv, ct] = blob.split(".");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) as BufferSource }, await aesKey(secret), unb64(ct));
  return new TextDecoder().decode(pt);
}
async function pbkdf2(pw: string, salt: Uint8Array) {
  const k = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: 100000 }, k, 256));
}
export async function hashPassword(pw: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return b64(salt) + "." + b64(await pbkdf2(pw, salt));
}
export async function verifyPassword(pw: string, stored: string) {
  const [s, h] = stored.split(".");
  const got = b64(await pbkdf2(pw, unb64(s)));
  return got.length === h.length && got === h;
}
export const randomToken = () => b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g, "x");
