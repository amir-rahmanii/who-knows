/** Cuts a time window out of an Ogg Opus stream without re-encoding, one page at a time. */

export type OggPage = { granule: number; flags: number; bytes: Uint8Array };

const sampleRate = 48_000; // Ogg Opus granule positions always count at 48 kHz
const continuedPacket = 1;
const endOfStream = 4;

const crcTable = Array.from({ length: 256 }, (_, i) => {
  let c = i << 24;
  for (let bit = 0; bit < 8; bit++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
  return c >>> 0;
});

function checksum(page: Uint8Array): number {
  let crc = 0;
  for (let i = 0; i < page.length; i++) {
    // The checksum field itself (bytes 22-25) counts as zero.
    const byte = i >= 22 && i < 26 ? 0 : page[i];
    crc = ((crc << 8) ^ crcTable[((crc >>> 24) ^ byte) & 0xff]) >>> 0;
  }
  return crc;
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Reads every complete, checksum-valid page. The chunk may start and end in the middle of a page. */
export function readPages(data: Uint8Array): OggPage[] {
  const pages: OggPage[] = [];
  for (let at = 0; at + 27 <= data.length;) {
    const isCapture = data[at] === 0x4f && data[at + 1] === 0x67 && data[at + 2] === 0x67 && data[at + 3] === 0x53;
    const segments = isCapture ? data[at + 26] : 0;
    let length = 27 + segments;
    if (isCapture && at + length <= data.length) {
      for (let i = 0; i < segments; i++) length += data[at + 27 + i];
      if (at + length <= data.length) {
        const bytes = data.subarray(at, at + length);
        if (checksum(bytes) === view(bytes).getUint32(22, true)) {
          // -1 means no packet ends on this page.
          pages.push({ granule: Number(view(bytes).getBigInt64(6, true)), flags: bytes[5], bytes });
          at += length;
          continue;
        }
      }
    }
    at++;
  }
  return pages;
}

/** The leading pages that hold OpusHead and OpusTags, plus the encoder's pre-skip in samples. */
export function readHeader(data: Uint8Array): { pages: OggPage[]; preSkip: number } {
  const all = readPages(data);
  const firstAudio = all.findIndex((p) => p.granule > 0);
  const head = all[0]?.bytes;
  const body = head ? 27 + head[26] : 0;
  if (firstAudio < 1 || !head || new TextDecoder().decode(head.subarray(body, body + 8)) !== "OpusHead") {
    throw new Error("not an Ogg Opus stream");
  }
  return { pages: all.slice(0, firstAudio), preSkip: view(head).getUint16(body + 10, true) };
}

/**
 * Turns the pages of a track, fed in order, into a standalone stream of the window. It begins on the page
 * that holds `start`, so it can be up to about a second early.
 */
export function createClipper(header: { pages: OggPage[]; preSkip: number }, start: number, end: number) {
  const wanted = (seconds: number) => Math.round(seconds * sampleRate) + header.preSkip;
  let previous: number | null = null; // granule where the next page starts
  let base = -1;
  let sequence = header.pages.length;
  let done = false;

  return {
    get done() {
      return done;
    },
    /** Returns the bytes to send for this page. Throws if the input began after `start`. */
    push(page: OggPage): Uint8Array[] {
      if (done) return [];
      const startsAt = previous;
      if (page.granule >= 0) previous = page.granule;
      const out: Uint8Array[] = [];
      if (base < 0) {
        // A page starts where the page before it ended, so the first page seen cannot open a clip.
        if (startsAt === null || page.granule <= wanted(start) || page.flags & continuedPacket) return [];
        if (startsAt > wanted(start) + sampleRate) throw new RangeError("input starts after the window");
        base = startsAt;
        out.push(...header.pages.map((p) => p.bytes));
      }
      done = page.granule >= wanted(end);
      const bytes = page.bytes.slice();
      const fields = view(bytes);
      if (page.granule >= 0) fields.setBigInt64(6, BigInt(page.granule - base), true);
      if (done) bytes[5] |= endOfStream;
      fields.setUint32(18, sequence++, true);
      fields.setUint32(22, checksum(bytes), true);
      out.push(bytes);
      return out;
    },
  };
}
