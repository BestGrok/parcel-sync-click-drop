import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { decryptSecret, encryptSecret, maskKey } from "../app/lib/crypto.server";

describe("secret encryption", () => {
  const k = randomBytes(32);
  it("round-trips and uses a fresh IV each time", () => {
    const a = encryptSecret("aaaaaa-bbbb-cccc-dddd-eeeeeeee", k);
    const b = encryptSecret("aaaaaa-bbbb-cccc-dddd-eeeeeeee", k);
    expect(a).not.toBe(b);
    expect(decryptSecret(a, k)).toBe("aaaaaa-bbbb-cccc-dddd-eeeeeeee");
  });
  it("rejects tampering and wrong keys", () => {
    const a = encryptSecret("secret", k);
    const parts = a.split(":");
    parts[3] = Buffer.from("tampered").toString("base64");
    expect(() => decryptSecret(parts.join(":"), k)).toThrow();
    expect(() => decryptSecret(a, randomBytes(32))).toThrow();
  });
  it("masks", () => expect(maskKey("abcd-1234")).toBe("••••-1234"));
});
