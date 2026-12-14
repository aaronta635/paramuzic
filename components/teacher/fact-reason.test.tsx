/** @vitest-environment happy-dom */

import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueueClient, type QueueItem } from "@/components/teacher/queue-client";
import { SAI_REASONS } from "@/lib/score-model";
import { renderWithIntl } from "@/test/render";

const setIssueVerdict = vi.fn();

vi.mock("@/app/teacher/actions", () => ({
  approveStudent: vi.fn(),
  markOpened: vi.fn(),
  sendReply: vi.fn(),
  setIssueVerdict: (...args: unknown[]) => setIssueVerdict(...args),
  peekDraft: vi.fn(async () => ({ text: null, createdAt: null })),
  requestDraft: vi.fn(async () => ({ ok: true, draftQueued: false, skipReason: null })),
  saveLetter: vi.fn(),
  skipSubmission: vi.fn(),
  togglePick: vi.fn(),
  deleteTeacherTake: vi.fn(),
  revertReply: vi.fn(),
}));

const base: QueueItem = {
  id: "sub-1",
  kind: "unanswered",
  studentId: "st-1",
  studentName: "An",
  pieceTitle: "Easy 1",
  waitingMs: 60_000,
  mediaId: null,
  draft: null,
  draftAt: null,
  reply: null,
  teacherPick: false,
  skipReason: null,
  nudgeUrl: null,
  submissionId: "sub-1",
  markers: [],
};

const labels = { unanswered: "Unanswered", pending: "Pending", answered: "Answered", practice: "Practice" };

function renderWith(verdict: string | null) {
  return renderWithIntl(
    <QueueClient
      tab="unanswered"
      labels={labels}
      counts={{ unanswered: 1, pending: 0, answered: 0, practice: 0 }}
      items={[
        {
          ...base,
          markers: [
            {
              index: 0,
              tStart: 5,
              type: "pitch",
              label: "0:05 · Am vs C#",
              expected: "Am",
              observed: "C#",
              verdict: verdict as never,
              verdictAt: verdict ? "2026-09-29T02:00:00.000Z" : null,
            },
          ],
        },
      ]}
    />,
  );
}

describe("false-alarm reasons", () => {
  beforeEach(() => {
    setIssueVerdict.mockReset();
    setIssueVerdict.mockResolvedValue({ ok: true, latestVerdictAt: null, draftQueued: false });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({ text: null }) })));
  });

  it("saves nothing when False is tapped, until a reason is picked", async () => {
    const user = userEvent.setup();
    renderWith(null);
    await user.click(screen.getByRole("button", { name: "False" }));

    expect(setIssueVerdict).not.toHaveBeenCalled();
    expect(screen.getByRole("combobox")).toHaveValue("");
    expect(screen.getByRole("option", { name: "Pick a reason" })).toBeInTheDocument();
  });

  it.each(SAI_REASONS)("saves %s exactly as picked, in one save", async (reason) => {
    const user = userEvent.setup();
    renderWith(null);
    await user.click(screen.getByRole("button", { name: "False" }));
    await user.selectOptions(screen.getByRole("combobox"), reason);

    await vi.waitFor(() => expect(setIssueVerdict).toHaveBeenCalledTimes(1));
    expect(setIssueVerdict).toHaveBeenCalledWith({ submissionId: "sub-1", issueIndex: 0, verdict: reason });
    expect(screen.getByRole("combobox")).toHaveValue(reason);
  });

  it.each(SAI_REASONS)("shows %s again after a reload", (reason) => {
    renderWith(reason);
    expect(screen.getByRole("combobox")).toHaveValue(reason);
  });

  it("changes a saved reason to the new one, last save wins", async () => {
    const user = userEvent.setup();
    renderWith("wrong_detection");
    await user.selectOptions(screen.getByRole("combobox"), "wrong_alignment");
    await user.selectOptions(screen.getByRole("combobox"), "unsure");

    await vi.waitFor(() => expect(setIssueVerdict).toHaveBeenCalledTimes(2));
    expect(setIssueVerdict.mock.calls.map(([arg]) => arg.verdict)).toEqual(["wrong_alignment", "unsure"]);
    expect(screen.getByRole("combobox")).toHaveValue("unsure");
  });

  it("clears a saved True when False is tapped, so it cannot stay in the letter", async () => {
    const user = userEvent.setup();
    renderWith("correct_and_send");
    await user.click(screen.getByRole("button", { name: "False" }));

    await vi.waitFor(() => expect(setIssueVerdict).toHaveBeenCalledTimes(1));
    expect(setIssueVerdict).toHaveBeenCalledWith({ submissionId: "sub-1", issueIndex: 0, verdict: null });
    expect(screen.getByRole("button", { name: "True" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("combobox")).toHaveValue("");
  });

  it("withdraws a False mark when False is tapped again, and does not fall back to the old saved value", async () => {
    const user = userEvent.setup();
    renderWith("wrong_alignment");
    await user.click(screen.getByRole("button", { name: "False" }));

    await vi.waitFor(() => expect(setIssueVerdict).toHaveBeenCalledWith({ submissionId: "sub-1", issueIndex: 0, verdict: null }));
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "False" })).toHaveAttribute("aria-pressed", "false");
  });

  it("keeps the letter button off until a reason is picked", async () => {
    const user = userEvent.setup();
    renderWith(null);
    await user.click(screen.getByRole("button", { name: "False" }));
    expect(screen.getByRole("button", { name: "Write the letter" })).toBeDisabled();
  });
});
