import { describe, expect, it } from "vitest";
import {
  studentInTeacherRosterScope,
  teacherMayApproveStudent,
  type RosterScopeStudent,
} from "@/lib/scope";

const teacherA = "tea_a";
const teacherB = "tea_b";
const teacherC = "tea_c";

function student(input: Partial<RosterScopeStudent> & Pick<RosterScopeStudent, "name" | "teacherId">): RosterScopeStudent {
  return { memberships: [], ...input };
}

describe("teacher roster scope (synthetic)", () => {
  const homeOnlyForA = student({ name: "Home A", teacherId: teacherA });
  const classCodeForC = student({
    name: "Joined C",
    teacherId: teacherA,
    memberships: [{ class: { teacherId: teacherC, archived: false } }],
  });
  const onlyInBClass = student({
    name: "B only",
    teacherId: teacherA,
    memberships: [{ class: { teacherId: teacherB, archived: false } }],
  });
  const archivedClassForC = student({
    name: "Old class",
    teacherId: teacherA,
    memberships: [{ class: { teacherId: teacherC, archived: true } }],
  });
  const anonymised = student({ name: "anonymised", teacherId: teacherC });

  it("teacher C sees home students and class-code enrollments in their classes", () => {
    expect(studentInTeacherRosterScope(classCodeForC, teacherC)).toBe(true);
  });

  it("teacher C does not see students only in other teachers' classes", () => {
    expect(studentInTeacherRosterScope(onlyInBClass, teacherC)).toBe(false);
    expect(studentInTeacherRosterScope(homeOnlyForA, teacherC)).toBe(false);
  });

  it("archived classes do not put a student on the roster", () => {
    expect(studentInTeacherRosterScope(archivedClassForC, teacherC)).toBe(false);
  });

  it("home teacher A still sees their home student who also joined C's class", () => {
    expect(studentInTeacherRosterScope(classCodeForC, teacherA)).toBe(true);
  });

  it("never lists anonymised students", () => {
    expect(studentInTeacherRosterScope(anonymised, teacherC)).toBe(false);
  });

  it("approve is only for the home teacher", () => {
    expect(teacherMayApproveStudent(classCodeForC.teacherId, teacherC)).toBe(false);
    expect(teacherMayApproveStudent(classCodeForC.teacherId, teacherA)).toBe(true);
  });
});