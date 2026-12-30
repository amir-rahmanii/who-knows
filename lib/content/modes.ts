import { z } from "zod";

/** Prompt kinds are deliberately closed so an unrecognized content version cannot start a match. */
export const promptKindSchema = z.enum(["text", "audio", "image", "dialogue", "voice", "test-only"]);
export type PromptKind = z.infer<typeof promptKindSchema>;
export const embedProviderSchema = z.enum(["soundcloud"]);
export type EmbedProvider = z.infer<typeof embedProviderSchema>;

const basePrompt = z.object({ kind: promptKindSchema });
export const promptSchema = z.discriminatedUnion("kind", [
  basePrompt.extend({ kind: z.literal("text"), text: z.string().min(1) }),
  basePrompt.extend({
    kind: z.literal("audio"),
    text: z.string().min(1).optional(),
    themeType: z.enum(["opening", "ending"]).optional(),
    mediaKey: z.string().min(1),
    mediaUrl: z.string().url().optional(),
    provider: embedProviderSchema.optional(),
    startTime: z.number().nonnegative().optional(),
    endTime: z.number().positive().optional(),
  }),
  basePrompt.extend({
    kind: z.literal("image"),
    mediaKey: z.string().min(1),
    mediaUrl: z.string().url().optional(),
    alt: z.string().min(1),
  }),
  basePrompt.extend({
    kind: z.literal("dialogue"),
    mediaKey: z.string().min(1),
    mediaUrl: z.string().url().optional(),
    transcript: z.string().min(1).optional(),
  }),
  basePrompt.extend({
    kind: z.literal("voice"),
    mediaKey: z.string().min(1),
    mediaUrl: z.string().url().optional(),
    transcript: z.string().min(1).optional(),
  }),
  basePrompt.extend({ kind: z.literal("test-only"), text: z.string().min(1) }),
]);
export type Prompt = z.infer<typeof promptSchema>;
