import { describe, expect, it } from "vitest";
import { findPreRevealLeaks, loadReport, mobileQualityChecklist, runConcurrent, scoreBoundary, scoringBoundaries } from "@/lib/testing/quality";

describe("quality gates", () => {
  it("matches every scoring boundary", () => {
    for (const c of scoringBoundaries) expect(scoreBoundary(c.elapsedMs, c.correct)).toBe(c.expectedPoints);
  });

  it("detects pre-reveal secrets recursively", () => {
    expect(findPreRevealLeaks({ prompt: { text: "safe" }, options: [{ id: "a" }] })).toEqual([]);
    expect(findPreRevealLeaks({ match: { correctOptionId: "secret" } })).toEqual(["match.correctOptionId"]);
  });

  it("runs concurrency and reports lost acknowledgements", async () => {
    expect(await runConcurrent(8, async (i) => i)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(loadReport([{ durationMs: 10, lockWaitMs: 2, messages: 3, acknowledged: true }, { durationMs: 20, lockWaitMs: 4, messages: 2, acknowledged: false }])).toMatchObject({ runs: 2, lostAcknowledgements: 1, totalMessages: 5 });
  });

  it("keeps the mobile release checklist explicit", () => {
    expect(mobileQualityChecklist).toContain("320px-layout");
    expect(mobileQualityChecklist).toHaveLength(6);
  });
});
