import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  studentUpdate: vi.fn(),
  submissionFindMany: vi.fn(),
}));
const auth = vi.hoisted(() => ({ requireStudentAccount: vi.fn() }));
const lms = vi.hoisted(() => ({ bindStudentToClass: vi.fn(), assignmentsForStudent: vi.fn() }));
const phone = vi.hoisted(() => ({ claimPhone: vi.fn() }));
const nav = vi.hoisted(() => ({ redirect: vi.fn() }));

class Redirected extends Error {}

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    nav.redirect(path);
    throw new Redirected(path);
  },
}));
vi.mock("@/lib/auth", () => ({
  requireStudentAccount: auth.requireStudentAccount,
  requireTeacher: vi.fn(),
  setStudentAccountCookies: vi.fn(),
  setTeacherCookie: vi.fn(),
  signOutAccount: vi.fn(),
}));
vi.mock("@/lib/lms", () => lms);
vi.mock("@/lib/student-phone", () => phone);
vi.mock("@/lib/prisma", () => ({
  prisma: { student: { update: db.studentUpdate }, submission: { findMany: db.submissionFindMany } },
}));

import { guestJoinClass, joinStudentClass, saveStudentOnboarding } from "@/app/onboarding/actions";

const baseStudent = {
  id: "student-1",
  name: "Mai",
  teacherId: null as string | null,
  contactHandle: "",
  phoneKey: null as string | null,
  answersJson: null as unknown,
  token: "tok",
  authUserId: "auth-1",
  onboardedAt: null as Date | null,
};

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

/** Runs an action; a redirect ends it, as in Next, and other errors still surface. */
async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof Redirected) return undefined;
    throw error;
  }
}

function lastRedirect() {
  return nav.redirect.mock.calls.at(-1)?.[0];
}

function savedData() {
  return db.studentUpdate.mock.calls.at(-1)?.[0]?.data;
}

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  auth.requireStudentAccount.mockResolvedValue({ ...baseStudent });
  db.studentUpdate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    ...baseStudent,
    ...data,
  }));
  db.submissionFindMany.mockResolvedValue([]);
  lms.assignmentsForStudent.mockResolvedValue([]);
  lms.bindStudentToClass.mockResolvedValue({ class: { id: "class-1", teacherId: "teacher-1" } });
  phone.claimPhone.mockResolvedValue({ contactHandle: "0909000111", phoneKey: "0909000111" });
});

describe("saveStudentOnboarding, simple mode (default on)", () => {
  const simpleFields = { name: "Mai", ageBand: "under18", consent: "yes" };

  it("saves with only name, explicit age band and consent; phone stays optional", async () => {
    await run(() => saveStudentOnboarding(form(simpleFields)));
    expect(db.studentUpdate).toHaveBeenCalledTimes(1);
    expect(savedData()).toMatchObject({ name: "Mai", ageBand: "under18", contactHandle: "", phoneKey: null });
    expect(savedData().consentAt).toBeInstanceOf(Date);
    expect(phone.claimPhone).not.toHaveBeenCalled();
    expect(lastRedirect()).toBe("/student");
  });

  it("rejects when no age band is picked, instead of assuming adult", async () => {
    expect(await run(() => saveStudentOnboarding(form({ name: "Mai", consent: "yes" })))).toEqual({ error: "incomplete" });
    expect(await run(() => saveStudentOnboarding(form({ ...simpleFields, ageBand: "" })))).toEqual({ error: "incomplete" });
    expect(await run(() => saveStudentOnboarding(form({ ...simpleFields, ageBand: "teen" })))).toEqual({ error: "incomplete" });
    expect(db.studentUpdate).not.toHaveBeenCalled();
  });

  it("keeps consent mandatory", async () => {
    expect(await run(() => saveStudentOnboarding(form({ name: "Mai", ageBand: "adult" })))).toEqual({ error: "incomplete" });
    expect(db.studentUpdate).not.toHaveBeenCalled();
  });

  it("still validates a phone when one is given", async () => {
    phone.claimPhone.mockResolvedValue({ error: "phone_taken" });
    expect(await run(() => saveStudentOnboarding(form({ ...simpleFields, contactHandle: "0909" })))).toEqual({ error: "phone_taken" });
    expect(db.studentUpdate).not.toHaveBeenCalled();
  });

  it("keeps earlier playing/work answers when the simple screen does not send them", async () => {
    auth.requireStudentAccount.mockResolvedValue({
      ...baseStudent,
      answersJson: { playing: "years", work: "exam" },
      contactHandle: "0911", 
      phoneKey: "0911",
    });
    await run(() => saveStudentOnboarding(form(simpleFields)));
    expect(savedData().answersJson).toMatchObject({ playing: "years", work: "exam" });
    expect(savedData()).toMatchObject({ contactHandle: "0911", phoneKey: "0911" });
    expect(savedData()).not.toHaveProperty("contactType");
  });

  it("applies the /join/[code] class code from next and binds teacherId", async () => {
    lms.assignmentsForStudent.mockResolvedValue([{ id: "a1", piece: { id: "p1", code: "song1", archived: false } }]);
    await run(() => saveStudentOnboarding(form({ ...simpleFields, next: "/join/abc123" })));
    expect(lms.bindStudentToClass).toHaveBeenCalledWith("student-1", "abc123");
    expect(savedData().teacherId).toBe("teacher-1");
    expect(savedData().stage).toBe("in_class");
    expect(lastRedirect()).toBe("/student/work/song1");
  });

  it("lands on the assigned song when there is one, keeping a deeper requested page", async () => {
    lms.assignmentsForStudent.mockResolvedValue([{ id: "a1", piece: { id: "p1", code: "song1", archived: false } }]);
    await run(() => saveStudentOnboarding(form(simpleFields)));
    expect(lastRedirect()).toBe("/student/work/song1");
    await run(() => saveStudentOnboarding(form({ ...simpleFields, next: "/student/takes/t1" })));
    expect(lastRedirect()).toBe("/student/takes/t1");
  });

  it("does not rebind a student who already has a teacher", async () => {
    auth.requireStudentAccount.mockResolvedValue({ ...baseStudent, teacherId: "teacher-0" });
    await run(() => saveStudentOnboarding(form({ ...simpleFields, next: "/join/abc123" })));
    expect(savedData().teacherId).toBe("teacher-0");
  });
});

