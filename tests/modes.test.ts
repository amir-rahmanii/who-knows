import { describe, expect, it } from "vitest";
import { modeRegistry, parsePrompt } from "@/lib/content/modes";

describe("mode registry", () => {
  it("accepts the launch text prompt", () => {
    const prompt = parsePrompt({ kind: "text", text: "Which series is this?" });
    expect(prompt).toEqual({ kind: "text", text: "Which series is this?" });
    expect(modeRegistry.text.validate(prompt)).toBe(true);
  });

  it("fails closed for unknown prompt versions", () => {
    expect(parsePrompt({ kind: "future-mode", text: "leak" })).toBeNull();
    expect(parsePrompt({ kind: "audio", mediaKey: "" })).toBeNull();
  });

  it("keeps optional adapters isolated behind the registry", () => {
    expect(modeRegistry.audio.optional).toBe(true);
    expect(modeRegistry.image.optional).toBe(true);
    expect(modeRegistry.dialogue.optional).toBe(true);
    expect(modeRegistry["test-only"].validate({ kind: "test-only", text: "fixture" })).toBe(true);
  });
});
