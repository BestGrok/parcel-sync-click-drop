import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Merchant Click & Drop API keys are encrypted at rest with AES-256-GCM
// (Shopify protected customer data L1/L2 requires encryption at rest).
// ENCRYPTION_KEY = 32 random bytes, base64. Rotate by re-encrypting all rows.

function key(): Buffer {
  const k = Buffer.from(process.env.ENCRYPTION_KEY ?? "", "base64");
  if (k.length !== 32) throw new Error("ENCRYPTION_KEY must be 32 bytes, base64-encoded");
  return k;
}

export function encryptSecret(plain: string, k: Buffer = key()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), enc.toString("base64")].join(":");
}

export function decryptSecret(token: string, k: Buffer = key()): string {
  const [v, iv, tag, data] = token.split(":");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Unrecognised secret format");
  const d = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
}

/** For UI display only: "••••-1a2b". */
export function maskKey(plain: string): string {
  return "••••-" + plain.slice(-4);
}
