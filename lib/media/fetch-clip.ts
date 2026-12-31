import { createClipper, readHeader, readPages } from "./ogg-clip.ts";

const headBytes = 65_536; // header pages plus one whole audio page
const tailBytes = 65_536;
const timeoutMs = 30_000;

async function range(url: string, value: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const res = await fetch(url, {
    headers: { "user-agent": "content-importer", range: `bytes=${value}` },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (res.status !== 206 || !res.body) throw new Error(`range request failed: HTTP ${res.status}`);
  return res;
}

const bytesOf = async (res: Response) => new Uint8Array(await res.arrayBuffer());

/** Reads the track from `from` and yields the clip's bytes as they arrive. */
async function* clipFrom(
  url: string,
  from: number,
  header: ReturnType<typeof readHeader>,
  start: number,
  end: number,
  signal: AbortSignal,
) {
  const stop = new AbortController();
  const res = await range(url, `${from}-`, AbortSignal.any([signal, stop.signal]));
  const clipper = createClipper(header, start, end);
  let pending = new Uint8Array(0);
  try {
    const reader = res.body!.getReader();
    for (;;) {
      const { value: chunk, done } = await reader.read();
      if (done) break;
      const data = new Uint8Array(pending.length + chunk.length);
      data.set(pending);
      data.set(chunk, pending.length);
      const pages = readPages(data);
      for (const page of pages) {
        yield* clipper.push(page);
        if (clipper.done) return;
      }
      const last = pages.at(-1)?.bytes;
      pending = data.slice(last ? last.byteOffset + last.length : 0);
    }
    throw new Error("track ended before the window did");
  } finally {
    stop.abort(); // the rest of the track is not needed
  }
}

type Track = { size: number; header: ReturnType<typeof readHeader>; duration: number };
// A track's size, header pages and length do not change, so later rounds skip those two requests.
const tracks = new Map<string, Track>();
const trackLimit = 200;

async function readTrack(url: string, signal: AbortSignal): Promise<Track> {
  const known = tracks.get(url);
  if (known) return known;
  const [headRes, tailRes] = await Promise.all([
    range(url, `0-${headBytes - 1}`, signal),
    range(url, `-${tailBytes}`, signal),
  ]);
  const size = Number(headRes.headers.get("content-range")?.split("/")[1]);
  const head = readHeader(await bytesOf(headRes));
  // Copied, so the cache does not hold on to the whole 64 KB read.
  const header = { preSkip: head.preSkip, pages: head.pages.map((p) => ({ ...p, bytes: p.bytes.slice() })) };
  const duration = ((readPages(await bytesOf(tailRes)).at(-1)?.granule ?? 0) - header.preSkip) / 48_000;
  if (!(size > 0) || !(duration > 0)) throw new Error("could not read the track");
  const track = { size, header, duration };
  tracks.set(url, track);
  if (tracks.size > trackLimit) tracks.delete(tracks.keys().next().value!);
  return track;
}

/** Streams only the window of the track. Resolves once the first audio is ready to send. */
export async function streamClip(
  url: string,
  start: number,
  end: number,
  signal: AbortSignal,
): Promise<AsyncGenerator<Uint8Array>> {
  const { size, header, duration } = await readTrack(url, signal);
  if (end > duration) throw new Error("window is outside the track");

  // Bit rate varies along a track, so begin further back if the first guess lands too late.
  for (const margin of [2, 8, duration]) {
    const from = Math.max(0, Math.floor((size * (start - margin)) / duration));
    const clip = clipFrom(url, from, header, start, end, signal);
    try {
      const first = await clip.next();
      if (first.done) break;
      return (async function* () {
        yield first.value;
        yield* clip;
      })();
    } catch (cause) {
      if (!(cause instanceof RangeError)) throw cause;
    }
  }
  throw new Error("could not cut the window");
}
