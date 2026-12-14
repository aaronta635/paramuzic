import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  submission: { findUnique: vi.fn(), update: vi.fn() },
  analysis: { findFirst: vi.fn() },
  draft: { create: vi.fn() },
  event: { create: vi.fn() },
}));
const generateGeminiText = vi.hoisted(() => vi.fn());
const sendApprovedDraft = vi.hoisted(() => vi.fn());
const enqueueJob = vi.hoisted(() => vi.fn());

vi.mock("../lib/prisma", () => ({ prisma }));
vi.mock("../lib/jobs", () => ({ enqueueJob }));
vi.mock("../lib/catalog", () => ({ getReadyPieceModel: vi.fn(async () => null) }));
vi.mock("../lib/gemini", () => ({
  geminiClient: () => ({}),
  geminiCostCents: () => 1,
  geminiDraftModel: () => "gemini-test",
  generateGeminiText,
}));
vi.mock("../lib/rag", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/rag")>()),
  retrieveDraftContext: vi.fn(async () => ({
    pieceReplies: [],
    similarReplies: [],
    previousText: null,
    scoreHints: [],
  })),
}));
vi.mock("../lib/growth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/growth")>()),
  sendApprovedDraft,
}));

import { runDraft } from "./draft";

const facts = (blockedAt: string | null = null) => ({
  overallFit: 0.5,
  confidence: 0.8,
  positives: [],
  nextPractice: "slow down",
  issues: [
    { type: "pitch", bar: null, tStart: 1, tEnd: null, expected: "B3", observed: "A#2", confidence: 0.9, verdict: "correct_and_send", verdictAt: "2026-12-14T00:00:01.000Z" },
    { type: "pitch", bar: null, tStart: 4, tEnd: null, expected: "G#4", observed: "F#4", confidence: 0.9, verdict: "wrong_alignment", verdictAt: blockedAt ?? "2026-12-14T00:00:02.000Z" },
  ],
});

function takeRow(over: { aiDirectUnlockedAt?: Date | null; confidence?: number } = {}) {
  return {
    id: "sub-1",
    kind: "take",
    status: "new",
    pieceId: "piece-1",
    studentId: "st-1",
    confidence: over.confidence ?? 0.95,
    student: { name: "An", approvedAt: new Date("2026-10-01T00:00:00.000Z") },
    piece: {
      title: "Easy 1",
      note: null,
      demo: false,
      teacherId: "teacher-1",
      aiDirectUnlockedAt: over.aiDirectUnlockedAt ?? null,
      teacher: {
        feedbackLocale: "en",
        voiceSamples: Array.from({ length: 8 }, (_, i) => ({ text: `voice ${i}`, createdAt: new Date(Date.UTC(2026, 11, 1 + i)) })),
      },
    },
    analyses: [
      {
        observationsJson: facts(),
        metricsJson: { duration_s: 30, tempo_bpm: 90, silence_ratio: 0.1, pitch_notes: [{ tStart: 1, tEnd: 2, midi: 60, name: "C4" }] },
      },
    ],
  };
}

beforeEach(() => {
  for (const group of [prisma.submission, prisma.analysis, prisma.draft, prisma.event]) {
    for (const fn of Object.values(group)) (fn as ReturnType<typeof vi.fn>).mockReset();
  }
  generateGeminiText.mockReset();
  sendApprovedDraft.mockReset();
  enqueueJob.mockReset();
  prisma.submission.findUnique.mockResolvedValue(takeRow());
  prisma.analysis.findFirst.mockResolvedValue({ observationsJson: facts() });
  generateGeminiText.mockResolvedValue({
    text: "Hello An, I heard An play Easy 1. Around 0:01 the note was off, so slow it down.",
    usage: { inputTokens: 100, outputTokens: 60 },
    model: "gemini-test",
  });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

describe("runDraft prompt", () => {
  it("leaves pitch_notes out of the measures and asks for only the newest 8 voice samples", async () => {
    await runDraft("sub-1");

    const include = prisma.submission.findUnique.mock.calls[0][0].include;
    expect(include.piece.include.teacher.include.voiceSamples).toEqual({
      where: { active: true },
      orderBy: { createdAt: "desc" },
      take: 8,
    });
    const prompt = generateGeminiText.mock.calls[0][0].userText as string;
    expect(prompt).toContain('"tempo_bpm":90');
    expect(prompt).not.toContain("pitch_notes");
    expect(prompt).not.toContain('"midi"');
    expect(prompt.match(/- voice \d/g)).toHaveLength(8);
  });
});

describe("runDraft false-fact check", () => {
  it("replaces a letter that names a moment the tutor marked false", async () => {
    generateGeminiText.mockResolvedValue({
      text: "Hello An, around 0:04 you played F#4 instead of G#4.",
      usage: { inputTokens: 100, outputTokens: 60 },
      model: "gemini-test",
    });

    await runDraft("sub-1");

    const written = prisma.draft.create.mock.calls[0][0].data;
    expect(written.model).toBe("gemini-test+sendable-only");
    expect(written.text).not.toContain("F#4");
    expect(written.text).toContain("B3");
  });

  it("keeps a letter that only names the moments the tutor kept", async () => {
    await runDraft("sub-1");
    expect(prisma.draft.create.mock.calls[0][0].data.model).toBe("gemini-test");
  });
});

describe("runDraft early drafts are never sent", () => {
  const direct = { aiDirectUnlockedAt: new Date("2026-10-01T00:00:00.000Z"), confidence: 0.95 };

  it("only writes the draft for the tutor, even on a piece that sends on its own", async () => {
    prisma.submission.findUnique.mockResolvedValue(takeRow(direct));

    await runDraft("sub-1", { early: true });

    expect(prisma.draft.create).toHaveBeenCalledOnce();
    expect(sendApprovedDraft).not.toHaveBeenCalled();
    expect(prisma.submission.update.mock.calls[0][0].data).toMatchObject({ route: "teacher", status: "drafted" });
  });

  it("keeps today's behaviour when the tutor asked for the letter on a piece that sends on its own", async () => {
    prisma.submission.findUnique.mockResolvedValue(takeRow(direct));

    await runDraft("sub-1");

    expect(sendApprovedDraft).toHaveBeenCalledOnce();
    expect(prisma.submission.update.mock.calls[0][0].data).toMatchObject({ route: "ai_direct" });
  });

  it("an ordinary piece goes to the tutor either way", async () => {
    await runDraft("sub-1", { early: true });
    await runDraft("sub-1");
    expect(sendApprovedDraft).not.toHaveBeenCalled();
  });
});

describe("runDraft when a mark changes while the letter is written", () => {
  it("does not save that letter and queues a new one", async () => {
    prisma.analysis.findFirst.mockResolvedValue({ observationsJson: facts("2026-12-14T00:00:30.000Z") });

    await runDraft("sub-1", { early: true });

    expect(prisma.draft.create).not.toHaveBeenCalled();
    expect(enqueueJob).toHaveBeenCalledWith("draft", { submissionId: "sub-1", early: true, stale: 1 }, "sub-1");
  });

  it("gives up after a few rewrites", async () => {
    prisma.analysis.findFirst.mockResolvedValue({ observationsJson: facts("2026-12-14T00:00:30.000Z") });

    await expect(runDraft("sub-1", { stale: 2 })).rejects.toThrow(/marks keep changing/);
    expect(enqueueJob).not.toHaveBeenCalled();
    expect(prisma.draft.create).not.toHaveBeenCalled();
  });
});
