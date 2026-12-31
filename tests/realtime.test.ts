import { describe, it, expect, vi } from "vitest";
import { presentSeats, revisionHintSchema } from "@/lib/room/reliability";
import { snapshotSchema } from "@/lib/room/commands";
import { ensureGuestSession } from "@/lib/supabase/client";
import type { SupabaseClient } from "@supabase/supabase-js";

const roomId = crypto.randomUUID();
const seatId = crypto.randomUUID();
const timestamp = new Date().toISOString();
describe("room messages", () => {
  it("binds a revision to the room and event type", () => {
    const hint = { roomId, revision: 7, gameId: null, eventId: roomId + ":7", eventType: "revision", timestamp };
    expect(revisionHintSchema.safeParse(hint).success).toBe(true);
    for (const invalid of [
      { roomId: crypto.randomUUID() },
      { eventType: "answer" },
      { revision: -1 },
      { timestamp: "bad" },
    ])
      expect(revisionHintSchema.safeParse({ ...hint, ...invalid }).success).toBe(false);
  });
  it("counts a seat once while any tab is present and discards malformed metadata", () => {
    expect(presentSeats({ a: [{ seatId }], b: [{ seatId }, { seatId: 123 }, null] })).toEqual(new Set([seatId]));
    expect(presentSeats({ b: [{ seatId }] })).toEqual(new Set([seatId]));
    expect(presentSeats({})).toEqual(new Set());
  });
  it("rejects malformed or incomplete snapshots", () => {
    const snapshot = {
      roomId,
      code: "123456",
      hostSeatId: seatId,
      phase: "lobby",
      revision: 0,
      serverTime: timestamp,
      settings: { mode: "anime-series-quiz", rounds: 10, secondsPerQuestion: 15, choicesPerQuestion: 4 },
      players: [{ seatId, role: "host", isSelf: true, nickname: "Test", ready: false, connected: true }],
    };
    expect(snapshotSchema.safeParse(snapshot).success).toBe(true);
    for (const invalid of [{ phase: "playing" }, { revision: -1 }, { players: [] }, { serverTime: "invalid" }])
      expect(snapshotSchema.safeParse({ ...snapshot, ...invalid }).success).toBe(false);
  });
});
describe("guest identity", () => {
  it("shares sign-in across simultaneous room calls and preserves identity on refresh errors", async () => {
    const signInAnonymously = vi.fn().mockResolvedValue({ error: null });
    const getSession = vi
      .fn()
      .mockResolvedValueOnce({ data: { session: null }, error: null })
      .mockResolvedValueOnce({ data: { session: null }, error: new Error("temporary") })
      .mockResolvedValueOnce({ data: { session: {} } });
    const client = { auth: { signInAnonymously, getSession } } as unknown as SupabaseClient;
    await Promise.all([ensureGuestSession(client), ensureGuestSession(client)]);
    await expect(ensureGuestSession(client)).rejects.toThrow("temporary");
    await ensureGuestSession(client);
    expect(signInAnonymously).toHaveBeenCalledTimes(1);
    expect(getSession).toHaveBeenCalledTimes(3);
  });
});
