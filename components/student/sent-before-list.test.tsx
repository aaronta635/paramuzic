/** @vitest-environment happy-dom */

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SentBeforeList } from "@/components/student/sent-before-list";
import en from "@/messages/en.json";
import vi from "@/messages/vi.json";

const rows = [
  { id: "take-2", kind: "take", submittedAt: new Date("2026-11-21T03:05:00.000Z"), replies: [{ id: "reply-1" }] },
  { id: "take-1", kind: "overdub", submittedAt: new Date("2026-11-20T00:00:00.000Z"), replies: [] },
];

function labels(m: typeof en) {
  return {
    kindTake: m.student.kindTake,
    kindPractice: m.student.kindPractice,
    kindOverdub: m.student.kindOverdub,
    replied: m.student.replied,
    waitingReply: m.student.waitingReply,
  };
}

describe("SentBeforeList", () => {
  it("shows date and time, a Replied or Waiting pill, and links each row to the take", () => {
    const { container } = render(<SentBeforeList rows={rows} locale="en" labels={labels(en)} />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute("href", "/student/takes/take-2");
    expect(links[1]).toHaveAttribute("href", "/student/takes/take-1");
    // Server render falls back to Australia/Sydney (AEDT, UTC+11): 03:05 UTC is 2:05 PM.
    expect(links[0]).toHaveTextContent("21 Nov, 2:05 PM");
    expect(links[0]).not.toHaveTextContent("03:05");
    expect(links[0].querySelector(".sent-before-pill.is-replied")).toHaveTextContent(en.student.replied);
    expect(links[1].querySelector(".sent-before-pill.is-waiting")).toHaveTextContent(en.student.waitingReply);
    expect(links[1]).toHaveTextContent(en.student.kindOverdub);
    expect(container.querySelectorAll(".sent-before-chevron")).toHaveLength(2);
    expect(links[0].querySelector("time")).toHaveAttribute("dateTime", "2026-11-21T03:05:00.000Z");
  });

  it("shows the Vietnamese date and local time", () => {
    render(<SentBeforeList rows={rows} locale="vi" labels={labels(vi as typeof en)} />);
    expect(screen.getByText("21 thg 11, 2:05 CH")).toBeInTheDocument();
    expect(screen.getByText("20 thg 11, 11:00 SA")).toBeInTheDocument();
  });

  it("uses the Vietnamese status labels", () => {
    render(<SentBeforeList rows={rows} locale="vi" labels={labels(vi as typeof en)} />);
    expect(screen.getByText(vi.student.replied)).toBeInTheDocument();
    expect(screen.getByText(vi.student.waitingReply)).toBeInTheDocument();
  });
});
