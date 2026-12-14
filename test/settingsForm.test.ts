import { describe, expect, it } from "vitest";
import { formatServiceRules, looksLikeApiKey, parseServiceRules, parseSettingsForm } from "../app/lib/sync/settingsForm";

function fd(entries: [string, string][]) {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
}

describe("service rules", () => {
  it("parses and round-trips", () => {
    const { rules, errors } = parseServiceRules("Tracked 24 => tpn24 smallParcel\n# comment\nSpecial Delivery => SD1\n");
    expect(errors).toEqual([]);
    expect(rules).toEqual([
      { match: "Tracked 24", serviceCode: "TPN24", packageFormat: "smallParcel" },
      { match: "Special Delivery", serviceCode: "SD1" },
    ]);
    expect(formatServiceRules(rules)).toBe("Tracked 24 => TPN24 smallParcel\nSpecial Delivery => SD1");
  });
  it("reports bad lines", () => {
    expect(parseServiceRules("nonsense").errors[0]).toContain("Line 1");
    expect(parseServiceRules("a => B box").errors[0]).toContain("unknown package format");
  });
});

describe("parseSettingsForm", () => {
  it("parses a full form, including the 'don't overwrite C&D products' switch and locations", () => {
    const r = parseSettingsForm(
      fd([
        ["autoSync", "on"],
        ["useClickDropProductLibrary", "on"],
        ["locationIds", "gid://shopify/Location/1"],
        ["locationIds", "gid://shopify/Location/2"],
        ["fallbackItemWeightGrams", "100"],
        ["packagingWeightGrams", "20"],
        ["defaultPackageFormat", "largeLetter"],
        ["serviceRules", "Tracked 48 => TPS48"],
        ["skipTags", "collect, wholesale"],
        ["alertEmail", "me@shop.co.uk"],
        ["defaultOriginCountry", "gb"],
        ["customsCategory", "gift"],
        ["notifyCustomerOnFulfil", "on"],
        ["sendRecipientEmail", "on"],
        ["iossNumber", "im1234567890"],
        ["backfillFrom", "2025-06-01"],
      ]),
      undefined,
      new Date("2026-12-14T12:00:00Z"),
    );
    expect(r.errors).toEqual([]);
    expect(r.autoSync).toBe(true);
    expect(r.alertEmail).toBe("me@shop.co.uk");
    expect(r.backfillFrom?.toISOString()).toBe("2025-06-01T00:00:00.000Z");
    expect(r.settings).toMatchObject({
      useClickDropProductLibrary: true,
      locationIds: ["gid://shopify/Location/1", "gid://shopify/Location/2"],
      fallbackItemWeightGrams: 100,
      packagingWeightGrams: 20,
      defaultPackageFormat: "largeLetter",
      skipTags: ["collect", "wholesale"],
      defaultOriginCountry: "GB",
      customsCategory: "gift",
      notifyCustomerOnFulfil: true,
      sendRecipientEmail: true,
      sendRecipientPhone: false,
      fulfilWithoutTracking: false,
      iossNumber: "IM1234567890",
    });
  });
  it("collects validation errors", () => {
    const r = parseSettingsForm(
      fd([
        ["referencePrefix", "TOO-LONG-PREFIX"],
        ["fallbackItemWeightGrams", "-5"],
        ["alertEmail", "nope"],
        ["defaultOriginCountry", "United Kingdom"],
        ["iossNumber", "123"],
        ["backfillFrom", "2030-01-01"],
      ]),
      undefined,
      new Date("2026-12-14T12:00:00Z"),
    );
    expect(r.errors).toHaveLength(6);
  });
  it("api key shape", () => {
    expect(looksLikeApiKey("aaaaaa-bbbb-cccc-dddd-eeeeeeee")).toBe(true);
    expect(looksLikeApiKey("short")).toBe(false);
    expect(looksLikeApiKey("has spaces in it which is wrong")).toBe(false);
  });
});
