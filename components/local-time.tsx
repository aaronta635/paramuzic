"use client";

import { useSyncExternalStore } from "react";
import { formatTakeWhen, TAKE_TIME_FALLBACK_ZONE } from "@/lib/when";

const subscribe = () => () => {};

function browserZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || TAKE_TIME_FALLBACK_ZONE;
  } catch {
    return TAKE_TIME_FALLBACK_ZONE;
  }
}

/**
 * A take's upload time. The server (and hydration) render it in Australia/Sydney;
 * right after hydration it switches to the viewer's own time zone. No mismatch,
 * because useSyncExternalStore hydrates with the server snapshot.
 */
export function LocalTime({ value, locale, className }: { value: Date | string; locale: string; className?: string }) {
  const zone = useSyncExternalStore(subscribe, browserZone, () => TAKE_TIME_FALLBACK_ZONE);
  const date = typeof value === "string" ? new Date(value) : value;
  return (
    <time dateTime={date.toISOString()} className={className} suppressHydrationWarning>
      {formatTakeWhen(date, locale, zone)}
    </time>
  );
}
