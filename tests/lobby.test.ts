import { describe, expect, it } from "vitest";
import { formatCode, isCompleteCode, normalizeCode } from "@/lib/room/code";
import { classifyError, createAttempt, lobbyView, parseEntry, type LobbySnapshot } from "@/lib/room/commands";

describe("code input", () => {
  it("normalizes paste and keeps leading zeros", () => {
    expect(normalizeCode(" 004 207 ")).toBe("004207");
    expect(normalizeCode("code: 00-42-07!")).toBe("004207");
    expect(normalizeCode("٠٠٤٢٠٧")).toBe("004207");
    expect(normalizeCode("1234567890")).toBe("123456");
    expect(isCompleteCode("004207")).toBe(true);
    expect(isCompleteCode("0042")).toBe(false);
    expect(formatCode("004207")).toBe("004 207");
  });
});

describe("entry results", () => {
  const ok = { ok: true, roomId: crypto.randomUUID(), seatId: crypto.randomUUID(), code: "004207", revision: 0 };
  it("parses receipts and maps failures", () => {
    expect(parseEntry(ok)).toEqual(ok);
    expect(parseEntry({ ok: false, code: "rate_limited", retryAfter: 30 })).toMatchObject({ ok: false, kind: "rate_limited", retryAfter: 30 });
    expect(parseEntry({ ok: false, code: "code_exhausted", retryAfter: 1 })).toMatchObject({ kind: "exhausted" });
    expect(parseEntry({ ok: false, code: "unavailable" })).toMatchObject({ kind: "unavailable" });
    expect(parseEntry({ weird: 1 })).toMatchObject({ kind: "unknown" });
  });
  it("classifies transport errors", () => {
    expect(classifyError({ name: "AbortError" })).toMatchObject({ kind: "timeout" });
    expect(classifyError({ code: "22023" })).toMatchObject({ kind: "invalid" });
    expect(classifyError(null, false)).toMatchObject({ kind: "offline" });
  });
});

describe("request attempts", () => {
  it("reuses the id for the same input and rotates when input changes", () => {
    let n = 0;
    const a = createAttempt(() => `id-${++n}`);
    expect(a.idFor("Ann")).toBe("id-1");
    expect(a.idFor("Ann")).toBe("id-1");
    expect(a.idFor("Anna")).toBe("id-2");
    a.settle();
    expect(a.idFor("Anna")).toBe("id-3");
  });
});

const snap = (players: Partial<LobbySnapshot["players"][number]>[]): LobbySnapshot => ({
  roomId: crypto.randomUUID(), code: "004207", phase: "lobby", revision: 1, serverTime: new Date().toISOString(), hostSeatId: "h",
  players: players.map((p, i) => ({ seatId: i === 0 ? "h" : `s${i}`, nickname: `P${i}`, role: i === 0 ? "host" : "guest", ready: false, connected: true, isSelf: i === 0, ...p })),
  settings: { mode: "anime-series-quiz", rounds: 10, secondsPerQuestion: 15, choicesPerQuestion: 4 },
});

describe("lobby view", () => {
  it("start needs 2-8 seats all ready and only the host sees it", () => {
    expect(lobbyView(snap([{ ready: true }])).canStart).toBe(false);
    expect(lobbyView(snap([{ ready: true }, { ready: false }])).canStart).toBe(false);
    expect(lobbyView(snap([{ ready: true }, { ready: true }])).canStart).toBe(true);
    const guest = lobbyView(snap([{ isSelf: false, ready: true }, { isSelf: true, ready: true }]));
    expect(guest.showStart).toBe(false);
    expect(guest.canStart).toBe(false);
  });
});
