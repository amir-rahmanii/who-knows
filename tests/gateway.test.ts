import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/lib/supabase/client", () => ({
  ensureGuestSession: vi.fn(),
  getSupabase: () => ({ rpc: (...args: unknown[]) => ({ abortSignal: () => rpc(...args) }) }),
}));
const { heartbeat } = await import("@/lib/room/gateway");

const roomId = crypto.randomUUID();
const receipt = { roomId, seatId: crypto.randomUUID(), serverTime: new Date().toISOString() };

describe("heartbeat", () => {
  beforeEach(() => {
    rpc.mockReset();
    vi.stubGlobal("navigator", { onLine: true });
  });
  it("returns the authoritative room revision", async () => {
    rpc.mockResolvedValue({ data: { ...receipt, revision: 7 }, error: null });
    expect(await heartbeat(roomId)).toEqual({ error: null, revision: 7 });
  });
  it("accepts a server that does not send a revision yet", async () => {
    rpc.mockResolvedValue({ data: receipt, error: null });
    expect(await heartbeat(roomId)).toEqual({ error: null, revision: undefined });
  });
  it("reports failures without a revision", async () => {
    rpc.mockResolvedValue({ data: { ...receipt, revision: -1 }, error: null });
    expect((await heartbeat(roomId)).error?.kind).toBe("unknown");
    rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    expect((await heartbeat(roomId)).error?.kind).toBe("unavailable");
  });
});
