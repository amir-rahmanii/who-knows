import { z } from "zod";
import {
  classifyError,
  parseEntry,
  snapshotSchema,
  failure,
  type EntryResult,
  type LobbySnapshot,
  type RoomFailure,
} from "@/lib/room/commands";
import { ensureGuestSession, getSupabase } from "@/lib/supabase/client";

const rejection = z.object({ ok: z.literal(false), code: z.string(), retryAfter: z.number().nonnegative().optional() });
const timeoutMs = 10_000;
const settings = { mode: "anime-series-quiz", rounds: 10, secondsPerQuestion: 15, choicesPerQuestion: 4 };

async function call(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: RoomFailure | null }> {
  const online = typeof navigator === "undefined" || navigator.onLine;
  if (!online) return { data: null, error: failure("offline") };
  try {
    const supabase = getSupabase();
    await ensureGuestSession(supabase);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const { data, error } = await supabase.rpc(fn, args).abortSignal(controller.signal);
      if (controller.signal.aborted) return { data: null, error: failure("timeout") };
      if (error) return { data: null, error: classifyError(error) };
      const rejected = rejection.safeParse(data).data;
      if (rejected?.code === "rate_limited") return { data: null, error: failure("rate_limited", rejected.retryAfter) };
      return { data, error: null };
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    return { data: null, error: classifyError(e as Error, navigator.onLine) };
  }
}

export async function createRoom(requestId: string, nickname: string): Promise<EntryResult> {
  const { data, error } = await call("create_room", {
    p_request_id: requestId,
    p_nickname: nickname,
    p_settings: settings,
  });
  return error ?? parseEntry(data);
}

export async function joinRoom(requestId: string, code: string, nickname: string): Promise<EntryResult> {
  const { data, error } = await call("join_room", { p_request_id: requestId, p_code: code, p_nickname: nickname });
  return error ?? parseEntry(data);
}

export type FetchedSnapshot = { ok: true; snapshot: LobbySnapshot; sentAt: number; receivedAt: number };
export async function fetchSnapshot(roomId: string): Promise<FetchedSnapshot | RoomFailure> {
  const sentAt = performance.now();
  const { data, error } = await call("room_snapshot", { p_room_id: roomId });
  const receivedAt = performance.now();
  if (error) return error;
  const parsed = snapshotSchema.safeParse(data);
  return parsed.success && parsed.data.roomId === roomId
    ? { ok: true, snapshot: parsed.data, sentAt, receivedAt }
    : failure("unknown");
}

export async function setReady(roomId: string, ready: boolean, revision: number) {
  const { data, error } = await call("set_ready", {
    p_request_id: crypto.randomUUID(),
    p_room_id: roomId,
    p_ready: ready,
    p_expected_revision: revision,
  });
  const receipt = z.object({ roomId: z.literal(roomId), ready: z.literal(ready), revision: z.int().nonnegative() });
  return error ?? (receipt.safeParse(data).success ? null : failure("unknown"));
}

export async function heartbeat(roomId: string): Promise<{ error: RoomFailure | null; revision?: number }> {
  const { data, error } = await call("heartbeat_room", { p_request_id: crypto.randomUUID(), p_room_id: roomId });
  const receipt = z.object({
    roomId: z.literal(roomId),
    seatId: z.uuid(),
    serverTime: z.iso.datetime({ offset: true }),
    // Optional so a client deployed ahead of its migration keeps its lease without errors.
    revision: z.int().nonnegative().optional(),
  });
  if (error) return { error };
  const parsed = receipt.safeParse(data);
  return parsed.success ? { error: null, revision: parsed.data.revision } : { error: failure("unknown") };
}

export async function leaveRoom(roomId: string, requestId: string) {
  const { data, error } = await call("leave_room", { p_request_id: requestId, p_room_id: roomId });
  return (
    error ??
    (z.object({ ok: z.literal(true), roomId: z.literal(roomId) }).safeParse(data).success ? null : failure("unknown"))
  );
}

const startReceipt = z.discriminatedUnion("ok", [z.object({ ok: z.literal(true), matchId: z.uuid() }), rejection]);
const advanceReceipt = z.object({ ok: z.literal(true), advanced: z.boolean() });
export type StartResult = { ok: true } | { ok: false; code: string; message: string };
const startMessages: Record<string, string> = {
  not_ready: "Everyone must be ready.",
  too_few: "At least two players are needed.",
  stale_leases: "A player looks disconnected. Wait a moment and retry.",
  stale_revision: "The room changed. Try again.",
  pool_short: "Not enough questions are available right now. Try again soon.",
  not_host: "Only the host can start.",
  unavailable: "This room is unavailable.",
};

export async function startMatch(requestId: string, roomId: string, revision: number): Promise<StartResult> {
  const { data, error } = await call("start_match", {
    p_request_id: requestId,
    p_room_id: roomId,
    p_expected_revision: revision,
  });
  if (error) return { ok: false, code: error.kind, message: error.message };
  const d = startReceipt.safeParse(data).data;
  if (d?.ok) return { ok: true };
  const code = d?.code ?? "unknown";
  return {
    ok: false,
    code,
    message: Object.hasOwn(startMessages, code) ? startMessages[code] : "Could not start the game.",
  };
}

export async function advanceMatch(roomId: string, matchRevision: number) {
  const { data, error } = await call("advance_match", { p_room_id: roomId, p_expected_revision: matchRevision });
  return error ?? (advanceReceipt.safeParse(data).success ? null : failure("unknown"));
}

export async function markAudioReady(roomId: string, round: number) {
  const { data, error } = await call("update_audio_state", {
    p_room_id: roomId,
    p_round: round,
    p_state: "ready",
  });
  if (error) return error;
  return z.object({ ok: z.literal(true), round: z.literal(round), state: z.literal("ready") }).safeParse(data).success
    ? null
    : failure("unknown");
}

export async function markAudioState(roomId: string, round: number, state: "downloading" | "failed") {
  const { data, error } = await call("update_audio_state", { p_room_id: roomId, p_round: round, p_state: state });
  if (error) return error;
  return z.object({ ok: z.literal(true), round: z.literal(round), state: z.literal(state) }).safeParse(data).success
    ? null
    : failure("unknown");
}

export type AnswerResult = { ok: true } | { ok: false; code: string };
export async function submitAnswer(
  requestId: string,
  roomId: string,
  round: number,
  optionId: string,
): Promise<AnswerResult> {
  const { data, error } = await call("submit_answer", {
    p_request_id: requestId,
    p_room_id: roomId,
    p_round: round,
    p_option_id: optionId,
  });
  if (error) return { ok: false, code: error.kind };
  const d = z
    .discriminatedUnion("ok", [
      z.object({ ok: z.literal(true), round: z.literal(round), optionId: z.literal(optionId) }),
      rejection,
    ])
    .safeParse(data).data;
  return d?.ok ? { ok: true } : { ok: false, code: d?.code ?? "unknown" };
}
