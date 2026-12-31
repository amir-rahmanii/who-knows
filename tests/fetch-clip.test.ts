import { afterEach, describe, expect, it, vi } from "vitest";
import { streamClip } from "@/lib/media/fetch-clip";

function page(granule: number, body: number[], flags = 0) {
  const bytes = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, flags, ...new Array(20).fill(0), 1, body.length, ...body]);
  const view = new DataView(bytes.buffer);
  view.setBigInt64(6, BigInt(granule), true);
  let crc = 0;
  for (const byte of bytes) {
    crc = (crc ^ (byte << 24)) >>> 0;
    for (let i = 0; i < 8; i++) crc = (crc & 0x80000000 ? (crc << 1) ^ 0x04c11db7 : crc << 1) >>> 0;
  }
  view.setUint32(22, crc, true);
  return bytes;
}

const opusHead = [...new TextEncoder().encode("OpusHead"), 1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const track = new Uint8Array(
  [page(0, opusHead, 2), page(0, [1]), ...Array.from({ length: 40 }, (_, i) => page((i + 1) * 48_000, [i]))].flatMap(
    (p) => [...p],
  ),
);

function serveTrack() {
  const requested: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: { headers: { range: string } }) => {
    const value = init.headers.range.slice("bytes=".length);
    requested.push(value);
    const [from, to] = value.split("-");
    const body = from ? track.slice(Number(from), to ? Number(to) + 1 : undefined) : track.slice(-Number(to));
    return new Response(body, { status: 206, headers: { "content-range": `bytes 0-0/${track.length}` } });
  });
  return requested;
}

async function drain(clip: AsyncGenerator<Uint8Array>) {
  let bytes = 0;
  for await (const part of clip) bytes += part.length;
  return bytes;
}

afterEach(() => vi.unstubAllGlobals());

describe("clip fetch", () => {
  it("reads a track's header and length once, then only the clip", async () => {
    const requested = serveTrack();
    const url = "https://a.example/track.ogg";
    const signal = new AbortController().signal;
    expect(await drain(await streamClip(url, 5, 20, signal))).toBeGreaterThan(0);
    expect(requested).toHaveLength(3);
    requested.length = 0;
    expect(await drain(await streamClip(url, 10, 25, signal))).toBeGreaterThan(0);
    expect(requested).toHaveLength(1);
  });

  it("rejects a window past the end of the track", async () => {
    serveTrack();
    const clip = streamClip("https://a.example/short.ogg", 30, 45, new AbortController().signal);
    await expect(clip).rejects.toThrow("outside the track");
  });
});
