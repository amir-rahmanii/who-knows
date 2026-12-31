import { z } from "zod";
import { promptSchema } from "@/lib/content/modes";

export type RoomErrorKind =
  "rate_limited" | "exhausted" | "invalid" | "unavailable" | "timeout" | "offline" | "unknown";
export type RoomFailure = { ok: false; kind: RoomErrorKind; message: string; retryAfter?: number };

export const entryReceiptSchema = z.object({
  ok: z.literal(true),
  roomId: z.string().uuid(),
  seatId: z.string().uuid(),
  code: z.string().regex(/^\d{6}$/),
  revision: z.number().int().nonnegative(),
});
export type EntryReceipt = z.infer<typeof entryReceiptSchema>;
export type EntryResult = EntryReceipt | RoomFailure;

const failureSchema = z.object({ ok: z.literal(false), code: z.string(), retryAfter: z.number().optional() });

const messages: Record<RoomErrorKind, string> = {
  rate_limited: "Too many attempts. Wait a moment and try again.",
  exhausted: "Could not reserve a room code. Try again.",
  invalid: "Check the details and try again.",
  unavailable: "That room is unavailable. Check the code or ask the host for a new one.",
  timeout: "The request timed out. It may have gone through; retry to continue safely.",
  offline: "You appear to be offline. Reconnect and retry.",
  unknown: "Something went wrong. Try again.",
};
export const failure = (kind: RoomErrorKind, retryAfter?: number): RoomFailure => ({
  ok: false,
  kind,
  message: messages[kind],
  retryAfter,
});

/** Map a raw RPC payload or transport error into a typed result. */
export function parseEntry(data: unknown): EntryResult {
  const ok = entryReceiptSchema.safeParse(data);
  if (ok.success) return ok.data;
  const bad = failureSchema.safeParse(data);
  if (bad.success) {
    if (bad.data.code === "rate_limited") return failure("rate_limited", bad.data.retryAfter);
    if (bad.data.code === "code_exhausted") return failure("exhausted", bad.data.retryAfter);
    if (bad.data.code === "unavailable") return failure("unavailable");
  }
  return failure("unknown");
}

export function classifyError(
  error: { code?: string; message?: string; name?: string } | null | undefined,
  online = true,
): RoomFailure {
  if (!online) return failure("offline");
  if (error?.name === "AbortError" || /timeout|timed out/i.test(error?.message ?? "")) return failure("timeout");
  if (error?.code === "22023") return failure("invalid");
  if (error?.code === "P0002" || error?.code === "42501") return failure("unavailable");
  return failure("unknown");
}

/**
 * One logical attempt = one request ID. Retry after timeout or unknown outcome reuses the ID so the
 * server returns the original receipt. Edited input gets a fresh ID.
 */
export function createAttempt(newId: () => string = () => crypto.randomUUID()) {
  let id: string | null = null;
  let fingerprint = "";
  return {
    idFor(input: string) {
      if (id === null || fingerprint !== input) {
        id = newId();
        fingerprint = input;
      }
      return id;
    },
    settle() {
      id = null;
      fingerprint = "";
    },
  };
}

export type Player = {
  seatId: string;
  nickname: string;
  role: "host" | "guest";
  ready: boolean;
  connected: boolean;
  isSelf: boolean;
  audioState?: "downloading" | "ready" | "failed" | null;
  audioStateRound?: number | null;
};
export const matchSchema = z.object({
  id: z.string(),
  phase: z.enum(["countdown", "answering", "reveal", "finished", "void"]),
  revision: z.int().nonnegative(),
  audio: z.boolean().optional(),
  round: z.int().positive(),
  totalRounds: z.int().positive(),
  phaseStartedAt: z.iso.datetime({ offset: true }),
  phaseDeadlineAt: z.iso.datetime({ offset: true }),
  prompt: z
    .preprocess((value) => {
      if (value && typeof value === "object" && "text" in value && !("kind" in value))
        return { kind: "text", text: (value as { text: string }).text };
      return value;
    }, promptSchema)
    .nullable(),
  options: z.array(z.object({ id: z.string(), label: z.string() })).nullable(),
  correctOptionId: z.string().nullable(),
  mine: z.object({ optionId: z.string() }).nullable(),
  award: z.object({ points: z.number(), correct: z.boolean() }).nullable(),
  standings: z.array(z.object({ seatId: z.string(), nickname: z.string(), score: z.number(), rank: z.number() })),
});
export type MatchView = z.infer<typeof matchSchema>;

export const snapshotSchema = z
  .object({
    roomId: z.string().uuid(),
    code: z.string().regex(/^\d{6}$/),
    phase: z.enum(["lobby", "playing", "finished", "expired"]),
    revision: z.int().nonnegative(),
    serverTime: z.iso.datetime({ offset: true }),
    hostSeatId: z.string().uuid(),
    players: z.array(
      z.object({
        seatId: z.string(),
        nickname: z.string(),
        role: z.enum(["host", "guest"]),
        ready: z.boolean(),
        connected: z.boolean(),
        isSelf: z.boolean(),
        audioState: z.enum(["downloading", "ready", "failed"]).nullable().optional(),
        audioStateRound: z.int().nullable().optional(),
      }),
    ),
    settings: z.object({
      mode: z.string(),
      rounds: z.number(),
      secondsPerQuestion: z.number(),
      choicesPerQuestion: z.number(),
    }),
    match: matchSchema.nullish(),
  })
  .refine(
    (s) =>
      s.players.filter((p) => p.isSelf).length === 1 &&
      ((s.phase !== "playing" && s.phase !== "finished") || !!s.match) &&
      (s.phase !== "lobby" || !s.match) &&
      (!s.match ||
        (s.match.round <= s.match.totalRounds &&
          Date.parse(s.match.phaseDeadlineAt) >= Date.parse(s.match.phaseStartedAt))),
  );
export type LobbySnapshot = z.infer<typeof snapshotSchema>;

export const minPlayers = 2;
export const maxPlayers = 8;

export function lobbyView(s: LobbySnapshot) {
  const readyCount = s.players.filter((p) => p.ready).length;
  const self = s.players.find((p) => p.isSelf);
  const isHost = self?.seatId === s.hostSeatId;
  const startReady =
    s.players.length >= minPlayers &&
    s.players.length <= maxPlayers &&
    readyCount === s.players.length &&
    s.players.every((p) => p.connected);
  return { readyCount, self, isHost, canStart: isHost && startReady, showStart: isHost };
}
