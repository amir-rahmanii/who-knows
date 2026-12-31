import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const streamClip = vi.fn();
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ rpc }) }));
vi.mock("@/lib/media/fetch-clip", () => ({ streamClip: (...args: unknown[]) => streamClip(...args) }));

const roomId = "11111111-1111-4111-8111-111111111111";
let round = 0;

function snapshot(seat: string, startTime = round) {
  return {
    roomId,
    code: "004207",
    phase: "playing",
    revision: 1,
    serverTime: new Date().toISOString(),
    hostSeatId: roomId,
    players: [{ seatId: seat, nickname: "P", role: "host", ready: true, connected: true, isSelf: true }],
    settings: { mode: "anime-series-quiz", rounds: 10, secondsPerQuestion: 15, choicesPerQuestion: 4 },
    match: {
      id: roomId,
      phase: "answering",
      revision: 1,
      round: 1,
      totalRounds: 10,
      phaseStartedAt: new Date().toISOString(),
      phaseDeadlineAt: new Date(Date.now() + 15000).toISOString(),
      prompt: {
        kind: "audio",
        mediaKey: "at/1",
        mediaUrl: "https://a.animethemes.moe/x.ogg",
        startTime,
        endTime: startTime + 15,
      },
      options: null,
      correctOptionId: null,
      mine: null,
      award: null,
      standings: [],
    },
  };
}

async function get(headers: Record<string, string> = {}, signal?: AbortSignal) {
  const { GET } = await import("@/app/api/rooms/[roomId]/clip/route");
  return GET(
    new Request(`http://test/clip?round=${roomId}:1`, { headers: { cookie: "clip_token=a.b.c", ...headers }, signal }),
    {
      params: Promise.resolve({ roomId }),
    },
  );
}

/** An upstream download the test releases piece by piece. */
function upstream() {
  const queue: (number[] | null)[] = [];
  let wake = () => {};
  const push = (bytes: number[] | null) => (queue.push(bytes), wake());
  let signal!: AbortSignal;
  streamClip.mockImplementation(async (_url, _start, _end, s: AbortSignal) => {
    signal = s;
    s.addEventListener("abort", () => wake());
    return (async function* () {
      for (;;) {
        while (!queue.length && !s.aborted) await new Promise<void>((r) => (wake = r));
        s.throwIfAborted();
        const next = queue.shift();
        if (!next) return;
        yield new Uint8Array(next);
      }
    })();
  });
  return { push, aborted: () => signal.aborted };
}

const body = async (res: Response) => [...new Uint8Array(await res.arrayBuffer())];

beforeEach(() => {
  vi.resetModules();
  round++;
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "key");
  rpc.mockReset().mockImplementation(async () => ({ data: snapshot("seat-1"), error: null }));
  streamClip.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("clip route", () => {
  it("rejects a missing session and a caller outside the room, without downloading", async () => {
    expect((await get({ cookie: "" })).status).toBe(401);
    rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    expect((await get()).status).toBe(403);
    expect(streamClip).not.toHaveBeenCalled();
  });

  it("rejects stale round requests and expired clips before downloading", async () => {
    const data = snapshot("seat-1");
    data.match.round = 2;
    rpc.mockResolvedValue({ data, error: null });
    expect((await get()).status).toBe(404);
    data.match.round = 1;
    data.match.phaseDeadlineAt = data.serverTime;
    data.match.phaseStartedAt = new Date(Date.now() - 15000).toISOString();
    expect((await get()).status).toBe(404);
    expect(streamClip).not.toHaveBeenCalled();
  });

  it("shares one download between players and gives each the whole clip", async () => {
    const source = upstream();
    const first = get();
    const second = get({ range: "bytes=0-" });
    source.push([1, 2]);
    const [a, b] = await Promise.all([first, second]);
    source.push([3]);
    source.push(null);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await body(a)).toEqual([1, 2, 3]);
    expect(await body(b)).toEqual([1, 2, 3]);
    expect(streamClip).toHaveBeenCalledTimes(1);
  });

  it("answers ranges with 206, and 416 past the end", async () => {
    const source = upstream();
    const probe = get({ range: "bytes=0-1" });
    source.push([1, 2, 3, 4]);
    source.push(null);
    const res = await probe;
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe("bytes 0-1/4");
    expect(res.headers.get("content-length")).toBe("2");
    expect(res.headers.get("accept-ranges")).toBe("bytes");
    expect(await body(res)).toEqual([1, 2]);

    const suffix = await get({ range: "bytes=-1" });
    expect([suffix.status, await body(suffix)]).toEqual([206, [4]]);
    const past = await get({ range: "bytes=9-" });
    expect([past.status, past.headers.get("content-range")]).toEqual([416, "bytes */4"]);
    expect(streamClip).toHaveBeenCalledTimes(1);
  });

  it("keeps the download for the others when one player disconnects", async () => {
    const source = upstream();
    const first = get();
    const second = get();
    source.push([1]);
    const [a, b] = await Promise.all([first, second]);
    await a.body!.cancel();
    expect(source.aborted()).toBe(false);
    source.push([2]);
    source.push(null);
    expect(await body(b)).toEqual([1, 2]);
  });

  it("aborts the download when the last player leaves, and starts afresh next time", async () => {
    const source = upstream();
    const gone = new AbortController();
    const waiting = get({ range: "bytes=0-1" }, gone.signal);
    await vi.waitFor(() => expect(streamClip).toHaveBeenCalled());
    gone.abort();
    expect((await waiting).status).toBe(502);
    expect(source.aborted()).toBe(true);

    const retry = upstream();
    const again = get();
    retry.push([7]);
    retry.push(null);
    expect(await body(await again)).toEqual([7]);
  });

  it("returns 502 when the source fails, and retries on the next request", async () => {
    streamClip.mockRejectedValueOnce(new Error("network"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await get()).status).toBe(502);
    log.mockRestore();
    const source = upstream();
    source.push([1]);
    source.push(null);
    expect((await get()).status).toBe(200);
  });

  it("limits each player, not the others", async () => {
    const source = upstream();
    source.push([1]);
    source.push(null);
    for (let i = 0; i < 40; i++) expect((await get({ cookie: `clip_token=t${i}` })).status).toBe(200);
    const blocked = await get({ cookie: "clip_token=fresh" });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    rpc.mockResolvedValue({ data: snapshot("seat-2"), error: null });
    expect((await get()).status).toBe(200);
  });

  it("limits one session before it reaches the database", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    for (let i = 0; i < 60; i++) await get();
    rpc.mockClear();
    expect((await get()).status).toBe(429);
    expect(rpc).not.toHaveBeenCalled();
  });
});
