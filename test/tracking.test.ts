import { describe, expect, it } from "vitest";
import { decideFulfilments, trackingNumbersFor, carrierFor, trackingUrl } from "../app/lib/sync/tracking";

describe("tracking", () => {
  it("prefers package numbers over a _CON consignment number", () => {
    expect(
      trackingNumbersFor({
        orderIdentifier: 1,
        createdOn: "x",
        trackingNumber: "IJ003350028GB_CON",
        packages: [{ packageNumber: 1, trackingNumber: "IJ003350028GB" }, { packageNumber: 2, trackingNumber: "IJ003350031GB" }],
      }),
    ).toEqual(["IJ003350028GB", "IJ003350031GB"]);
    expect(trackingNumbersFor({ orderIdentifier: 1, createdOn: "x", trackingNumber: "AB123456789GB_CON" })).toEqual(["AB123456789GB"]);
  });

  it("decides fulfilments", () => {
    const acts = decideFulfilments(
      [
        { orderIdentifier: 1, orderReference: "1001", createdOn: "x" }, // not printed
        { orderIdentifier: 2, orderReference: "1002", createdOn: "x", printedOn: "2026-12-14T14:00:00Z", trackingNumber: "TT123456789GB" },
        { orderIdentifier: 3, orderReference: "1003", createdOn: "x", shippedOn: "2026-12-14T15:00:00Z" }, // untracked
      ],
      { fulfilWithoutTracking: false },
    );
    expect(acts.map((a) => a.orderIdentifier)).toEqual([2]);
    expect(acts[0]).toMatchObject({ company: "Royal Mail", trackingNumbers: ["TT123456789GB"] });
    expect(acts[0].urls[0]).toBe("https://www.royalmail.com/track-your-item#/tracking-results/TT123456789GB");

    const withUntracked = decideFulfilments([{ orderIdentifier: 3, createdOn: "x", shippedOn: "y" }], { fulfilWithoutTracking: true });
    expect(withUntracked).toHaveLength(1);
    expect(withUntracked[0].trackingNumbers).toEqual([]);
  });

  it("detects Parcelforce-style numbers", () => {
    expect(carrierFor("AB1234567")).toBe("Parcelforce");
    expect(carrierFor("AB123456789GB")).toBe("Royal Mail");
    expect(trackingUrl("AB1234567")).toContain("parcelforce.com");
  });
});
