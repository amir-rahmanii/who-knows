import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lintPack } from "@/lib/content/pack";

const fixture = () => JSON.parse(readFileSync("tests/fixtures/pack.json", "utf8"));
const today = "2026-12-29";

describe("pack lint", () => {
  it("accepts a clean pack", () => {
    expect(lintPack(fixture(), today)).toEqual([]);
  });

  it("rejects wrong option count and key count", () => {
    const p = fixture();
    p.questions[0].options.pop();
    p.questions[1].options[2].correct = true;
    const msgs = lintPack(p, today).map((i) => i.message);
    expect(msgs.some((m) => m.includes("four choices"))).toBe(true);
    expect(msgs.some((m) => m.includes("one key"))).toBe(true);
  });

  it("rejects duplicate options, prompts and keys", () => {
    const p = fixture();
    p.questions[0].options[1].label = p.questions[0].options[0].label.toUpperCase();
    p.questions[2].prompt = p.questions[1].prompt;
    p.questions[3].key = p.questions[2].key;
    const msgs = lintPack(p, today).map((i) => i.message);
    expect(msgs).toContain("duplicate or equivalent options");
    expect(msgs).toContain("duplicate prompt");
    expect(msgs).toContain("duplicate question key");
  });

  it("rejects ambiguous aliases", () => {
    const p = fixture();
    p.questions[0].work.aliases = [p.questions[1].work.title];
    expect(lintPack(p, today).some((i) => i.message.includes("ambiguous alias"))).toBe(true);
  });

  it("blocks missing, withdrawn and expired rights", () => {
    const p = fixture();
    p.questions[0].rightsId = "nope";
    expect(lintPack(p, today).some((i) => i.message.includes("missing rights"))).toBe(true);
    const w = fixture();
    w.rights[0].withdrawn = true;
    expect(lintPack(w, today).some((i) => i.message.includes("withdrawn"))).toBe(true);
    expect(lintPack(fixture(), "2100-01-01").some((i) => i.message.includes("expired"))).toBe(true);
  });

  it("rejects missing metadata", () => {
    const p = fixture();
    delete p.questions[0].spoilerLevel;
    delete p.questions[1].source;
    expect(lintPack(p, today).length).toBeGreaterThanOrEqual(2);
  });
});

describe("answer positions", () => {
  it("flags answer position skew", () => {
    const p = fixture();
    for (const q of p.questions) {
      const c = q.options.findIndex((o: { correct: boolean }) => o.correct);
      [q.options[0], q.options[c]] = [q.options[c], q.options[0]];
    }
    expect(lintPack(p, today).some((i) => i.message.includes("skew"))).toBe(true);
  });
});

describe("external media", () => {
  const rights = [
    {
      id: "r",
      owner: "o",
      provenance: "third-party-stream",
      evidence: "e",
      permittedUses: ["gameplay"],
      territories: ["unverified"],
      credit: "c",
      reviewedAt: "2026-01-01",
      reviewExpiresAt: "2099-01-01",
    },
  ];
  const question = (key: string) => ({
    key,
    work: { title: key, aliases: [], kind: "anime" },
    language: "en",
    spoilerLevel: "none",
    source: "s",
    rightsId: "r",
    prompt: "Which anime?",
    mode: "audio",
    mediaKey: key,
    mediaProvider: "external",
    options: [{ label: "a", correct: true }, { label: "b" }, { label: "c" }, { label: "d" }],
    verificationNote: "v",
  });
  const media = (key: string) => ({
    key,
    url: `https://a.example/${key}.ogg`,
    mime: "audio/ogg",
    durationSeconds: 90,
    sourceUrl: "https://example.com",
    rightsId: "r",
  });

  it("lets media questions share wording", () => {
    expect(
      lintPack({
        packVersion: 1,
        name: "m",
        rights,
        media: [media("a"), media("b")],
        questions: [question("a"), question("b")],
      }),
    ).toEqual([]);
  });

  it("rejects a track too short for a clip", () => {
    const short = { ...media("a"), durationSeconds: 12 };
    const issues = lintPack({ packVersion: 1, name: "m", rights, media: [short], questions: [question("a")] });
    expect(issues.map((i) => i.message)).toContain("track too short for a clip");
  });

  it("rejects a question whose media entry is missing", () => {
    const issues = lintPack({ packVersion: 1, name: "m", rights, questions: [question("a")] });
    expect(issues.map((i) => i.message)).toContain("external media has no media entry");
  });
});
