import { describe, expect, it } from "vitest";
import { createClipper, readHeader, readPages } from "@/lib/media/ogg-clip";

// Independent bitwise CRC, so a wrong table in the source cannot agree with itself.
function crc(bytes: Uint8Array) {
  let c = 0;
  for (const byte of bytes) {
    c = (c ^ (byte << 24)) >>> 0;
    for (let i = 0; i < 8; i++) c = (c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1) >>> 0;
  }
  return c;
}

function page(granule: number, body: number[], flags = 0) {
  const bytes = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, flags, ...new Array(20).fill(0), 1, body.length, ...body]);
  const fields = new DataView(bytes.buffer);
  fields.setBigInt64(6, BigInt(granule), true);
  fields.setUint32(22, crc(bytes), true);
  return bytes;
}

const join = (parts: Uint8Array[]) => new Uint8Array(parts.flatMap((p) => [...p]));
const preSkip = 312;
const opusHead = [...new TextEncoder().encode("OpusHead"), 1, 2, preSkip & 255, preSkip >> 8, 0, 0, 0, 0, 0, 0, 0];
const headerBytes = join([page(0, opusHead, 2), page(0, [1, 2, 3])]);
// 40 one-second audio pages.
const audioPages = Array.from({ length: 40 }, (_, i) => page((i + 1) * 48_000 + preSkip, [i, i, i]));

describe("ogg clip", () => {
  const header = readHeader(join([headerBytes, audioPages[0]]));

  it("reads pages from a chunk that starts and ends inside a page", () => {
    const chunk = join(audioPages).subarray(5, -5);
    expect(readPages(chunk)).toHaveLength(38);
  });

  const clip = (pages: Uint8Array[], start: number, end: number) => {
    const clipper = createClipper(header, start, end);
    const out = readPages(join(pages)).flatMap((p) => clipper.push(p));
    return { done: clipper.done, pages: readPages(join(out)) };
  };

  it("cuts a window into a standalone stream that starts near zero", () => {
    const { done, pages } = clip(audioPages, 10.5, 25.5);
    expect(header.preSkip).toBe(preSkip);
    expect(done).toBe(true);
    expect(pages.slice(2).map((p) => p.granule)).toEqual(Array.from({ length: 16 }, (_, i) => (i + 1) * 48_000));
    expect(pages.at(-1)!.flags & 4).toBe(4);
  });

  it("starts at the first audio page when the window starts at zero", () => {
    expect(clip([headerBytes, ...audioPages], 0, 15).pages).toHaveLength(2 + 15);
  });

  it("is not done when the input ends early", () => {
    expect(clip(audioPages.slice(0, 20), 10, 25).done).toBe(false);
  });

  it("rejects input that begins after the window", () => {
    expect(() => clip(audioPages.slice(15), 10, 25)).toThrow(RangeError);
  });
});
