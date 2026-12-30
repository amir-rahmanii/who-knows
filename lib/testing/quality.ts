export type BoundaryCase = { elapsedMs: number; correct: boolean; expectedPoints: number };
export const scoringBoundaries: BoundaryCase[] = [
  { elapsedMs: 0, correct: true, expectedPoints: 1000 }, { elapsedMs: 2999, correct: true, expectedPoints: 1000 },
  { elapsedMs: 3000, correct: true, expectedPoints: 800 }, { elapsedMs: 5999, correct: true, expectedPoints: 800 },
  { elapsedMs: 6000, correct: true, expectedPoints: 600 }, { elapsedMs: 9999, correct: true, expectedPoints: 600 },
  { elapsedMs: 10000, correct: true, expectedPoints: 400 }, { elapsedMs: 15000, correct: true, expectedPoints: 400 },
  { elapsedMs: 15001, correct: true, expectedPoints: 0 }, { elapsedMs: 3000, correct: false, expectedPoints: 0 },
];
export function scoreBoundary(elapsedMs: number, correct: boolean): number {
  if (!correct || elapsedMs < 0 || elapsedMs > 15_000) return 0;
  if (elapsedMs < 3_000) return 1_000;
  if (elapsedMs < 6_000) return 800;
  if (elapsedMs < 10_000) return 600;
  return 400;
}
const secretFields = /^(correctOptionId|answer|isCorrect|correct|key|upcomingDeck|futureQuestion)$/i;
export function findPreRevealLeaks(value: unknown, path = ""): string[] {
  if (!value || typeof value !== "object") return [];
  const leaks: string[] = [];
  for (const [key, child] of Object.entries(value)) {
    const at = path ? `${path}.${key}` : key;
    if (secretFields.test(key)) leaks.push(at);
    leaks.push(...findPreRevealLeaks(child, at));
  }
  return leaks;
}
export async function runConcurrent<T>(count: number, task: (index: number) => Promise<T>): Promise<T[]> {
  return Promise.all(Array.from({ length: count }, (_, index) => task(index)));
}
export type LoadSample = { durationMs: number; lockWaitMs: number; messages: number; acknowledged: boolean };
export function loadReport(samples: LoadSample[]) {
  const percentile = (values: number[], p: number) => { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] : 0; };
  return { runs: samples.length, p95DurationMs: percentile(samples.map((s) => s.durationMs), 0.95), p95LockWaitMs: percentile(samples.map((s) => s.lockWaitMs), 0.95), totalMessages: samples.reduce((sum, s) => sum + s.messages, 0), lostAcknowledgements: samples.filter((s) => !s.acknowledged).length };
}
export const mobileQualityChecklist = ["keyboard-focus", "screen-reader-labels", "320px-layout", "touch-targets", "reduced-motion", "grayscale-meaning"] as const;
