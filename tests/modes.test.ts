import { describe, expect, it } from "vitest";
import { modeIssues } from "@/lib/content/mode-content";
import { promptSchema } from "@/lib/content/modes";
import { lintPack } from "@/lib/content/pack";

describe("prompt schema", () => {
  it("accepts the launch text prompt", () => {
    expect(promptSchema.safeParse({ kind: "text", text: "Which series is this?" }).success).toBe(true);
  });

  it("fails closed for unknown or incomplete prompts", () => {
    expect(promptSchema.safeParse({ kind: "future-mode", text: "leak" }).success).toBe(false);
    expect(promptSchema.safeParse({ kind: "audio", mediaKey: "" }).success).toBe(false);
  });
});

describe("mode content validation", () => {
  it("requires opaque media references for media modes", () => {
    const base = {
      packVersion: 1,
      name: "m",
      rights: [
        {
          id: "r",
          owner: "o",
          provenance: "original",
          evidence: "e",
          permittedUses: ["gameplay"],
          territories: ["worldwide"],
          credit: "o",
          reviewedAt: "2026-01-01",
          reviewExpiresAt: "2099-01-01",
        },
      ],
      questions: [
        {
          key: "q",
          work: { title: "W", aliases: [], kind: "anime" },
          characters: [],
          language: "en",
          spoilerLevel: "none",
          source: "s",
          rightsId: "r",
          prompt: "p",
          options: [{ label: "a", correct: true }, { label: "b" }, { label: "c" }, { label: "d" }],
          verificationNote: "v",
          mode: "audio",
        },
      ],
    };
    expect(lintPack(base).some((issue) => issue.message.includes("opaque mediaKey"))).toBe(true);
  });
});

describe("mode adapters", () => {
  it("rejects unsafe or incomplete mode fixtures", () => {
    expect(modeIssues({ mode: "image", prompt: "", mediaKey: "x" })).toContain("image mode needs neutral mediaAlt");
    expect(modeIssues({ mode: "test-only", prompt: "fixture" })).toContain(
      "test-only prompts must be explicitly marked [test]",
    );
  });
});

describe("SoundCloud mode", () => {
  const question = {
    mode: "audio" as const,
    prompt: "Identify the opening",
    mediaKey: "sc/001",
    mediaProvider: "soundcloud" as const,
  };

  it("accepts a SoundCloud track URL", () => {
    expect(modeIssues({ ...question, mediaUrl: "https://soundcloud.com/example/track" })).toEqual([]);
  });

  it("rejects non-SoundCloud URLs", () => {
    expect(modeIssues({ ...question, mediaUrl: "https://example.com/song" })).toContain(
      "SoundCloud mode needs a SoundCloud track URL",
    );
  });
});
