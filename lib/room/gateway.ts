import { classifyError, parseEntry, snapshotSchema, failure, type EntryResult, type LobbySnapshot, type RoomFailure } from "@/lib/room/commands";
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
  const { data, error } = await call("create_room", { p_request_id: requestId, p_nickname: nickname, p_settings: settings });
  return error ?? parseEntry(data);
}

export async function joinRoom(requestId: string, code: string, nickname: string): Promise<EntryResult> {
  const { data, error } = await call("join_room", { p_request_id: requestId, p_code: code, p_nickname: nickname });
  return error ?? parseEntry(data);
}

export async function fetchSnapshot(roomId: string): Promise<{ ok: true; snapshot: LobbySnapshot } | RoomFailure> {
  const { data, error } = await call("room_snapshot", { p_room_id: roomId });
  if (error) return error;
  const parsed = snapshotSchema.safeParse(data);
  return parsed.success ? { ok: true, snapshot: parsed.data } : failure("unknown");
}

export async function setReady(roomId: string, ready: boolean, revision: number) {
  const { error } = await call("set_ready", { p_request_id: crypto.randomUUID(), p_room_id: roomId, p_ready: ready, p_expected_revision: revision });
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
