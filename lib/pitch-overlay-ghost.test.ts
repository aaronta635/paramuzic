import { describe, expect, it } from "vitest";
import * as baseline from "@/lib/pitch-overlay-base";
import { overlayPitchIssues } from "@/lib/pitch-overlay";
import type { CompareObservations, ScoreJson } from "@/lib/score-model";
import type { HeardPitchNote } from "@/lib/pitch-overlay";

const emptyObs: CompareObservations = {
  overallFit: 0.7,
  confidence: 0.8,
  positives: [],
  nextPractice: "",
  issues: [],
};

const hbScore: ScoreJson = {
  title: "Happy Birthday",
  key: "C",
  tempoBpm: 100,
  timeSignature: "4/4",
  barCount: 0,
  sections: [{ name: "Melody", startBar: 1, endBar: 4, chords: [], melodyNotes: [], lyrics: null }],
  techniqueFocus: [],
  commonMistakes: [],
};

const MIDI: Record<string, number> = {
  G3: 55,
  A3: 57,
  B3: 59,
  C4: 60,
  D4: 62,
  E4: 64,
  F4: 65,
  G4: 67,
  F2: 41,
  E2: 40,
  G2: 43,
  C3: 48,
};

function hbMelodyTutorial(t0 = 0.5): HeardPitchNote[] {
  const HB = ["G3", "G3", "A3", "G3", "C4", "B3", "G3", "A3", "G3", "D4", "C4"] as const;
  const DUR = [0.5, 0.25, 1, 1, 1, 2, 0.5, 1, 1, 1, 2];
  let t = t0;
  return HB.map((name, i) => {
    const tStart = t;
    const d = DUR[i]! * 0.6;
    t += d;
    return { name, midi: MIDI[name]!, tStart, tEnd: tStart + d * 0.9 };
  });
}

function missingBars(take: HeardPitchNote[], tutorial: HeardPitchNote[]) {
  return overlayPitchIssues(emptyObs, take, hbScore, [], tutorial)
    .issues.filter((i) => i.type === "melody_note_missing");
}

describe("ghost expected notes (pitch-overlay-v14)", () => {
  it("ignores a lone F2 expected under the Happy Birthday melody", () => {
    const melody = hbMelodyTutorial();
    const ghost: HeardPitchNote = { name: "F2", midi: 41, tStart: 0.2, tEnd: 0.5 };
    const tutorial = [ghost, ...melody];
    const take = melody.map((n) => ({ ...n }));
    expect(missingBars(take, tutorial).some((b) => String(b.expected).includes("F2"))).toBe(false);
  });

  it("still flags a missed note in a real low bass line in the expected sequence", () => {
    const melody = hbMelodyTutorial(2);
    const bass: HeardPitchNote[] = [
      { name: "E2", midi: 40, tStart: 0.2, tEnd: 0.8 },
      { name: "G2", midi: 43, tStart: 0.9, tEnd: 1.4 },
      { name: "C3", midi: 48, tStart: 1.5, tEnd: 2.0 },
    ];
    const tutorial = [...bass, ...melody];
    const take = [...bass.slice(1), ...melody];
    expect(missingBars(take, tutorial).some((b) => String(b.expected).includes("E2"))).toBe(true);
  });

  it("still flags a skipped melody note when a lone ghost is also expected", () => {
    const melody = hbMelodyTutorial();
    const ghost: HeardPitchNote = { name: "F2", midi: 41, tStart: 0.15, tEnd: 0.4 };
    const tutorial = [ghost, ...melody];
    const take = melody.filter((n) => n.name !== "C4");
    expect(missingBars(take, tutorial).some((b) => String(b.expected).startsWith("C4"))).toBe(true);
  });

  it("does not treat v13 baseline differently on melody-only compare for an all-heard take", () => {
    const tutorial = hbMelodyTutorial();
    const take = tutorial.map((n) => ({ ...n }));
    const base = baseline.overlayPitchIssues(emptyObs, take, hbScore, [], tutorial).issues.filter(
      (i) => i.type === "melody_note_missing",
    ).length;
    const v14 = missingBars(take, tutorial).length;
    expect(v14).toBe(base);
  });
});