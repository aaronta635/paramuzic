// Sessions are stored and shown in UTC, so the string never shifts with the reader's device.
// Day always leads, in both locales, so a column of dates scans the same way.
function formatter(locale: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", { ...options, timeZone: "UTC" });
}

export function formatDay(value: Date, locale: string) {
  return formatter(locale, { day: "2-digit", month: "short" }).format(value);
}

export function formatTime(value: Date, locale: string) {
  return formatter(locale, { hour: "2-digit", minute: "2-digit", hour12: false }).format(value);
}

export function formatWhen(value: Date, locale: string) {
  return `${formatDay(value, locale)} · ${formatTime(value, locale)}`;
}

export function formatDuration(seconds: number | null | undefined) {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

export function formatWait(from: Date, now = new Date()) {
  const hours = Math.max(1, Math.round((now.getTime() - from.getTime()) / 36e5));
  if (hours < 48) return { unit: "hours" as const, n: hours };
  return { unit: "days" as const, n: Math.round(hours / 24) };
}

/** Fallback zone for take times before the browser's own zone is known (server render). */
export const TAKE_TIME_FALLBACK_ZONE = "Australia/Sydney";

/**
 * Upload time of a take as a clean date and 12-hour time in `timeZone`:
 * English "18 Dec, 2:24 PM", Vietnamese "18 thg 12, 2:24 CH".
 */
export function formatTakeWhen(value: Date, locale: string, timeZone: string = TAKE_TIME_FALLBACK_ZONE) {
  const tag = locale === "en" ? "en-GB" : "vi-VN";
  const day = new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", timeZone }).format(value);
  const parts = new Intl.DateTimeFormat(tag, {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone,
  }).formatToParts(value);
  const time = parts
    .map((part) => {
      if (part.type === "dayPeriod" && locale === "en") return part.value.toUpperCase();
      if (part.type === "literal" && /^\s+$/.test(part.value)) return " ";
      return part.value;
    })
    .join("")
    .trim();
  return `${day}, ${time}`;
}
