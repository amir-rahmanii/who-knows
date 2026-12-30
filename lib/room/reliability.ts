import { z } from "zod";
import type { LobbySnapshot } from "@/lib/room/commands";

export const revisionHintSchema = z.object({ roomId: z.string().uuid(), revision: z.number().int().nonnegative() });
export type RevisionHint = z.infer<typeof revisionHintSchema>;

/** Keeps snapshots monotonic. A gap forces a full snapshot refresh. */
export function reconcileRevision(current: number, incoming: number): "ignore" | "refresh" | "apply" {
  if (incoming <= current) return "ignore";
  return incoming > current + 1 ? "refresh" : "apply";
}

export function mergeSnapshot(current: LobbySnapshot | null, incoming: LobbySnapshot): LobbySnapshot {
  if (!current || incoming.revision >= current.revision) return incoming;
  return current;
}

export function retryDelay(attempt: number, random = Math.random()): number {
  const base = Math.min(30_000, 500 * 2 ** Math.max(0, attempt));
  return Math.min(30_000, Math.round(base * (0.75 + random * 0.5)));
}

export class TrafficBudget {
  private readonly counts = new Map<string, number>();
  constructor(private readonly maxPerWindow: number) {}
  allow(bucket: string): boolean {
    const next = (this.counts.get(bucket) ?? 0) + 1;
    this.counts.set(bucket, next);
    return next <= this.maxPerWindow;
  }
  count(bucket: string): number { return this.counts.get(bucket) ?? 0; }
}

export type SyncMeasurement = { scheduledAt: number; renderedAt: number; rttMs: number; revisionLag: number; recoveredAt?: number };
export function summarizeSync(samples: SyncMeasurement[]) {
  const percentile = (values: number[], p: number) => {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
  };
  return {
    samples: samples.length,
    renderedStartP95Ms: percentile(samples.map((s) => s.renderedAt - s.scheduledAt), 0.95),
    rttP95Ms: percentile(samples.map((s) => s.rttMs), 0.95),
    revisionLagP95: percentile(samples.map((s) => s.revisionLag), 0.95),
    recoveryP95Ms: percentile(samples.filter((s) => s.recoveredAt !== undefined).map((s) => s.recoveredAt! - s.scheduledAt), 0.95),
  };
}
