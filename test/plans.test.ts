import { describe, expect, it } from "vitest";
import { PLANS, backfillLabel, clampBackfillFrom, planByName } from "../app/lib/billing/plans";

const now = new Date("2026-12-14T12:00:00Z");

describe("plans", () => {
  it("Free: in-app alerts, 30-day backfill; Standard/Pro: email alerts, any age", () => {
    expect(PLANS.map((p) => [p.name, p.emailAlerts, p.backfillDays])).toEqual([
      ["Free", false, 30],
      ["Standard", true, null],
      ["Pro", true, null],
    ]);
  });
  it("unknown or missing plan names fall back to Free", () => {
    expect(planByName(null).name).toBe("Free");
    expect(planByName("Enterprise").name).toBe("Free");
    expect(planByName(" standard ").name).toBe("Standard");
  });
  it("clampBackfillFrom", () => {
    const old = new Date("2024-01-01T00:00:00Z");
    expect(clampBackfillFrom(planByName("Free"), old, now)).toEqual({ from: new Date("2026-11-14T12:00:00Z"), clamped: true });
    expect(clampBackfillFrom(planByName("Free"), new Date("2026-12-10T00:00:00Z"), now).clamped).toBe(false);
    expect(clampBackfillFrom(planByName("Standard"), old, now)).toEqual({ from: old, clamped: false });
  });
  it("feature text matches the gates", () => {
    expect(planByName("Free").features).toContain("In-app health alerts");
    expect(planByName("Free").features).toContain("Backfill orders from the last 30 days");
    expect(planByName("Free").features.join(" ")).not.toMatch(/email/i);
    expect(planByName("Standard").features).toEqual(expect.arrayContaining(["Email alerts", "Backfill orders of any age"]));
    expect(backfillLabel(planByName("Free"))).toContain("last 30 days");
    expect(backfillLabel(planByName("Pro"))).toContain("any age");
  });
  it("LISTING.md and DEPLOY.md quote the plan features exactly", async () => {
    const { readFileSync } = await import("node:fs");
    const listing = readFileSync(new URL("../LISTING.md", import.meta.url), "utf8");
    const deploy = readFileSync(new URL("../DEPLOY.md", import.meta.url), "utf8");
    for (const p of PLANS) {
      const line = p.features.join(" · ");
      expect(listing).toContain(line);
      expect(deploy).toContain(line);
    }
  });
});
