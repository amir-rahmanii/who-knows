import { z } from "zod";

export const revisionHintSchema = z.object({ roomId: z.string().uuid(), revision: z.number().int().nonnegative() });
export type RevisionHint = z.infer<typeof revisionHintSchema>;

/** Keeps snapshots monotonic. A gap forces a full snapshot refresh. */
export function reconcileRevision(current: number, incoming: number): "ignore" | "refresh" | "apply" {
  if (incoming <= current) return "ignore";
  return incoming > current + 1 ? "refresh" : "apply";
}

export function retryDelay(attempt: number, random = Math.random()): number {
  const base = Math.min(30_000, 500 * 2 ** Math.max(0, attempt));
  return Math.min(30_000, Math.round(base * (0.75 + random * 0.5)));
}
