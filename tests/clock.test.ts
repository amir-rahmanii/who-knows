import { describe, expect, it } from "vitest";
import { estimateOffset, remainingMs, serverNow } from "@/lib/room/clock";

describe("clock alignment", () => {
  it("uses the lowest round-trip sample", () => {
    const r = estimateOffset([
      { serverTimeMs: 10_000, sentAt: 0, receivedAt: 400 },
      { serverTimeMs: 10_050, sentAt: 100, receivedAt: 120 },
      { serverTimeMs: 10_100, sentAt: 200, receivedAt: 500 },
    ])!;
    expect(r.rttMs).toBe(20);
    expect(r.offsetMs).toBeCloseTo(10_050 + 10 - 120);
  });
  it("returns null without samples", () => expect(estimateOffset([])).toBeNull());
  it("wall clock edits do not matter: remaining comes from monotonic time", () => {
    const offset = 5_000;
    const deadline = 20_000;
    expect(remainingMs(deadline, serverNow(10_000, offset))).toBe(5_000);
    expect(remainingMs(deadline, serverNow(15_000, offset))).toBe(0);
    expect(remainingMs(deadline, serverNow(99_000, offset))).toBe(0);
  });
});

import { describe as describeSync, expect as expectSync, it as itSync } from "vitest";
import { mergeSnapshot, reconcileRevision, retryDelay, summarizeSync, TrafficBudget } from "@/lib/room/reliability";
describeSync("realtime reliability", () => {
  itSync("ignores stale hints and refreshes over gaps", () => {
    expectSync(reconcileRevision(4, 3)).toBe("ignore");
    expectSync(reconcileRevision(4, 5)).toBe("apply");
    expectSync(reconcileRevision(4, 6)).toBe("refresh");
  });
  itSync("never replaces a snapshot with an older revision", () => {
    const newer = { revision: 3 } as never;
    const older = { revision: 2 } as never;
    expectSync(mergeSnapshot(newer, older)).toBe(newer);
  });
  itSync("bounds retry jitter and traffic", () => {
    expectSync(retryDelay(0, 0)).toBe(375);
    expectSync(retryDelay(20, 1)).toBe(30000);
    const budget = new TrafficBudget(2);
    expectSync([budget.allow("answer"), budget.allow("answer"), budget.allow("answer")]).toEqual([true, true, false]);
  });
  itSync("summarizes synchronization p95 measurements", () => {
    expectSync(summarizeSync([{ scheduledAt: 0, renderedAt: 100, rttMs: 20, revisionLag: 0, recoveredAt: 400 }])).toMatchObject({ renderedStartP95Ms: 100, recoveryP95Ms: 400 });
  });
});
