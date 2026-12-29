import { z } from "zod";

export const protocolVersion = "v1" as const;

const roomIdSchema = z.string().uuid();
const roomCodeSchema = z.string().regex(/^\d{6}$/, "Room code must contain six digits");
const nicknameSchema = z.string().trim().min(2).max(24);

export const roomSettingsSchema = z.object({
  mode: z.enum(["anime-series-quiz"]),
  rounds: z.literal(10),
  secondsPerQuestion: z.literal(15),
  choicesPerQuestion: z.literal(4),
});

export const roomSnapshotSchema = z.object({
  protocolVersion: z.literal(protocolVersion),
  roomId: roomIdSchema,
  code: roomCodeSchema,
  phase: z.enum(["lobby", "countdown", "answering", "reveal", "finished"]),
  revision: z.number().int().nonnegative(),
  serverTime: z.string().datetime(),
  hostSeatId: z.string().uuid(),
  players: z.array(
    z.object({
      seatId: z.string().uuid(),
      nickname: nicknameSchema,
      ready: z.boolean(),
      connected: z.boolean(),
    }),
  ),
  settings: roomSettingsSchema,
});

export const createRoomCommandSchema = z.object({
  protocolVersion: z.literal(protocolVersion),
  requestId: z.string().uuid(),
  nickname: nicknameSchema,
  settings: roomSettingsSchema,
});

export const joinRoomCommandSchema = z.object({
  protocolVersion: z.literal(protocolVersion),
  requestId: z.string().uuid(),
  code: roomCodeSchema,
  nickname: nicknameSchema,
});

export type RoomSettings = z.infer<typeof roomSettingsSchema>;
export type RoomSnapshot = z.infer<typeof roomSnapshotSchema>;
export type CreateRoomCommand = z.infer<typeof createRoomCommandSchema>;
export type JoinRoomCommand = z.infer<typeof joinRoomCommandSchema>;
