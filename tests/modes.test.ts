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

import { mediaReadiness, shouldVoidForDeliveryFailure } from "@/lib/content/media-controller";
describe("media readiness", () => {
  it("requires a gesture for playback and offers a text fallback", () => {
    expect(mediaReadiness({ kind: "audio", canPlay: true, userGesture: false })).toBe("waiting-for-gesture");
    expect(mediaReadiness({ kind: "audio", canPlay: false, userGesture: true })).toBe("text-fallback");
    expect(mediaReadiness({ kind: "image", canPlay: true, userGesture: false })).toBe("ready");
  });

  it("does not cancel a match for one client failure", () => {
    expect(shouldVoidForDeliveryFailure("unavailable", 1)).toBe(false);
    expect(shouldVoidForDeliveryFailure("unavailable", 2)).toBe(true);
  });
});

import { modeIssues, promptFromQuestion } from "@/lib/content/mode-content";
describe("mode adapters", () => {
  it("builds isolated prompts for every registered mode", () => {
    expect(promptFromQuestion({ mode: "audio", prompt: "", mediaKey: "pack/op-01" })).toMatchObject({ kind: "audio", mediaKey: "pack/op-01" });
    expect(promptFromQuestion({ mode: "dialogue", prompt: "", mediaKey: "pack/voice-01", transcript: "Who said this?" })).toMatchObject({ kind: "dialogue" });
    expect(promptFromQuestion({ mode: "image", prompt: "", mediaKey: "pack/still-01", mediaAlt: "A city skyline" })).toMatchObject({ kind: "image", alt: "A city skyline" });
    expect(promptFromQuestion({ mode: "test-only", prompt: "[test] fixture" })).toMatchObject({ kind: "test-only" });
  });

  it("rejects unsafe or incomplete mode fixtures", () => {
    expect(modeIssues({ mode: "image", prompt: "", mediaKey: "x" })).toContain("image mode needs neutral mediaAlt");
    expect(modeIssues({ mode: "test-only", prompt: "fixture" })).toContain("test-only prompts must be explicitly marked [test]");
  });
});

describe("SoundCloud mode", () => {
  it("requires and preserves an authorized SoundCloud URL", () => {
    const question = { mode: "audio" as const, prompt: "Identify the opening", mediaKey: "sc/001", mediaProvider: "soundcloud" as const, mediaUrl: "https://soundcloud.com/example/track" };
    expect(modeIssues(question)).toEqual([]);
    expect(promptFromQuestion(question)).toMatchObject({ kind: "audio", provider: "soundcloud", mediaUrl: question.mediaUrl });
  });
  it("rejects non-SoundCloud URLs", () => {
    expect(modeIssues({ mode: "audio", prompt: "Identify", mediaKey: "sc/001", mediaProvider: "soundcloud", mediaUrl: "https://example.com/song" })).toContain("SoundCloud mode needs a SoundCloud track URL");
  });
});
