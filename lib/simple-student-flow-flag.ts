/**
 * Client-safe part of the simple student flow switch (no database imports),
 * so client components can read it too.
 */
/**
 * One on/off switch for the simple student flow: one-screen student onboarding,
 * landing straight on the assigned song, and a take-only upload screen.
 *
 * On by default. Set NEXT_PUBLIC_SIMPLE_STUDENT_FLOW=false (or 0) and redeploy to
 * restore the 10-step wizard, the /student dashboard landing, and the upload kind picker.
 * NEXT_PUBLIC_ so the same value reaches both server and client code.
 */
export function simpleStudentFlowEnabled(
  value: string | undefined = process.env.NEXT_PUBLIC_SIMPLE_STUDENT_FLOW,
): boolean {
  const clean = (value ?? "").trim().toLowerCase();
  return !(clean === "false" || clean === "0");
}

/** A class code carried into onboarding from `/join/[code]` (via `?next=`). */
export function joinCodeFromReturn(path: string | null | undefined): string {
  return /^\/join\/([a-z0-9]{4,32})$/.exec(path ?? "")?.[1] ?? "";
}

/** True when `next` is only a home or class-join hop, which simple mode may replace with the song. */
export function isPlainStudentLanding(next: string | null | undefined): boolean {
  if (!next) return true;
  return next === "/student" || Boolean(joinCodeFromReturn(next));
}

