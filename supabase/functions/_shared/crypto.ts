// AES-256-GCM token encryption (ADR-002 section 1).
// Stored format: "v1:<iv_b64>:<ciphertext_b64>" with a fresh 12-byte IV per value.
// Key: TOKEN_ENCRYPTION_KEY env var, 64 hex characters (32 bytes).

const PREFIX = "v1";
const IV_BYTES = 12;

let cachedKey: { hex: string; key: CryptoKey } | null = null;

async function getKey(): Promise<CryptoKey> {
  const hex = (Deno.env.get("TOKEN_ENCRYPTION_KEY") ?? "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error("TOKEN_ENCRYPTION_KEY must be 64 hex characters");
  }
  if (cachedKey && cachedKey.hex === hex) return cachedKey.key;
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  const key = await crypto.subtle.importKey("raw", bytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  cachedKey = { hex, key };
  return key;
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64(str: string): Uint8Array<ArrayBuffer> {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Encrypts a token. An empty string stays empty (empty column). */
export async function encryptToken(plain: string): Promise<string> {
  if (!plain) return "";
  const key = await getKey();
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain));
  return `${PREFIX}:${toBase64(iv)}:${toBase64(new Uint8Array(ct))}`;
}

/** Decrypts a "v1:..." value. An empty string returns "". Throws on bad format, tampering or wrong key. */
export async function decryptToken(stored: string): Promise<string> {
  if (!stored) return "";
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== PREFIX) throw new Error("Unsupported token format");
  let iv: Uint8Array<ArrayBuffer>;
  let ct: Uint8Array<ArrayBuffer>;
  try {
    iv = fromBase64(parts[1]);
    ct = fromBase64(parts[2]);
  } catch {
    throw new Error("Malformed encrypted token");
  }
  if (iv.length !== IV_BYTES || ct.length < 16) throw new Error("Malformed encrypted token");
  const key = await getKey();
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error("Token decryption failed");
  }
}
