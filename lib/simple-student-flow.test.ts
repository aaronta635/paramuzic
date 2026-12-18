import { afterEach, describe, expect, it, vi } from "vitest";

const assignments = vi.hoisted(() => vi.fn());
const sent = vi.hoisted(() => vi.fn());
vi.mock("@/lib/lms", () => ({ assignmentsForStudent: assignments }));
vi.mock("@/lib/prisma", () => ({ prisma: { submission: { findMany: sent } } }));

import {
  assignedSongPathForStudent,
  isPlainStudentLanding,
  joinCodeFromReturn,
  simpleStudentFlowEnabled,
  studentLandingAfter,
} from "@/lib/simple-student-flow";

afterEach(() => vi.unstubAllEnvs());

describe("simple student flow switch", () => {
  it("is on by default", () => {
    expect(simpleStudentFlowEnabled(undefined)).toBe(true);
    expect(simpleStudentFlowEnabled("")).toBe(true);
    expect(simpleStudentFlowEnabled("true")).toBe(true);
  });

  it("turns off only when explicitly false or 0", () => {
    expect(simpleStudentFlowEnabled("false")).toBe(false);
    expect(simpleStudentFlowEnabled("0")).toBe(false);
    expect(simpleStudentFlowEnabled(" FALSE ")).toBe(false);
  });

  it("reads NEXT_PUBLIC_SIMPLE_STUDENT_FLOW", () => {
    vi.stubEnv("NEXT_PUBLIC_SIMPLE_STUDENT_FLOW", "false");
    expect(simpleStudentFlowEnabled()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_SIMPLE_STUDENT_FLOW", "");
    expect(simpleStudentFlowEnabled()).toBe(true);
  });
});

describe("class code from /join/[code]", () => {
  it("reads the code and ignores anything else", () => {
    expect(joinCodeFromReturn("/join/abc123")).toBe("abc123");
    expect(joinCodeFromReturn("/student/work/abc123")).toBe("");
    expect(joinCodeFromReturn(null)).toBe("");
  });

  it("treats home and join links as plain landings, deeper pages as kept", () => {
    expect(isPlainStudentLanding(null)).toBe(true);
    expect(isPlainStudentLanding("/student")).toBe(true);
    expect(isPlainStudentLanding("/join/abc123")).toBe(true);
    expect(isPlainStudentLanding("/student/takes/t1")).toBe(false);
  });
});

describe("assigned song landing", () => {
  it("prefers the first assigned piece without a take, skipping archived pieces", async () => {
    assignments.mockResolvedValue([
      { id: "a0", piece: { id: "p0", code: "old", archived: true } },
      { id: "a1", piece: { id: "p1", code: "sent1", archived: false } },
      { id: "a2", piece: { id: "p2", code: "fresh2", archived: false } },
    ]);
    sent.mockResolvedValue([{ pieceId: "p1" }]);
    expect(await assignedSongPathForStudent("s1")).toBe("/student/work/fresh2");
    expect(assignments).toHaveBeenCalledWith("s1");
  });

  it("falls back to the first assigned piece, then to null", async () => {
    assignments.mockResolvedValue([{ id: "a1", piece: { id: "p1", code: "sent1", archived: false } }]);
    sent.mockResolvedValue([{ pieceId: "p1" }]);
    expect(await assignedSongPathForStudent("s1")).toBe("/student/work/sent1");
    assignments.mockResolvedValue([]);
    expect(await assignedSongPathForStudent("s1")).toBeNull();
  });

  it("simple mode lands on the song, or /student when nothing is assigned", async () => {
    assignments.mockResolvedValue([{ id: "a1", piece: { id: "p1", code: "song1", archived: false } }]);
    sent.mockResolvedValue([]);
    expect(await studentLandingAfter("s1", "/join/abc123")).toBe("/student/work/song1");
    expect(await studentLandingAfter("s1", null)).toBe("/student/work/song1");
    expect(await studentLandingAfter("s1", "/student/takes/t1")).toBe("/student/takes/t1");
    assignments.mockResolvedValue([]);
    expect(await studentLandingAfter("s1", "/join/abc123")).toBe("/student");
  });

  it("full mode keeps the existing destination", async () => {
    vi.stubEnv("NEXT_PUBLIC_SIMPLE_STUDENT_FLOW", "false");
    assignments.mockResolvedValue([{ id: "a1", piece: { id: "p1", code: "song1", archived: false } }]);
    sent.mockResolvedValue([]);
    expect(await studentLandingAfter("s1", "/join/abc123")).toBe("/join/abc123");
    expect(await studentLandingAfter("s1", null)).toBe("/student");
  });
});
