import { describe, expect, it } from "vitest";
import { lintMedia } from "@/lib/content/media";
import { grantTtlSeconds, issueMediaGrant, type MediaGrantDeps } from "@/lib/media/grant";

const audio = { key: "a1", kind: "audio", path: "clips/a1.mp3", bytes: 100000, mime: "audio/mpeg", durationSeconds: 10, loudnessLufs: -16, transcript: "hello", credit: "WhoKnows", rightsId: "own-001", stripped: true };
const image = { key: "i1", kind: "image", path: "images/i1.webp", bytes: 50000, mime: "image/webp", width: 800, height: 600, credit: "WhoKnows", rightsId: "own-001", stripped: true };

describe("media manifest lint", () => {
  it("accepts valid items", () => expect(lintMedia({ items: [audio, image] })).toEqual([]));
  it("rejects credit, size, labels, duration, metadata", () => {
    const msgs = lintMedia({ items: [
      { ...audio, credit: undefined },
      { ...image, key: "i2", bytes: 9e6 },
      { ...image, key: "i3", path: "images/spoiler-title.webp" },
      { ...audio, key: "a2", durationSeconds: 90 },
      { ...audio, key: "a3", stripped: false },
    ] }).map((i) => i.message);
    for (const m of ["missing credit", "file too large", "path reveals the answer", "metadata not stripped"]) expect(msgs).toContain(m);
    expect(msgs.some((m) => m.includes("duration"))).toBe(true);
  });
});

const deps = (over: Partial<MediaGrantDeps> = {}): MediaGrantDeps => ({
  isMember: async (u, r) => u === "u1" && r === "r1",
  liveRoundMedia: async (r) => (r === "r1" ? { path: "clips/a1.mp3", suspended: false } : null),
  sign: async (p, ttl) => `signed:${p}:${ttl}`,
  ...over,
});

describe("media grants", () => {
  it("issues a short-lived URL for the live asset", async () => {
    expect(await issueMediaGrant(deps(), { userId: "u1", roomId: "r1", path: "clips/a1.mp3" }))
      .toEqual({ ok: true, url: `signed:clips/a1.mp3:${grantTtlSeconds}`, expiresInSeconds: grantTtlSeconds });
  });
  it("denies anonymous and non-members", async () => {
    expect(await issueMediaGrant(deps(), { userId: null, roomId: "r1", path: "clips/a1.mp3" })).toEqual({ ok: false, status: 403 });
    expect(await issueMediaGrant(deps(), { userId: "u2", roomId: "r1", path: "clips/a1.mp3" })).toEqual({ ok: false, status: 403 });
  });
  it("denies future, other-room and suspended assets uniformly", async () => {
    expect(await issueMediaGrant(deps(), { userId: "u1", roomId: "r1", path: "clips/next.mp3" })).toEqual({ ok: false, status: 404 });
    expect(await issueMediaGrant(deps({ isMember: async () => true }), { userId: "u1", roomId: "r2", path: "clips/a1.mp3" })).toEqual({ ok: false, status: 404 });
    expect(await issueMediaGrant(deps({ liveRoundMedia: async () => ({ path: "clips/a1.mp3", suspended: true }) }), { userId: "u1", roomId: "r1", path: "clips/a1.mp3" })).toEqual({ ok: false, status: 404 });
  });
});
