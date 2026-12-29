import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lintPack } from "@/lib/content/pack";

const pilot = () => JSON.parse(readFileSync("content/packs/pilot.json", "utf8"));
const today = "2026-12-29";

describe("pack lint", () => {
  it("accepts the pilot deck", () => {
    const pack = pilot();
    expect(pack.questions).toHaveLength(10);
    expect(lintPack(pack, today)).toEqual([]);
  });

  it("rejects wrong option count and key count", () => {
    const p = pilot();
    p.questions[0].options.pop();
    p.questions[1].options[1].correct = true;
    const msgs = lintPack(p, today).map((i) => i.message);
    expect(msgs.some((m) => m.includes("four choices"))).toBe(true);
    expect(msgs.some((m) => m.includes("one key"))).toBe(true);
  });

  it("rejects duplicate options, prompts and keys", () => {
    const p = pilot();
    p.questions[0].options[1].label = p.questions[0].options[0].label.toUpperCase();
    p.questions[2].prompt = p.questions[1].prompt;
    p.questions[3].key = p.questions[2].key;
    const msgs = lintPack(p, today).map((i) => i.message);
    expect(msgs).toContain("duplicate or equivalent options");
    expect(msgs).toContain("duplicate prompt");
    expect(msgs).toContain("duplicate question key");
  });

  it("rejects ambiguous aliases", () => {
    const p = pilot();
    p.questions[0].work.aliases = ["Death Note"];
    expect(lintPack(p, today).some((i) => i.message.includes("ambiguous alias"))).toBe(true);
  });

  it("blocks missing, withdrawn and expired rights", () => {
    const p = pilot();
    p.questions[0].rightsId = "nope";
    expect(lintPack(p, today).some((i) => i.message.includes("missing rights"))).toBe(true);
    const w = pilot();
    w.rights[0].withdrawn = true;
    expect(lintPack(w, today).some((i) => i.message.includes("withdrawn"))).toBe(true);
    expect(lintPack(pilot(), "2028-01-01").some((i) => i.message.includes("expired"))).toBe(true);
  });

  it("rejects missing metadata", () => {
    const p = pilot();
    delete p.questions[0].spoilerLevel;
    delete p.questions[1].source;
    expect(lintPack(p, today).length).toBeGreaterThanOrEqual(2);
  });
});

describe("launch pack", () => {
  const launch = () => JSON.parse(readFileSync("content/packs/launch.json", "utf8"));
  it("has 30 lint-clean items allowing two disjoint draws", () => {
    const p = launch();
    expect(p.questions.length).toBeGreaterThanOrEqual(30);
    expect(lintPack(p, today)).toEqual([]);
    expect(new Set(p.questions.map((q: { key: string }) => q.key)).size).toBeGreaterThanOrEqual(20);
  });
  it("flags answer position skew", () => {
    const p = launch();
    for (const q of p.questions) {
      const c = q.options.findIndex((o: { correct: boolean }) => o.correct);
      [q.options[0], q.options[c]] = [q.options[c], q.options[0]];
    }
    expect(lintPack(p, today).some((i) => i.message.includes("skew"))).toBe(true);
  });
});
