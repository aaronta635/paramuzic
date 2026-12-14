import { beforeEach, describe, expect, it, vi } from "vitest";
import { SAI_REASONS } from "@/lib/score-model";

const enqueueDraftWhenReady = vi.hoisted(() => vi.fn());
const analysis = vi.hoisted(() => ({ findUnique: vi.fn(), update: vi.fn() }));
const teacherSubmission = vi.hoisted(() => vi.fn());
const logEvent = vi.hoisted(() => vi.fn());

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/teacher-cache", () => ({ revalidateTeacherHotPath: vi.fn() }));
vi.mock("@/lib/student-cache", () => ({ revalidateStudentHotPath: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  newPieceCode: vi.fn(),
  requireAdmin: vi.fn(async () => false),
  requireTeacher: vi.fn(async () => ({ id: "teacher-1" })),
  signOutTeacher: vi.fn(),
}));
vi.mock("@/lib/events", () => ({ logEvent }));
vi.mock("@/lib/growth", () => ({ maybeRelockAiDirect: vi.fn(), maybeUnlockAiDirect: vi.fn() }));
vi.mock("@/lib/student-mail", () => ({ notifyReply: vi.fn() }));
vi.mock("@/lib/jobs", () => ({ enqueueAnalyzeIfApproved: vi.fn(), enqueueDraftWhenReady }));
vi.mock("@/lib/catalog", () => ({ enqueueTrainPiece: vi.fn(), linkPieceAssets: vi.fn() }));
vi.mock("@/lib/deletion", () => ({ deleteTeacherTake: vi.fn() }));
vi.mock("@/lib/scope", () => ({ teacherSubmission }));
vi.mock("@/lib/prisma", () => {
  const tx = { $queryRaw: vi.fn(), analysis };
  return { prisma: { analysis, $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) } };
});

import { setIssueVerdict } from "@/app/teacher/actions";

function issue(index: number, verdict: string | null) {
  return {
    type: "pitch",
    bar: null,
    tStart: index + 1,
    tEnd: null,
    expected: `E${index}`,
    observed: `F${index}`,
    confidence: 0.9,
    verdict,
    verdictAt: verdict ? "2026-12-14T00:00:00.000Z" : null,
  };
}

function stored(verdicts: (string | null)[]) {
  return { overallFit: 0.5, confidence: 0.8, positives: [], nextPractice: "", issues: verdicts.map((v, i) => issue(i, v)) };
}

let db: ReturnType<typeof stored>;

beforeEach(() => {
  enqueueDraftWhenReady.mockReset();
  enqueueDraftWhenReady.mockResolvedValue({ job: { id: "job-1" }, skip: null });
  analysis.findUnique.mockReset();
  analysis.update.mockReset();
  logEvent.mockReset();
  db = stored([null, null]);
  teacherSubmission.mockImplementation(async () => ({
    id: "sub-1",
    pieceId: "piece-1",
    studentId: "st-1",
    analyses: [{ id: "an-1", observationsJson: db, metricsJson: null }],
  }));
  analysis.findUnique.mockImplementation(async () => ({ id: "an-1", observationsJson: db }));
  analysis.update.mockImplementation(async ({ data }: { data: { observationsJson: typeof db } }) => {
    db = data.observationsJson;
  });
});

describe("setIssueVerdict", () => {
  it.each(SAI_REASONS)("stores the reason %s exactly and it reads back the same", async (reason) => {
    await setIssueVerdict({ submissionId: "sub-1", issueIndex: 1, verdict: reason });
    expect(db.issues[1].verdict).toBe(reason);
    expect(db.issues[0].verdict).toBeNull();
  });

  it("keeps the later reason when the reason is changed", async () => {
    await setIssueVerdict({ submissionId: "sub-1", issueIndex: 0, verdict: "wrong_detection" });
    await setIssueVerdict({ submissionId: "sub-1", issueIndex: 0, verdict: "wrong_alignment" });
    expect(db.issues[0].verdict).toBe("wrong_alignment");
  });

  it("refuses a mark it does not know instead of storing it", async () => {
    const result = await setIssueVerdict({ submissionId: "sub-1", issueIndex: 0, verdict: "bad_alignment" as never });
    expect(result).toEqual({ error: "bad_verdict" });
    expect(analysis.update).not.toHaveBeenCalled();
    expect(enqueueDraftWhenReady).not.toHaveBeenCalled();
  });

  it("does not start the letter while a moment is still unmarked", async () => {
    const result = await setIssueVerdict({ submissionId: "sub-1", issueIndex: 0, verdict: "correct_and_send" });
    expect(result).toMatchObject({ ok: true, draftQueued: false });
    expect(enqueueDraftWhenReady).not.toHaveBeenCalled();
  });

  it("starts the letter once the last moment is marked, as an early draft", async () => {
    db = stored(["correct_and_send", null]);
    const result = await setIssueVerdict({ submissionId: "sub-1", issueIndex: 1, verdict: "wrong_alignment" });
    expect(result).toMatchObject({ ok: true, draftQueued: true });
    expect(enqueueDraftWhenReady).toHaveBeenCalledOnce();
    expect(enqueueDraftWhenReady).toHaveBeenCalledWith("sub-1", { early: true });
  });

  it("reports no letter queued when the website decides not to (a letter exists, or the piece sends on its own)", async () => {
    enqueueDraftWhenReady.mockResolvedValue({ job: null, skip: "early_direct_piece" });
    db = stored(["correct_and_send", null]);
    const result = await setIssueVerdict({ submissionId: "sub-1", issueIndex: 1, verdict: "correct_and_send" });
    expect(result).toMatchObject({ ok: true, draftQueued: false });
  });

  it("does not start a letter when a mark is cleared", async () => {
    db = stored(["correct_and_send", "correct_and_send"]);
    const result = await setIssueVerdict({ submissionId: "sub-1", issueIndex: 1, verdict: null });
    expect(result).toMatchObject({ ok: true, draftQueued: false });
    expect(enqueueDraftWhenReady).not.toHaveBeenCalled();
  });

  it("still saves the mark when starting the letter fails", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    enqueueDraftWhenReady.mockRejectedValue(new Error("db down"));
    db = stored(["correct_and_send", null]);
    const result = await setIssueVerdict({ submissionId: "sub-1", issueIndex: 1, verdict: "unsure" });
    expect(result).toMatchObject({ ok: true, draftQueued: false });
    expect(db.issues[1].verdict).toBe("unsure");
    quiet.mockRestore();
  });
});
