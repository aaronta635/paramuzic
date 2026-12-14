"use client";

import { useEffect, useState } from "react";
import { formatClock, SAI_REASONS, verdictMarked, verdictSends, type FactVerdict, type ObservationMarker } from "@/lib/score-model";

type Copy = {
  help: string;
  trueLabel: string;
  falseLabel: string;
  /** Shown in the reason menu until the tutor picks a reason. */
  reasonPlaceholder: string;
  positives: string;
  reasons: Record<(typeof SAI_REASONS)[number], string>;
};

export function FactBars({
  resetKey,
  markers,
  verdicts,
  positives,
  judgeNote,
  copy,
  onSeek,
  selectedIndex,
  seekDisabled,
  onVerdict,
}: {
  resetKey: string;
  markers: ObservationMarker[];
  verdicts?: Record<number, FactVerdict>;
  positives: string[];
  judgeNote?: string | null;
  copy: Copy;
  onSeek: (tStart: number, index: number) => void;
  selectedIndex?: number;
  seekDisabled?: boolean;
  onVerdict?: (issueIndex: number, verdict: FactVerdict) => Promise<void> | void;
}) {
  const [local, setLocal] = useState<Record<number, FactVerdict>>({});
  /** False was tapped but no reason is picked yet. Nothing is saved until the tutor picks one. */
  const [askingReason, setAskingReason] = useState<Record<number, boolean>>({});

  useEffect(() => {
    setLocal({});
    setAskingReason({});
  }, [resetKey]);

  if (markers.length === 0 && positives.length === 0 && !judgeNote) return null;

  return (
    <div className="fact-strip">
      {judgeNote ? <p className="fact-strip-help">{judgeNote}</p> : null}
      {copy.help && markers.length > 0 ? <p className="fact-strip-help">{copy.help}</p> : null}
      {markers.map((marker) => {
        // A cleared mark is null on purpose, so look the key up instead of falling through to the older value.
        const verdict =
          verdicts && marker.index in verdicts
            ? verdicts[marker.index]
            : marker.index in local
              ? local[marker.index]
              : (marker.verdict ?? null);
        const falseMarked = verdictMarked(verdict) && !verdictSends(verdict);
        const reasonOpen = falseMarked || Boolean(askingReason[marker.index]);
        const detail =
          marker.expected.trim() && marker.observed.trim()
            ? `${marker.expected} vs ${marker.observed}`
            : marker.expected.trim() || marker.observed.trim() || marker.type;
        return (
          <div key={`${marker.index}-${marker.tStart}`} className="fact-bar" data-observation-selected={selectedIndex === marker.index || undefined} data-verdict={verdict ?? "none"}>
            <button
              type="button"
              className="fact-bar-seek"
              disabled={seekDisabled}
              aria-current={selectedIndex === marker.index ? "true" : undefined}
              onClick={() => onSeek(marker.tStart, marker.index)}
            >
              {formatClock(marker.tStart)}
            </button>
            <p className="fact-bar-copy">{detail}</p>
            {onVerdict ? (
              <div className="fact-bar-verdicts">
                <button
                  type="button"
                  className="chip"
                  aria-pressed={verdictSends(verdict)}
                  onClick={() => {
                    const next: FactVerdict = verdictSends(verdict) ? null : "correct_and_send";
                    setAskingReason((prev) => ({ ...prev, [marker.index]: false }));
                    setLocal((prev) => ({ ...prev, [marker.index]: next }));
                    void onVerdict(marker.index, next);
                  }}
                >
                  {copy.trueLabel}
                </button>
                <button
                  type="button"
                  className="chip"
                  aria-pressed={reasonOpen}
                  onClick={() => {
                    if (reasonOpen) {
                      // Tapping False again withdraws it.
                      setAskingReason((prev) => ({ ...prev, [marker.index]: false }));
                      if (verdictMarked(verdict)) {
                        setLocal((prev) => ({ ...prev, [marker.index]: null }));
                        void onVerdict(marker.index, null);
                      }
                      return;
                    }
                    // False needs a reason, so nothing is saved yet. A True mark is cleared so it cannot stay saved.
                    setAskingReason((prev) => ({ ...prev, [marker.index]: true }));
                    if (verdictMarked(verdict)) {
                      setLocal((prev) => ({ ...prev, [marker.index]: null }));
                      void onVerdict(marker.index, null);
                    }
                  }}
                >
                  {copy.falseLabel}
                </button>
                {reasonOpen ? (
                  <select
                    className="chip"
                    aria-label={copy.falseLabel}
                    value={falseMarked && SAI_REASONS.includes(verdict as (typeof SAI_REASONS)[number]) ? verdict! : ""}
                    onChange={(event) => {
                      const next = event.target.value as FactVerdict;
                      if (!SAI_REASONS.includes(next as (typeof SAI_REASONS)[number])) return;
                      setAskingReason((prev) => ({ ...prev, [marker.index]: false }));
                      setLocal((prev) => ({ ...prev, [marker.index]: next }));
                      void onVerdict(marker.index, next);
                    }}
                  >
                    <option value="" disabled>
                      {copy.reasonPlaceholder}
                    </option>
                    {SAI_REASONS.map((reason) => (
                      <option key={reason} value={reason}>
                        {copy.reasons[reason]}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
      {positives.length > 0 ? (
        <p className="fact-positives">
          {copy.positives}: {positives.join(" · ")}
        </p>
      ) : null}
    </div>
  );
}
