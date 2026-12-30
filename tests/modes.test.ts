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

import { lintPack } from "@/lib/content/pack";
describe("mode content validation", () => {
  it("requires opaque media references for media modes", () => {
    const base = { packVersion: 1, name: "m", rights: [{ id: "r", owner: "o", provenance: "original", evidence: "e", permittedUses: ["gameplay"], territories: ["worldwide"], credit: "o", reviewedAt: "2026-01-01", reviewExpiresAt: "2099-01-01" }], questions: [{ key: "q", work: { title: "W", aliases: [], kind: "anime" }, characters: [], language: "en", spoilerLevel: "none", source: "s", rightsId: "r", prompt: "p", options: [{ label: "a", correct: true }, { label: "b" }, { label: "c" }, { label: "d" }], verificationNote: "v", mode: "audio" }] };
    expect(lintPack(base).some((issue) => issue.message.includes("opaque mediaKey"))).toBe(true);
  });
});
