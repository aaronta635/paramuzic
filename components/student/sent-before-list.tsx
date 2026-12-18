import Link from "next/link";
import { ParaIcon } from "@/components/ui/para-icon";
import { formatDay, formatTime } from "@/lib/when";

export type SentBeforeRow = {
  id: string;
  kind: string;
  submittedAt: Date;
  replies: { id: string }[];
};

/**
 * "Sent before" list under the upload button: Apple-style grouped rows.
 * Each row is one comfortable tap target (56px+) that opens the take and the teacher's reply.
 */
export function SentBeforeList({
  rows,
  locale,
  labels,
}: {
  rows: SentBeforeRow[];
  locale: string;
  labels: {
    kindTake: string;
    kindPractice: string;
    kindOverdub: string;
    replied: string;
    waitingReply: string;
  };
}) {
  return (
    <ul className="sent-list sent-before mt-3">
      {rows.map((row) => {
        const replied = Boolean(row.replies[0]);
        const kind =
          row.kind === "practice" ? labels.kindPractice : row.kind === "overdub" ? labels.kindOverdub : labels.kindTake;
        return (
          <li key={row.id}>
            <Link href={`/student/takes/${row.id}`} className="sent-before-row" data-replied={replied || undefined}>
              <span className="sent-before-copy">
                <span className="sent-before-kind">{kind}</span>
                <time className="sent-before-when" dateTime={row.submittedAt.toISOString()}>
                  <span>{formatDay(row.submittedAt, locale)}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{formatTime(row.submittedAt, locale)}</span>
                </time>
              </span>
              <span className={`sent-before-pill ${replied ? "is-replied" : "is-waiting"}`}>
                {replied ? labels.replied : labels.waitingReply}
              </span>
              <ParaIcon name="chevron-right" className="sent-before-chevron" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
