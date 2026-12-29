/**
 * Server clock alignment (GAME-004). Pick the sample with the lowest round trip, then derive the
 * offset assuming symmetric latency. Remaining time is driven from a monotonic clock so edits to the
 * device wall clock cannot extend play.
 */
export type ClockSample = { serverTimeMs: number; sentAt: number; receivedAt: number };

export function estimateOffset(samples: ClockSample[]): { offsetMs: number; rttMs: number } | null {
  if (samples.length === 0) return null;
  const best = samples.reduce((a, b) => (b.receivedAt - b.sentAt < a.receivedAt - a.sentAt ? b : a));
  const rttMs = best.receivedAt - best.sentAt;
  // serverTime was produced about half a round trip before receipt.
  return { offsetMs: best.serverTimeMs + rttMs / 2 - best.receivedAt, rttMs };
}

/** Monotonic reading (performance.now) plus offset yields estimated server time. */
export const serverNow = (monotonicNow: number, offsetMs: number) => monotonicNow + offsetMs;

export function remainingMs(deadlineServerMs: number, serverNowMs: number): number {
  return Math.max(0, deadlineServerMs - serverNowMs);
}

export const countdownLabel = (ms: number) => (ms / 1000).toFixed(1);