describe("saveStudentOnboarding, full mode (switch off)", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_SIMPLE_STUDENT_FLOW", "false"));
  const fullFields = {
    name: "Mai",
    ageBand: "under18",
    playing: "months",
    work: "song",
    contactHandle: "0909000111",
    consent: "yes",
  };

  it("still requires playing, work and phone", async () => {
    phone.claimPhone.mockImplementation(async (raw: string) =>
      raw ? { contactHandle: raw, phoneKey: raw } : { error: "phone" },
    );
    expect(await run(() => saveStudentOnboarding(form({ ...fullFields, contactHandle: "" })))).toEqual({
      error: "phone",
    });
    phone.claimPhone.mockResolvedValue({ contactHandle: "0909000111", phoneKey: "0909000111" });
    expect(await run(() => saveStudentOnboarding(form({ ...fullFields, playing: "" })))).toEqual({ error: "incomplete" });
    expect(await run(() => saveStudentOnboarding(form({ ...fullFields, work: "" })))).toEqual({ error: "incomplete" });
  });

  it("keeps the existing destination after saving", async () => {
    lms.assignmentsForStudent.mockResolvedValue([{ id: "a1", piece: { id: "p1", code: "song1", archived: false } }]);
    await run(() => saveStudentOnboarding(form({ ...fullFields, code: "abc123", next: "/join/abc123" })));
    expect(lms.bindStudentToClass).toHaveBeenCalledWith("student-1", "abc123");
    expect(savedData()).toMatchObject({ ageBand: "under18", contactType: "zalo" });
    expect(lastRedirect()).toBe("/join/abc123");
    await run(() => saveStudentOnboarding(form(fullFields)));
    expect(lastRedirect()).toBe("/student");
  });

  it("keeps the existing missing-age behaviour (adult) when off", async () => {
    await run(() => saveStudentOnboarding(form({ ...fullFields, ageBand: "" })));
    expect(savedData().ageBand).toBe("adult");
  });
});

describe("joining a class after onboarding", () => {
  it("simple mode lands on the assigned song, or /student if none", async () => {
    auth.requireStudentAccount.mockResolvedValue({ ...baseStudent, onboardedAt: new Date() });
    lms.assignmentsForStudent.mockResolvedValue([{ id: "a1", piece: { id: "p1", code: "song1", archived: false } }]);
    await run(() => joinStudentClass(form({ code: "abc123" })));
    expect(lastRedirect()).toBe("/student/work/song1");
    lms.assignmentsForStudent.mockResolvedValue([]);
    await run(() => guestJoinClass(form({ code: "abc123" })));
    expect(lastRedirect()).toBe("/student");
  });

  it("full mode still lands on /student", async () => {
    vi.stubEnv("NEXT_PUBLIC_SIMPLE_STUDENT_FLOW", "0");
    auth.requireStudentAccount.mockResolvedValue({ ...baseStudent, onboardedAt: new Date() });
    lms.assignmentsForStudent.mockResolvedValue([{ id: "a1", piece: { id: "p1", code: "song1", archived: false } }]);
    await run(() => joinStudentClass(form({ code: "abc123" })));
    expect(lastRedirect()).toBe("/student");
  });

  it("a not-yet-onboarded student still goes to onboarding", async () => {
    await run(() => guestJoinClass(form({ code: "abc123" })));
    expect(lastRedirect()).toBe("/onboarding");
  });
});
