import { z } from "zod";
export const nicknameFormSchema = z.object({
  nickname: z.string().trim().min(2, "Use at least 2 characters").max(24, "Use 24 characters or fewer"),
});
export const joinRoomFormSchema = nicknameFormSchema.extend({
  code: z.string().regex(/^\d{6}$/, "Enter the six-digit room code"),
});
export type NicknameForm = z.infer<typeof nicknameFormSchema>;
export type JoinRoomForm = z.infer<typeof joinRoomFormSchema>;
