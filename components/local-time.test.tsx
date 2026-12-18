/** @vitest-environment happy-dom */

import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalTime } from "@/components/local-time";

const uploaded = new Date("2026-12-18T03:24:00.000Z");
const realResolved = Intl.DateTimeFormat.prototype.resolvedOptions;

function viewerIn(timeZone: string) {
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...realResolved.call(this), timeZone };
  });
}

afterEach(() => vi.restoreAllMocks());

describe("LocalTime", () => {
  it("renders Australia/Sydney time on the server", () => {
    const html = renderToStaticMarkup(<LocalTime value={uploaded} locale="en" />);
    expect(html).toContain("18 Dec, 2:24 PM");
    expect(html).toContain('dateTime="2026-12-18T03:24:00.000Z"');
    expect(html.replace(/<time[^>]*>/, "")).not.toContain("03:24");
  });

  it("hydrates the server markup without a mismatch, then shows the viewer's zone", async () => {
    const container = document.createElement("div");
    container.innerHTML = renderToStaticMarkup(<LocalTime value={uploaded} locale="en" />);
    document.body.appendChild(container);
    viewerIn("America/Los_Angeles");
    const errors: unknown[] = [];
    await act(async () => {
      hydrateRoot(container, <LocalTime value={uploaded} locale="en" />, {
        onRecoverableError: (error) => errors.push(error),
      });
    });
    expect(errors).toEqual([]);
    expect(container.textContent).toBe("17 Dec, 7:24 PM");
    container.remove();
  });

  it("shows Vietnamese local time", () => {
    viewerIn("Australia/Sydney");
    render(<LocalTime value={uploaded} locale="vi" />);
    expect(screen.getByText("18 thg 12, 2:24 CH")).toBeInTheDocument();
  });
});
