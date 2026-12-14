import { latestFactVerdictAt, observationMarkers } from "./score-model";

/**
 * The audio measures that go to the model. pitch_notes is the full note-by-note list from the pitch
 * model. The letter never reads it (the marked facts carry the notes), and it is large, so it stays out.
 */
export function metricsForPrompt(metrics: object | null | undefined): Record<string, unknown> | null {
  if (!metrics || typeof metrics !== "object" || Array.isArray(metrics)) return null;
  const rest = { ...(metrics as Record<string, unknown>) };
  delete rest.pitch_notes;
  return rest;
}

/** The newest few active voice samples, newest first. */
export function recentVoiceSamples(
  rows: { text: string; createdAt: Date | string }[],
  limit: number,
): string[] {
  return [...rows]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, Math.max(0, limit))
    .map((row) => row.text);
}

/**
 * True when a mark changed after the letter's facts were read. That letter may mention a moment the tutor
 * has just marked false, so it must be written again instead of saved.
 */
export function marksMovedSince(readAt: unknown, nowObservations: unknown): boolean {
  return latestFactVerdictAt(observationMarkers(readAt)) !== latestFactVerdictAt(observationMarkers(nowObservations));
}
