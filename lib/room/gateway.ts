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
      return error ? { data: null, error: classifyError(error) } : { data, error: null };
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
  return parsed.success ? { ok: true, snapshot: parsed.data, sentAt, receivedAt } : failure("unknown");
}

export async function setReady(roomId: string, ready: boolean, revision: number) {
  const { error } = await call("set_ready", {
    p_request_id: crypto.randomUUID(),
    p_room_id: roomId,
    p_ready: ready,
    p_expected_revision: revision,
  });
  return error;
}

export async function heartbeat(roomId: string) {
  const { error } = await call("heartbeat_room", { p_request_id: crypto.randomUUID(), p_room_id: roomId });
  return error;
}

export async function leaveRoom(roomId: string) {
  const { error } = await call("leave_room", { p_request_id: crypto.randomUUID(), p_room_id: roomId });
  return error;
}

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
  const d = data as { ok?: boolean; code?: string } | null;
  if (d?.ok) return { ok: true };
  const code = d?.code ?? "unknown";
  return { ok: false, code, message: startMessages[code] ?? "Could not start the game." };
}

export async function advanceMatch(roomId: string, matchRevision: number) {
  const { error } = await call("advance_match", { p_room_id: roomId, p_expected_revision: matchRevision });
  return error;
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
  const d = data as { ok?: boolean; code?: string } | null;
  return d?.ok ? { ok: true } : { ok: false, code: d?.code ?? "unknown" };
}
