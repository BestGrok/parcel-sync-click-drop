import { ClickDropClient } from "../clickdrop/client";
import { ClickDropError } from "../clickdrop/errors";
import { looksLikeApiKey } from "../sync/settingsForm";
import { store } from "./store.server";

/** Validates a merchant's Click & Drop key with a real (read-only) API call before saving it encrypted. */
export async function verifyAndSaveKey(shop: string, raw: string): Promise<string | null> {
  const key = raw.trim();
  if (!looksLikeApiKey(key)) return "That doesn't look like a Click & Drop API key. Copy it from Settings > Integrations > Click & Drop API.";
  try {
    const ok = await new ClickDropClient({ apiKey: key, authScheme: (process.env.CLICKDROP_AUTH_SCHEME as "bearer" | "raw") || "bearer", maxRetries: 1 }).verifyKey();
    if (!ok) return "Click & Drop didn't accept that key. Check you copied the whole key, or create the Click & Drop API integration again.";
  } catch (e) {
    return "Couldn't reach Click & Drop just now (" + (e instanceof ClickDropError && e.status ? "HTTP " + e.status : "network error") + "). Please try again in a minute.";
  }
  await store.setClickDropKey(shop, key);
  return null;
}
