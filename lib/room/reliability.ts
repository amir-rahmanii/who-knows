import { z } from "zod";

export const revisionEvent = "revision";
export const revisionHintSchema = z
  .object({
    roomId: z.uuid(),
    gameId: z.uuid().nullable(),
    revision: z.int().nonnegative(),
    eventId: z.string(),
    eventType: z.literal(revisionEvent),
    timestamp: z.iso.datetime({ offset: true }),
  })
  .refine((h) => h.eventId === h.roomId + ":" + h.revision);

const presenceSchema = z.object({ seatId: z.uuid() });
export type SeatPresence = z.infer<typeof presenceSchema>;

/** Presence is advisory. Merge all tabs and never manufacture a roster entry. */
export function presentSeats(state: Record<string, unknown[]>): Set<string> {
  const seats = new Set<string>();
  for (const metas of Object.values(state)) {
    for (const meta of metas) {
      const parsed = presenceSchema.safeParse(meta);
      if (parsed.success) seats.add(parsed.data.seatId);
    }
  }
  return seats;
}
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
