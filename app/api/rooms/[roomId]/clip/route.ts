import { createClient } from "@supabase/supabase-js";
import { readPublicEnvironment } from "@/lib/env";
import { byteRange } from "@/lib/media/byte-range";
import { createClipHub } from "@/lib/media/clip-hub";
import { streamClip } from "@/lib/media/fetch-clip";
import { createRateLimiter } from "@/lib/media/rate-limit";
import { serverClip } from "@/lib/content/preview";
import { snapshotSchema } from "@/lib/room/commands";

const mediaHost = "https://a.animethemes.moe/";
const hub = createClipHub();
// A normal round needs one to four requests; replays add one each.
const perPlayer = createRateLimiter(40, 60_000);
// Checked before the database is asked, so one session cannot flood it either.
const perToken = createRateLimiter(60, 60_000);

const headers = { "content-type": "audio/ogg", "cache-control": "private, no-store", "accept-ranges": "bytes" };

function fail(status: number, extra: Record<string, string> = {}) {
  return new Response(null, { status, headers: { "cache-control": "no-store", ...extra } });
}

/** A complete clip has a known length, so any range of it can be served. */
function serve(bytes: Uint8Array<ArrayBuffer>, rangeHeader: string | null) {
  const range = byteRange(rangeHeader, bytes.length);
  if (range === "unsatisfiable") return fail(416, { "content-range": `bytes */${bytes.length}` });
  if (!range) return new Response(bytes, { headers: { ...headers, "content-length": String(bytes.length) } });
  return new Response(bytes.subarray(range.start, range.end + 1), {
    status: 206,
    headers: {
      ...headers,
      "content-length": String(range.end - range.start + 1),
      "content-range": `bytes ${range.start}-${range.end}/${bytes.length}`,
    },
  });
}

/** The 15s clip of the live round. The caller's own session decides what they may hear. */
export async function GET(request: Request, { params }: { params: Promise<{ roomId: string }> }) {
  // An <audio> element cannot send headers, so the player passes its session in a cookie for this path.
  const token = /(?:^|;\s*)clip_token=([\w.-]+)/.exec(request.headers.get("cookie") ?? "")?.[1];
  if (!token) return fail(401);
  const tooManyForToken = perToken.hit(token);
  if (tooManyForToken) return fail(429, { "retry-after": String(tooManyForToken) });
  const { roomId } = await params;

  const env = readPublicEnvironment();
  const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const requestedRound = new URL(request.url).searchParams.get("round");
  const preload = new URL(request.url).searchParams.get("preload") === "1";
  if (preload) {
    const [matchId, roundText] = requestedRound?.split(":") ?? [];
    const roundNumber = Number(roundText);
    if (!matchId || !Number.isInteger(roundNumber)) return fail(404);
    const { data, error } = await supabase.rpc("room_clip_preload", {
      p_room_id: roomId,
      p_round: roundNumber,
    });
    const clip = data as {
      matchId?: string;
      round?: number;
      mediaUrl?: string;
      startTime?: number;
      endTime?: number;
    } | null;
    if (error || !clip || clip.matchId !== matchId || clip.round !== roundNumber) return fail(404);
    if (!clip.mediaUrl?.startsWith(mediaHost)) return fail(404);
    const window = serverClip(clip.startTime, clip.endTime);
    if (!window) return fail(404);
    return streamResponse(request, clip.mediaUrl, window);
  }

  const { data, error } = await supabase.rpc("room_snapshot", { p_room_id: roomId });
  if (error) return fail(403);

  const snapshot = snapshotSchema.safeParse(data).data;
  const seat = snapshot?.players.find((p) => p.isSelf)?.seatId;
  if (!seat) return fail(403);
  const tooMany = perPlayer.hit(seat);
  if (tooMany) return fail(429, { "retry-after": String(tooMany) });

  const match = snapshot?.match;
  const round = requestedRound;
  if (
    snapshot?.roomId !== roomId ||
    match?.phase !== "answering" ||
    Date.parse(snapshot.serverTime) >= Date.parse(match.phaseDeadlineAt) ||
    round !== match.id + ":" + match.round
  )
    return fail(404);
  const prompt = match.prompt;
  if (prompt?.kind !== "audio" || !prompt.mediaUrl?.startsWith(mediaHost)) return fail(404);
  const window = serverClip(prompt.startTime, prompt.endTime);
  if (!window) return fail(404);

  const mediaUrl = prompt.mediaUrl;
  return streamResponse(request, mediaUrl, window);
}

async function streamResponse(request: Request, mediaUrl: string, window: { start: number; end: number }) {
  const key = `${mediaUrl}#${window.start}`;
  const rangeHeader = request.headers.get("range");
  const finished = hub.finished(key);
  if (finished) return serve(finished, rangeHeader);

  const reader = hub.join(key, (signal) => streamClip(mediaUrl, window.start, window.end, signal));
  request.signal.addEventListener("abort", reader.leave, { once: true });
  if (request.signal.aborted) reader.leave();
  try {
    // While downloading, the length is unknown. "bytes=0-" may be answered with the whole stream (200);
    // any other range needs the length, so it waits for the complete clip.
    if (rangeHeader && rangeHeader !== "bytes=0-") return serve(await reader.whole(), rangeHeader);
    await reader.ready();
    return new Response(reader.stream(), { headers });
  } catch (cause) {
    reader.leave();
    if (!request.signal.aborted) console.error("clip failed", cause);
    return fail(502);
  }
}
