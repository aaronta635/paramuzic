import { describe, expect, it } from "vitest";
import { formatDay, formatTakeWhen, formatWhen } from "@/lib/when";

const evening = new Date("2026-09-24T18:30:00.000Z");

describe("formatWhen", () => {
  it("keeps the stored UTC clock time", () => {
    expect(formatWhen(evening, "en")).toContain("18:30");
  });

  it("leads with the day in Vietnamese too", () => {
    expect(formatWhen(evening, "vi").startsWith("24")).toBe(true);
  });

  it("writes day and month without a year", () => {
    expect(formatDay(evening, "en")).toMatch(/^24 Sept?$/);
  });
});

// 2:24 PM in Sydney (AEDT, UTC+11) on 18 Dec 2026.
const uploaded = new Date("2026-12-18T03:24:00.000Z");

describe("formatTakeWhen", () => {
  it("shows a UTC upload as Sydney local 12-hour time in English", () => {
    expect(formatTakeWhen(uploaded, "en", "Australia/Sydney")).toBe("18 Dec, 2:24 PM");
    expect(formatTakeWhen(uploaded, "en")).toBe("18 Dec, 2:24 PM");
    expect(formatWhen(uploaded, "en")).toBe("18 Dec · 03:24");
  });

  it("shows a clean Vietnamese date and 12-hour time", () => {
    expect(formatTakeWhen(uploaded, "vi", "Australia/Sydney")).toBe("18 thg 12, 2:24 CH");
  });

  it("follows the viewer's own time zone, including the date", () => {
    expect(formatTakeWhen(uploaded, "en", "UTC")).toBe("18 Dec, 3:24 AM");
    expect(formatTakeWhen(uploaded, "en", "America/Los_Angeles")).toBe("17 Dec, 7:24 PM");
    expect(formatTakeWhen(new Date("2026-06-18T04:24:00.000Z"), "en", "Australia/Sydney")).toBe("18 Jun, 2:24 PM");
  });
});
