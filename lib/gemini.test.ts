import type { GoogleGenAI } from "@google/genai";
import { describe, expect, it, vi } from "vitest";
import { FinishReason } from "@google/genai";
import {
  GEMINI_DRAFT_ATTEMPTS,
  GEMINI_DRAFT_MAX_OUTPUT_TOKENS,
  GEMINI_DRAFT_WAIT_MS,
} from "@/lib/constants";
import { discardLateGeminiUpload, generateGeminiText, uploadGeminiFile } from "@/lib/gemini";

vi.mock("@/lib/service-wait", () => ({
  withServiceWait: vi.fn(async (work: Promise<unknown>) => work),
  remainingServiceWaitMs: () => 60_000,
}));

describe("uploadGeminiFile", () => {
  it("does not pass upload httpOptions so SDK keeps resumable upload defaults", async () => {
    const upload = vi.fn().mockResolvedValue({
      name: "files/x",
      uri: "https://example/x",
      mimeType: "video/mp4",
      state: "ACTIVE",
    });
    const ai = { files: { upload, get: vi.fn() } } as unknown as GoogleGenAI;

    await uploadGeminiFile(ai, Buffer.from("abc"), "video/mp4", "clip");

    expect(upload).toHaveBeenCalledWith({
      file: expect.any(Blob),
      config: { mimeType: "video/mp4", displayName: "clip" },
    });
    const config = upload.mock.calls[0]?.[0]?.config as { httpOptions?: unknown } | undefined;
    expect(config?.httpOptions).toBeUndefined();
  });

  it("deletes the upload when processing fails or times out", async () => {
    const del = vi.fn().mockResolvedValue(undefined);
    const upload = vi.fn().mockResolvedValue({
      name: "files/bad",
      mimeType: "video/mp4",
      state: "PROCESSING",
    });
    const get = vi
      .fn()
      .mockResolvedValueOnce({ name: "files/bad", mimeType: "video/mp4", state: "FAILED" });
    const ai = { files: { upload, get, delete: del } } as unknown as GoogleGenAI;

    await expect(uploadGeminiFile(ai, Buffer.from("abc"), "video/mp4", "clip")).rejects.toThrow(
      /processing failed/i,
    );
    expect(del).toHaveBeenCalledWith({ name: "files/bad" });
  });
});

describe("discardLateGeminiUpload", () => {
  it("deletes a file when the upload resolves after the caller timed out", async () => {
    const del = vi.fn().mockResolvedValue(undefined);
    const ai = { files: { delete: del } } as unknown as GoogleGenAI;
    let resolve!: (value: { name: string }) => void;
    const uploadWork = new Promise<{ name: string }>((r) => {
      resolve = r;
    });

    const pending = discardLateGeminiUpload(ai, uploadWork);
    resolve({ name: "files/late" });
    await pending;

    expect(del).toHaveBeenCalledWith({ name: "files/late" });
  });
});
describe("generateGeminiText (the letter call)", () => {
  function fakeAi(response: unknown) {
    const generateContent = vi.fn().mockResolvedValue(response);
    return { ai: { models: { generateContent } } as unknown as GoogleGenAI, generateContent };
  }
  const reply = (text: string, finishReason = FinishReason.STOP) => ({
    text,
    candidates: [{ finishReason }],
    usageMetadata: { promptTokenCount: 800, candidatesTokenCount: 120 },
  });

  it("asks for a short letter, with a limited number of tries and one deadline over all of them", async () => {
    const { ai, generateContent } = fakeAi(reply("Hello An."));

    await generateGeminiText({ ai, model: "m", system: "s", userText: "u" });

    const config = generateContent.mock.calls[0][0].config;
    expect(config.maxOutputTokens).toBe(GEMINI_DRAFT_MAX_OUTPUT_TOKENS);
    expect(config.maxOutputTokens).toBeLessThanOrEqual(512);
    expect(config.httpOptions.retryOptions.attempts).toBe(GEMINI_DRAFT_ATTEMPTS);
    expect(config.httpOptions.timeout).toBe(GEMINI_DRAFT_WAIT_MS);
    expect(config.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it("keeps room for a long letter: 150 words at a pessimistic 3 tokens a word is under the limit", () => {
    // Vietnamese is the heavier language. Assume a pessimistic 3 tokens per word, plus headroom for 150 words.
    expect(150 * 3).toBeLessThan(GEMINI_DRAFT_MAX_OUTPUT_TOKENS);
  });

  it("stops the call at the deadline so retries cannot keep running in the background", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const generateContent = vi.fn((args: { config: { abortSignal: AbortSignal } }) => {
      signal = args.config.abortSignal;
      return new Promise(() => undefined);
    });
    const ai = { models: { generateContent } } as unknown as GoogleGenAI;
    const { withServiceWait } = await import("@/lib/service-wait");
    vi.mocked(withServiceWait).mockImplementationOnce((work: Promise<unknown>, label: string, ms: number) =>
      Promise.race([
        work,
        new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)),
      ]),
    );

    const call = generateGeminiText({ ai, model: "m", system: "s", userText: "u" });
    const failed = expect(call).rejects.toThrow(/timed out/);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(GEMINI_DRAFT_WAIT_MS + 1);
    await failed;
    expect(signal?.aborted).toBe(true);
    vi.useRealTimers();
  });

  it("returns nothing for a letter cut off at the limit, so the template letter is used", async () => {
    const { ai } = fakeAi(reply("Hello An, around 0:01 the", FinishReason.MAX_TOKENS));
    const quiet = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const out = await generateGeminiText({ ai, model: "m", system: "s", userText: "u" });

    expect(out.text).toBe("");
    quiet.mockRestore();
  });

  it("returns a finished letter as is", async () => {
    const { ai } = fakeAi(reply("Hello An, well played."));
    const out = await generateGeminiText({ ai, model: "m", system: "s", userText: "u" });
    expect(out.text).toBe("Hello An, well played.");
  });
});
