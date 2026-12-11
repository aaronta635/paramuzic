import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/** Every teacher-facing query must go through these helpers so teacherId is never optional. */

/** Home students plus class-code enrollments in this teacher's active classes (not anonymised). */
export function teacherRosterStudentWhere(teacherId: string): Prisma.StudentWhereInput {
  return {
    NOT: { name: "anonymised" },
    OR: [
      { teacherId },
      { memberships: { some: { class: { teacherId, archived: false } } } },
    ],
  };
}

export type RosterScopeStudent = {
  name: string;
  teacherId: string | null;
  memberships: { class: { teacherId: string; archived: boolean } }[];
};

/** Mirrors {@link teacherRosterStudentWhere} for unit tests with synthetic fixtures. */
export function studentInTeacherRosterScope(student: RosterScopeStudent, viewingTeacherId: string) {
  if (student.name === "anonymised") return false;
  if (student.teacherId === viewingTeacherId) return true;
  return student.memberships.some((row) => row.class.teacherId === viewingTeacherId && !row.class.archived);
}

export function teacherMayApproveStudent(studentTeacherId: string | null, viewingTeacherId: string) {
  return studentTeacherId === viewingTeacherId;
}

export function teacherPieces(teacherId: string) {
  return prisma.piece.findMany({
    where: { teacherId, archived: false },
    orderBy: { createdAt: "desc" },
  });
}

export function teacherPieceByCode(teacherId: string, code: string) {
  return prisma.piece.findFirst({
    where: { teacherId, code },
  });
}

export function teacherStudents(teacherId: string) {
  return prisma.student.findMany({
    where: { teacherId },
    orderBy: { createdAt: "desc" },
  });
}

export function teacherSubmission(teacherId: string, submissionId: string) {
  return prisma.submission.findFirst({
    where: { id: submissionId, piece: { teacherId } },
    include: {
      student: true,
      piece: true,
      media: true,
      drafts: { orderBy: { createdAt: "desc" }, take: 1 },
      replies: { orderBy: { createdAt: "desc" }, take: 1 },
      analyses: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
}

export function studentByTokenForTeacher(teacherId: string, token: string) {
  return prisma.student.findFirst({
    where: { teacherId, token },
  });
}
