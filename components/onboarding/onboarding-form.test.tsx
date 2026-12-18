/** @vitest-environment happy-dom */

import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";

vi.mock("@/app/onboarding/actions", () => ({
  saveStudentOnboarding: vi.fn(async () => undefined),
  saveTutorOnboarding: vi.fn(async () => undefined),
}));

import { StudentOnboardingForm } from "@/components/onboarding/onboarding-form";

const labels = {
  name: "Your name",
  age: "Age",
  adult: "18+",
  under18: "Under 18",
  q1: "Class code",
  q2: "How long playing",
  q3: "What are you working on",
  codePlaceholder: "Class code",
  playingWeeks: "Weeks",
  playingMonths: "Months",
  playingYears: "Years",
  workChords: "Chords",
  workSong: "A song",
  workExam: "An exam",
  phone: "Zalo phone",
  phonePlaceholder: "Zalo number",
  phoneRequired: "Enter a phone",
  phoneTaken: "Taken",
  continue: "Continue",
  incomplete: "Please finish",
  badCode: "Bad code",
};

function nameInput(container: HTMLElement) {
  return container.querySelector('input[name="name"]') as HTMLInputElement;
}

function renderForm(returnTo?: string) {
  return renderWithIntl(
    <StudentOnboardingForm defaultName="Mai" returnTo={returnTo} locale="vi" labels={labels} />,
    ["onboarding"],
  );
}

afterEach(() => vi.unstubAllEnvs());

describe("student onboarding, simple mode (default on)", () => {
  it("shows one screen with only name, age band and consent", () => {
    const { container } = renderForm("/join/abc123");
    expect(container.querySelector('[data-simple-student-flow="on"]')).not.toBeNull();
    expect(nameInput(container)).toHaveValue("Mai");
    expect(screen.getByRole("radio", { name: "Under 18" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "18+" })).not.toBeChecked();
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.queryByText(/Question|Câu/)).toBeNull();
    expect(container.querySelector('input[name="playing"]')).toBeNull();
    expect(container.querySelector('input[name="work"]')).toBeNull();
    expect(container.querySelector('input[name="contactHandle"]')).toBeNull();
    expect(container.querySelector('input[name="code"]:not([type="hidden"])')).toBeNull();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });

  it("carries the /join/[code] class code in a hidden field, with no code step", () => {
    const { container } = renderForm("/join/abc123");
    const code = container.querySelector('input[name="code"]') as HTMLInputElement;
    expect(code.type).toBe("hidden");
    expect(code.value).toBe("abc123");
    expect((container.querySelector('input[name="next"]') as HTMLInputElement).value).toBe("/join/abc123");
  });

  it("needs a name, an explicit age pick and the consent tick before continuing", async () => {
    const user = userEvent.setup();
    const { container } = renderForm();
    const submit = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submit).toBeDisabled();
    await user.click(screen.getByRole("checkbox"));
    expect(submit).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: "Under 18" }));
    expect(submit).toBeEnabled();
    await user.clear(nameInput(container));
    expect(submit).toBeDisabled();
  });
});

describe("student onboarding, full mode (switch off)", () => {
  it("restores the 10-step wizard with the class code step and phone", () => {
    vi.stubEnv("NEXT_PUBLIC_SIMPLE_STUDENT_FLOW", "false");
    const { container } = renderForm("/join/abc123");
    expect(container.querySelector('[data-simple-student-flow="on"]')).toBeNull();
    expect(container.querySelectorAll("fieldset.setup-block").length).toBeGreaterThan(5);
    expect((container.querySelector('input[name="code"]') as HTMLInputElement).value).toBe("abc123");
    expect(container.querySelector('input[name="contactHandle"]')).not.toBeNull();
    expect(container.querySelector('input[name="ageBand"][value="adult"]')).toBeChecked();
  });
});
