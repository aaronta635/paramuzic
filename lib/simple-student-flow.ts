import { assignmentsForStudent } from "@/lib/lms";
import { prisma } from "@/lib/prisma";
import { isPlainStudentLanding, simpleStudentFlowEnabled } from "@/lib/simple-student-flow-flag";

export {
  isPlainStudentLanding,
  joinCodeFromReturn,
  simpleStudentFlowEnabled,
} from "@/lib/simple-student-flow-flag";

/**
 * The song the student home highlights: the first assigned piece with no take yet,
 * else the first assigned piece. Only the student's own or their classes' assignments,
 * and only pieces still open, so class isolation is unchanged. Null when nothing is assigned.
 */
export async function assignedSongPathForStudent(studentId: string): Promise<string | null> {
  const [assigned, sentPieces] = await Promise.all([
    assignmentsForStudent(studentId),
    prisma.submission.findMany({
      where: { studentId, kind: { in: ["take", "overdub"] } },
      select: { pieceId: true },
      distinct: ["pieceId"],
    }),
  ]);
  const pieces = assigned.filter((row) => row.piece && !row.piece.archived);
  const sentPieceIds = new Set(sentPieces.map((row) => row.pieceId));
  const next = pieces.find((row) => row.piece && !sentPieceIds.has(row.piece.id)) ?? pieces[0];
  return next?.piece ? `/student/work/${next.piece.code}` : null;
}

/**
 * Where a student lands after onboarding or joining a class.
 * Simple mode: straight to the assigned song when `next` is only home or a class-join link,
 * otherwise the page they asked for; /student when nothing is assigned.
 * Full mode: the existing destination.
 */
export async function studentLandingAfter(
  studentId: string,
  next: string | null | undefined,
  fallback = "/student",
): Promise<string> {
  if (!simpleStudentFlowEnabled() || !isPlainStudentLanding(next)) return next ?? fallback;
  return (await assignedSongPathForStudent(studentId)) ?? "/student";
}
