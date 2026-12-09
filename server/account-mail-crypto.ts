import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

function key(secret: string) {
  if (secret.length < 32) throw new Error("Account mail encryption is not configured");
  return createHash("sha256").update(secret).digest();
}
export function sealAccountMail(value: unknown, id: string, secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(secret), iv);
  cipher.setAAD(Buffer.from(id));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}
export function openAccountMail<T>(value: string, id: string, secret: string): T {
  const bytes = Buffer.from(value, "base64url");
  if (bytes.length < 29) throw new Error("Invalid encrypted mail");
  const cipher = createDecipheriv("aes-256-gcm", key(secret), bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(id)); cipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString("utf8")) as T;
}
