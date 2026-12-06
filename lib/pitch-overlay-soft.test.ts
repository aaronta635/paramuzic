import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as baseline from "@/lib/pitch-overlay-base";
import { overlayPitchIssues, softCandidatesFromMetrics } from "@/lib/pitch-overlay";
import type { CompareObservations, ScoreJson } from "@/lib/score-model";
import type { HeardPitchNote, SoftPitchCandidate } from "@/lib/pitch-overlay";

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
};

const HB = [
  "G3",
  "G3",
  "A3",
  "G3",
  "C4",
  "B3",
  "G3",
  "G3",
  "A3",
  "G3",
  "D4",
  "C4",
] as const;
const DUR = [0.5, 0.25, 1, 1, 1, 2, 0.5, 0.25, 1, 1, 1, 2];

function hbTutorial(t0 = 1.5): HeardPitchNote[] {
  let t = t0;
  return HB.map((name, i) => {
    const tStart = t;
    const d = DUR[i]! * 0.6;
    t += d;
    return { name, midi: MIDI[name]!, tStart, tEnd: tStart + d * 0.9 };
  });
}

function hbClean2Take(): HeardPitchNote[] {
  const heard = JSON.parse(
    fs.readFileSync(path.join(__dirname, "fixtures/happy-birthday-heard.json"), "utf8"),
  ) as Record<string, HeardPitchNote[]>;
  return heard.clean_2.map((n) => ({ ...n }));
}

function hbFullTutorial(): HeardPitchNote[] {
  const names = [
    "G3",
    "G3",
    "A3",
    "G3",
    "C4",
    "B3",
    "G3",
    "G3",
    "A3",
    "G3",
    "D4",
    "C4",
    "G3",
    "G3",
    "G4",
    "E4",
    "C4",
    "B3",
    "A3",
    "F4",
    "F4",
    "E4",
    "C4",
    "D4",
    "C4",
  ] as const;
  const dur = [0.5, 0.25, 1, 1, 1, 2, 0.5, 0.25, 1, 1, 1, 2, 0.5, 0.25, 1, 1, 1, 1, 2, 0.5, 0.25, 1, 1, 1, 2];
  let t = 1.5;
  return names.map((name, i) => {
    const tStart = t;
    const d = dur[i]! * 0.6;
    t += d;
    return { name, midi: MIDI[name]!, tStart, tEnd: tStart + d * 0.9 };
  });
}

function missingBars(
  lib: { overlayPitchIssues: typeof overlayPitchIssues },
  take: HeardPitchNote[],
  tutorial: HeardPitchNote[],
  soft?: SoftPitchCandidate[],
) {
  return lib
    .overlayPitchIssues(emptyObs, take, hbScore, [], tutorial, { softPitchCandidates: soft })
    .issues.filter((i) => i.type === "melody_note_missing");
}

describe("soft note rescue and ghost expected notes", () => {
  it("rescues a soft repeated G3 that dev still flags without soft candidates", () => {
    const tutorial = hbFullTutorial();
    const take = hbClean2Take();
    const soft: SoftPitchCandidate[] = [{ tStart: 1.695, midi: 55, name: "G3", onset: 0.4, frame: 0.4 }];
    expect(missingBars(baseline, take, tutorial).length).toBeGreaterThan(0);
    expect(missingBars({ overlayPitchIssues }, take, tutorial).length).toBeGreaterThan(0);
    expect(missingBars({ overlayPitchIssues }, take, tutorial, soft)).toHaveLength(0);
  });

  it("still flags a skipped repeated note when no soft candidate exists", () => {
    const tutorial = hbTutorial();
    const takeMissingSecondG = tutorial.filter((_, i) => i !== 1);
    expect(missingBars({ overlayPitchIssues }, takeMissingSecondG, tutorial, []).length).toBeGreaterThan(0);
    const takeMissingSecondGWithWeakSoft = tutorial.filter((_, i) => i !== 1);
    const weak: SoftPitchCandidate[] = [
      { tStart: tutorial[1]!.tStart, midi: 55, name: "G3", onset: 0.35, frame: 0.12 },
    ];
    expect(missingBars({ overlayPitchIssues }, takeMissingSecondGWithWeakSoft, tutorial, weak).length).toBeGreaterThan(
      0,
    );
  });

  it("still flags missing C4 and D4 when soft frames are at or below 0.16", () => {
    const tutorial = hbTutorial();
    for (const skipIdx of [4, 10] as const) {
      const take = tutorial.filter((_, i) => i !== skipIdx);
      const want = tutorial[skipIdx]!;
      const soft: SoftPitchCandidate[] = [
        { tStart: want.tStart, midi: want.midi, name: want.name, onset: 0.35, frame: 0.16 },
      ];
      const bars = missingBars({ overlayPitchIssues }, take, tutorial, soft);
      expect(bars.some((b) => String(b.expected).startsWith(want.name!))).toBe(true);
    }
  });

  it("does not rescue when a same-pitch heard note is only 100ms from the soft peak", () => {
    const tutorial = hbTutorial();
    const secondG = tutorial[1]!;
    const take = [
      { name: "G3", midi: 55, tStart: secondG.tStart, tEnd: secondG.tStart + 0.1 },
      ...tutorial.filter((_, i) => i > 2),
    ];
    const soft: SoftPitchCandidate[] = [
      { tStart: secondG.tStart + 0.1, midi: 55, name: "G3", onset: 0.4, frame: 0.4 },
    ];
    const bars = missingBars({ overlayPitchIssues }, take, tutorial, soft);
    expect(bars.some((b) => String(b.expected).startsWith("G3"))).toBe(true);
  });

  it("behaves like dev when soft candidates are absent from metrics", () => {
    const tutorial = hbTutorial();
    const take = tutorial.filter((_, i) => i !== 2);
    const withoutField = missingBars({ overlayPitchIssues }, take, tutorial);
    expect(softCandidatesFromMetrics({ pitch_notes: take })).toBeUndefined();
    expect(withoutField).toEqual(missingBars({ overlayPitchIssues }, take, tutorial, undefined));
    expect(withoutField).toEqual(missingBars(baseline, take, tutorial));
  });

  it("does not flag a low ghost expected note but still flags melody an octave above", () => {
    const melody = hbTutorial();
    const ghost: HeardPitchNote = { name: "F2", midi: 41, tStart: 0.2, tEnd: 0.5 };
    const tutorial = [ghost, ...melody];
    const take = melody.map((n) => ({ ...n }));
    expect(missingBars({ overlayPitchIssues }, take, tutorial, []).some((b) => String(b.expected).includes("F2"))).toBe(
      false,
    );
    const skipC4Take = take.filter((n) => n.name !== "C4");
    expect(
      missingBars({ overlayPitchIssues }, skipC4Take, tutorial, []).some((b) => String(b.expected).startsWith("C4")),
    ).toBe(true);
  });
});

describe("basic_pitch_notes.py synthetic helpers", () => {
  it("passes unit tests without audio", () => {
    const script = path.join(process.cwd(), "scripts/test_basic_pitch_soft.py");
    const result = spawnSync("python3", [script], { encoding: "utf8" });
    if (result.status !== 0 && /scipy not installed|basic_pitch not installed/.test(result.stderr ?? "")) {
      return;
    }
    expect(result.status).toBe(0);
  });
});