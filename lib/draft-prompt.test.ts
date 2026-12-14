import { describe, expect, it } from "vitest";
import { marksMovedSince, metricsForPrompt, recentVoiceSamples } from "@/lib/draft-prompt";
import { routeForDraft } from "@/lib/growth";

describe("metricsForPrompt", () => {
  it("drops the pitch_notes list and keeps the other measures", () => {
    const out = metricsForPrompt({
      duration_s: 31.2,
      silence_ratio: 0.1,
      tempo_bpm: 92,
      pitch_notes: [{ tStart: 1, tEnd: 2, midi: 60, name: "C4" }],
    });
    expect(out).toEqual({ duration_s: 31.2, silence_ratio: 0.1, tempo_bpm: 92 });
    expect(JSON.stringify(out)).not.toContain("pitch_notes");
  });

  it("does not change the stored measures and handles missing ones", () => {
    const original = { tempo_bpm: 90, pitch_notes: [1, 2] };
    metricsForPrompt(original);
    expect(original.pitch_notes).toEqual([1, 2]);
    expect(metricsForPrompt(null)).toBeNull();
    expect(metricsForPrompt(undefined)).toBeNull();
  });
});

describe("recentVoiceSamples", () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({
    text: `sample ${i}`,
    createdAt: new Date(Date.UTC(2026, 0, 1 + i)),
  }));

  it("keeps the newest few, newest first", () => {
    const picked = recentVoiceSamples([...rows].reverse(), 8);
    expect(picked).toHaveLength(8);
    expect(picked[0]).toBe("sample 39");
    expect(picked[7]).toBe("sample 32");
  });

  it("returns everything when there are fewer than the limit", () => {
    expect(recentVoiceSamples(rows.slice(0, 3), 8)).toHaveLength(3);
    expect(recentVoiceSamples(rows, 0)).toEqual([]);
  });
});

describe("marksMovedSince", () => {
  const facts = (verdictAt: string | null) => ({
    confidence: 0.8,
    issues: [{ type: "pitch", tStart: 1, expected: "G", observed: "A", verdict: "correct_and_send", verdictAt }],
  });

  it("is false when no mark changed", () => {
    expect(marksMovedSince(facts("2026-12-14T00:00:00.000Z"), facts("2026-12-14T00:00:00.000Z"))).toBe(false);
  });

  it("is true when a mark changed after the facts were read", () => {
    expect(marksMovedSince(facts("2026-12-14T00:00:00.000Z"), facts("2026-12-14T00:00:09.000Z"))).toBe(true);
  });
});

describe("routeForDraft", () => {
  const direct = { aiDirectUnlockedAt: new Date("2026-10-01T00:00:00.000Z"), confidence: 0.95 };

  it("sends an early letter to the tutor even on a piece that sends on its own", () => {
    expect(routeForDraft({ ...direct, early: true })).toBe("teacher");
  });

  it("keeps the existing routing for a letter the tutor asked for", () => {
    expect(routeForDraft(direct)).toBe("ai_direct");
    expect(routeForDraft({ aiDirectUnlockedAt: null, confidence: 0.99 })).toBe("teacher");
  });
});
