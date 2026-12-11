import { describe, expect, it } from "vitest";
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
  D2: 38,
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

function missingBars(
  take: HeardPitchNote[],
  tutorial: HeardPitchNote[],
  harmonicGhostFilter = true,
) {
  return overlayPitchIssues(emptyObs, take, hbScore, [], tutorial, { harmonicGhostFilter })
    .issues.filter((i) => i.type === "melody_note_missing");
}

describe("harmonic ghost expected notes (pitch-overlay-v14)", () => {
  it("still flags a lone low bass/root that is skipped when it does not coincide with a harmonic melody note", () => {
    const melody = hbMelodyTutorial();
    const root: HeardPitchNote = { name: "E2", midi: 40, tStart: 0.05, tEnd: 0.35 };
    const tutorial = [root, ...melody];
    const take = melody.map((n) => ({ ...n }));
    expect(missingBars(take, tutorial).some((b) => String(b.expected).includes("E2"))).toBe(true);
  });

  it("still flags a low C3 under a high melody when there is no harmonic time overlap", () => {
    const highMelody: HeardPitchNote[] = [
      { name: "G4", midi: 67, tStart: 3.0, tEnd: 3.8 },
      { name: "A4", midi: 69, tStart: 4.0, tEnd: 4.7 },
      { name: "B4", midi: 71, tStart: 5.0, tEnd: 5.7 },
    ];
    const lowC: HeardPitchNote = { name: "C3", midi: 48, tStart: 0.5, tEnd: 1.0 };
    const tutorial = [lowC, ...highMelody];
    const take = highMelody.map((n) => ({ ...n }));
    expect(missingBars(take, tutorial).some((b) => String(b.expected).includes("C3"))).toBe(true);
  });

  it("ignores F2 under C4 when onset and length match the twelfth harmonic artifact", () => {
    const melody = hbMelodyTutorial();
    const c4 = melody.find((n) => n.name === "C4")!;
    const ghost: HeardPitchNote = {
      name: "F2",
      midi: 41,
      tStart: c4.tStart,
      tEnd: c4.tStart + (c4.tEnd! - c4.tStart) * 0.5,
    };
    const tutorial = [...melody, ghost];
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

  it("still flags a skipped melody note when a harmonic ghost is also expected", () => {
    const melody = hbMelodyTutorial();
    const c4 = melody.find((n) => n.name === "C4")!;
    const ghost: HeardPitchNote = {
      name: "F2",
      midi: 41,
      tStart: c4.tStart,
      tEnd: c4.tStart + 0.2,
    };
    const tutorial = [...melody, ghost];
    const take = melody.filter((n) => n.name !== "C4");
    expect(missingBars(take, tutorial).some((b) => String(b.expected).startsWith("C4"))).toBe(true);
  });

  it("matches v13 on a clean tutorial with no far-low expected rows", () => {
    const melody = hbMelodyTutorial();
    const take = melody.map((n) => ({ ...n }));
    expect(missingBars(take, melody, true)).toEqual(missingBars(take, melody, false));
  });
});