import { beforeEach, describe, expect, it, vi } from "vitest";

const submission = vi.hoisted(() => ({ findUnique: vi.fn(), findMany: vi.fn() }));
const job = vi.hoisted(() => ({
  updateMany: vi.fn(),
  findMany: vi.fn(),
  findFirst: vi.fn(),
  create: vi.fn(),
}));

const getReadyPieceModel = vi.hoisted(() => vi.fn());

const queryRaw = vi.hoisted(() => vi.fn());
const wakeCloudWorker = vi.hoisted(() => vi.fn());

vi.mock("@/lib/cloud-worker", () => ({ wakeCloudWorker }));
vi.mock("@/lib/prisma", () => {
  const tx = { submission, job, $executeRaw: queryRaw };
  return { prisma: { submission, job, $executeRaw: queryRaw, $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) } };
});
vi.mock("@/lib/catalog", () => ({ getReadyPieceModel }));

import {
  enqueueAnalyzeIfApproved,
  enqueueDraftWhenReady,
  enqueueTakesNeedingCompare,
  MAX_JOB_ATTEMPTS,
  pieceTrainKeepsFailing,
  reclaimStaleJobs,
  trainKeepsFailing,
} from "@/lib/jobs";

beforeEach(() => {
  submission.findUnique.mockReset();
  submission.findMany.mockReset();
  job.updateMany.mockReset();
  job.findFirst.mockReset();
  job.findMany.mockReset();
  job.create.mockReset();
  queryRaw.mockReset();
  wakeCloudWorker.mockReset();
});

describe("reclaimStaleJobs", () => {
  it("fails stuck jobs that used every attempt and requeues the rest", async () => {
    job.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 2 });

    await expect(reclaimStaleJobs()).resolves.toBe(2);

    const [exhausted, requeue] = job.updateMany.mock.calls.map(([args]) => args);
    expect(exhausted.where).toMatchObject({ status: "running", attempts: { gte: MAX_JOB_ATTEMPTS } });
    expect(exhausted.data.status).toBe("failed");
    expect(requeue.where).toMatchObject({ status: "running", attempts: { lt: MAX_JOB_ATTEMPTS } });
    expect(requeue.data).toEqual({ status: "pending" });
  });

  it("leaves failed jobs alone", async () => {
    job.updateMany.mockResolvedValue({ count: 0 });

    await reclaimStaleJobs();

    for (const [args] of job.updateMany.mock.calls) {
      expect(args.where.status).toBe("running");
    }
  });
});

describe("trainKeepsFailing", () => {
  it("is true only when the last three train jobs all failed", () => {
    expect(trainKeepsFailing(["failed", "failed", "failed"])).toBe(true);
    expect(trainKeepsFailing(["failed", "failed"])).toBe(false);
    expect(trainKeepsFailing(["done", "failed", "failed", "failed"])).toBe(false);
    expect(trainKeepsFailing(["failed", "failed", "done"])).toBe(false);
  });

  it("reads this piece's newest train jobs", async () => {
    job.findMany.mockResolvedValueOnce([{ status: "failed" }, { status: "failed" }, { status: "failed" }]);

    await expect(pieceTrainKeepsFailing("piece-1")).resolves.toBe(true);
    expect(job.findMany.mock.calls[0][0]).toMatchObject({
      where: { type: "train_piece", payload: { path: ["pieceId"], equals: "piece-1" } },
      orderBy: { createdAt: "desc" },
    });
  });
});

describe("enqueueAnalyzeIfApproved", () => {
  it("reuses a pending or running analyze job", async () => {
    submission.findUnique.mockResolvedValueOnce({
      id: "sub-1",
      student: { approvedAt: new Date("2026-10-22") },
      piece: { demo: false },
    });
    const open = { id: "job-open", status: "running" };
    job.findFirst.mockResolvedValueOnce(open);

    await expect(enqueueAnalyzeIfApproved("sub-1")).resolves.toEqual(open);
    expect(job.create).not.toHaveBeenCalled();
  });

  it("creates one analyze job when none is open", async () => {
    submission.findUnique.mockResolvedValueOnce({
      id: "sub-1",
      student: { approvedAt: new Date("2026-10-22") },
      piece: { demo: false },
    });
    job.findFirst.mockResolvedValueOnce(null);
    job.create.mockResolvedValueOnce({ id: "job-new", status: "pending" });

    await expect(enqueueAnalyzeIfApproved("sub-1")).resolves.toMatchObject({ id: "job-new" });
    expect(job.create).toHaveBeenCalledWith({
      data: { type: "analyze", payload: { submissionId: "sub-1" }, submissionId: "sub-1" },
    });
  });

  it("skips unapproved students", async () => {
    submission.findUnique.mockResolvedValueOnce({
      id: "sub-1",
      student: { approvedAt: null },
      piece: { demo: false },
    });

    await expect(enqueueAnalyzeIfApproved("sub-1")).resolves.toBeNull();
    expect(job.findFirst).not.toHaveBeenCalled();
    expect(job.create).not.toHaveBeenCalled();
  });

  it("queues a demo take that has not been approved", async () => {
    submission.findUnique.mockResolvedValueOnce({
      id: "sub-1",
      student: { approvedAt: null },
      piece: { demo: true },
    });
    job.findFirst.mockResolvedValueOnce(null);
    job.create.mockResolvedValueOnce({ id: "job-demo", status: "pending" });

    await expect(enqueueAnalyzeIfApproved("sub-1")).resolves.toMatchObject({ id: "job-demo" });
  });
});

describe("enqueueDraftWhenReady", () => {
  const readyFacts = {
    confidence: 0.8,
    issues: [{ tStart: 1, verdict: "true", type: "pitch", expected: "G", observed: "G" }],
  };

  it("queues a letter for a demo take before the student is approved", async () => {
    submission.findUnique.mockResolvedValueOnce({
      id: "sub-1",
      status: "new",
      kind: "take",
      piece: { demo: true },
      student: { approvedAt: null },
      analyses: [{ observationsJson: readyFacts }],
    });
    job.findFirst.mockResolvedValueOnce(null);
    job.create.mockResolvedValueOnce({ id: "draft-1", status: "pending" });

    await expect(enqueueDraftWhenReady("sub-1")).resolves.toMatchObject({ job: { id: "draft-1" }, skip: null });
    expect(job.create).toHaveBeenCalledWith({
      data: { type: "draft", payload: { submissionId: "sub-1" }, submissionId: "sub-1" },
    });
  });

  const takeWith = (over: Record<string, unknown> = {}) => ({
    id: "sub-1",
    status: "new",
    kind: "take",
    piece: { demo: false, aiDirectUnlockedAt: null },
    student: { approvedAt: new Date("2026-10-01T00:00:00.000Z") },
    analyses: [{ observationsJson: readyFacts }],
    drafts: [],
    ...over,
  });

  describe("early start (the last moment was just marked)", () => {
    it("queues a draft marked early and wakes the worker", async () => {
      submission.findUnique.mockResolvedValueOnce(takeWith());
      job.findFirst.mockResolvedValueOnce(null);
      job.create.mockResolvedValueOnce({ id: "draft-1", status: "pending" });

      await expect(enqueueDraftWhenReady("sub-1", { early: true })).resolves.toEqual({
        job: { id: "draft-1", status: "pending" },
        skip: null,
      });
      expect(job.create).toHaveBeenCalledWith({
        data: { type: "draft", payload: { submissionId: "sub-1", early: true }, submissionId: "sub-1" },
      });
      expect(wakeCloudWorker).toHaveBeenCalledOnce();
      expect(queryRaw).toHaveBeenCalledOnce();
    });

    it("never queues early on a piece that sends its letters on its own", async () => {
      submission.findUnique.mockResolvedValueOnce(
        takeWith({ piece: { demo: false, aiDirectUnlockedAt: new Date("2026-10-01T00:00:00.000Z") } }),
      );
      job.findFirst.mockResolvedValueOnce(null);

      await expect(enqueueDraftWhenReady("sub-1", { early: true })).resolves.toEqual({
        job: null,
        skip: "early_direct_piece",
      });
      expect(job.create).not.toHaveBeenCalled();
    });

    it("still writes on request for a piece that sends on its own (existing behaviour)", async () => {
      submission.findUnique.mockResolvedValueOnce(
        takeWith({ piece: { demo: false, aiDirectUnlockedAt: new Date("2026-10-01T00:00:00.000Z") } }),
      );
      job.findFirst.mockResolvedValueOnce(null);
      job.create.mockResolvedValueOnce({ id: "draft-2" });

      await enqueueDraftWhenReady("sub-1");
      expect(job.create).toHaveBeenCalledWith({
        data: { type: "draft", payload: { submissionId: "sub-1" }, submissionId: "sub-1" },
      });
    });

    it("does not start a second letter when one already exists, including the tutor's own", async () => {
      submission.findUnique.mockResolvedValueOnce(
        takeWith({ status: "drafted", drafts: [{ createdAt: new Date("2026-10-31T00:00:00.000Z") }] }),
      );
      job.findFirst.mockResolvedValueOnce(null);

      await expect(enqueueDraftWhenReady("sub-1", { early: true })).resolves.toEqual({
        job: null,
        skip: "early_has_draft",
      });
      expect(job.create).not.toHaveBeenCalled();
      expect(wakeCloudWorker).not.toHaveBeenCalled();
    });

    it("reuses the letter job that is already waiting or running", async () => {
      submission.findUnique.mockResolvedValueOnce(takeWith());
      job.findFirst.mockResolvedValueOnce({ id: "draft-open" });

      await expect(enqueueDraftWhenReady("sub-1", { early: true })).resolves.toEqual({
        job: { id: "draft-open" },
        skip: null,
      });
      expect(job.create).not.toHaveBeenCalled();
      expect(wakeCloudWorker).not.toHaveBeenCalled();
    });

    it("waits while a moment is still open", async () => {
      submission.findUnique.mockResolvedValueOnce(
        takeWith({
          analyses: [
            {
              observationsJson: {
                confidence: 0.8,
                issues: [
                  { tStart: 1, verdict: "true", type: "pitch", expected: "G", observed: "G" },
                  { tStart: 2, verdict: null, type: "pitch", expected: "A", observed: "B" },
                ],
              },
            },
          ],
        }),
      );

      await expect(enqueueDraftWhenReady("sub-1", { early: true })).resolves.toEqual({
        job: null,
        skip: "facts_open 1/2",
      });
      expect(job.create).not.toHaveBeenCalled();
    });

    it("clicking Write the letter after the early letter finished adds nothing", async () => {
      submission.findUnique.mockResolvedValueOnce(
        takeWith({
          status: "drafted",
          analyses: [
            {
              observationsJson: {
                confidence: 0.8,
                issues: [{ tStart: 1, verdict: "true", verdictAt: "2026-10-31T00:00:00.000Z", type: "pitch", expected: "G", observed: "G" }],
              },
            },
          ],
          drafts: [{ createdAt: new Date("2026-10-31T00:00:20.000Z") }],
        }),
      );
      job.findFirst.mockResolvedValueOnce(null);

      await expect(enqueueDraftWhenReady("sub-1")).resolves.toEqual({ job: null, skip: null });
      expect(job.create).not.toHaveBeenCalled();
    });

    it("two calls at once make one job: the second sees the first one's job", async () => {
      // The lock makes the second call wait, so by the time it reads, the first job is there.
      submission.findUnique.mockResolvedValue(takeWith());
      job.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "draft-1" });
      job.create.mockResolvedValue({ id: "draft-1" });

      const first = await enqueueDraftWhenReady("sub-1", { early: true });
      const second = await enqueueDraftWhenReady("sub-1");

      expect(first.job?.id).toBe("draft-1");
      expect(second.job?.id).toBe("draft-1");
      expect(job.create).toHaveBeenCalledOnce();
      expect(queryRaw).toHaveBeenCalledTimes(2);
    });
  });

  it("holds a class take until the student is approved", async () => {
    submission.findUnique.mockResolvedValueOnce({
      id: "sub-1",
      status: "new",
      kind: "take",
      piece: { demo: false },
      student: { approvedAt: null },
      analyses: [{ observationsJson: readyFacts }],
    });

    await expect(enqueueDraftWhenReady("sub-1")).resolves.toEqual({
      job: null,
      skip: "student_unapproved",
    });
    expect(job.create).not.toHaveBeenCalled();
  });

  it("does not write another letter when the current one already matches the marks", async () => {
    submission.findUnique.mockResolvedValueOnce({
      id: "sub-1",
      status: "drafted",
      kind: "take",
      piece: { demo: true },
      student: { approvedAt: null },
      analyses: [
        {
          observationsJson: {
            confidence: 0.8,
            issues: [
              {
                tStart: 1,
                verdict: "true",
                verdictAt: "2026-10-31T13:47:19.325Z",
                type: "pitch",
                expected: "B3",
                observed: "missing",
              },
            ],
          },
        },
      ],
      drafts: [{ createdAt: new Date("2026-11-01T05:30:00.000Z") }],
    });
    job.findFirst.mockResolvedValueOnce(null);

    await expect(enqueueDraftWhenReady("sub-1")).resolves.toEqual({ job: null, skip: null });
    expect(job.create).not.toHaveBeenCalled();
  });

  it("returns an open-facts skip reason instead of queuing", async () => {
    submission.findUnique.mockResolvedValueOnce({
      id: "sub-1",
      status: "new",
      kind: "take",
      piece: { demo: true },
      student: { approvedAt: new Date() },
      analyses: [
        {
          observationsJson: {
            confidence: 0.8,
            issues: [
              { tStart: 1, verdict: "true", type: "pitch", expected: "G", observed: "G" },
              { tStart: 2, verdict: null, type: "pitch", expected: "A", observed: "B" },
            ],
          },
        },
      ],
    });

    await expect(enqueueDraftWhenReady("sub-1")).resolves.toEqual({
      job: null,
      skip: "facts_open 1/2",
    });
    expect(job.create).not.toHaveBeenCalled();
  });
});

describe("enqueueTakesNeedingCompare", () => {
  it("includes a demo take before the student is approved", async () => {
    submission.findMany.mockResolvedValueOnce([]);
    job.findMany.mockResolvedValueOnce([]);

    await enqueueTakesNeedingCompare("piece-1");

    expect(submission.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          pieceId: "piece-1",
          OR: [{ student: { approvedAt: { not: null } } }, { piece: { demo: true } }],
        }),
      }),
    );
  });
});
