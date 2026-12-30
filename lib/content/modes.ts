import { z } from "zod";

/** Prompt kinds are deliberately closed so an unrecognized content version cannot start a match. */
export const promptKindSchema = z.enum([
  "text",
  "audio",
  "image",
  "dialogue",
  "voice",
  "test-only",
]);
export type PromptKind = z.infer<typeof promptKindSchema>;
export const embedProviderSchema = z.enum(["soundcloud"]);
export type EmbedProvider = z.infer<typeof embedProviderSchema>;

const basePrompt = z.object({ kind: promptKindSchema });
export const promptSchema = z.discriminatedUnion("kind", [
  basePrompt.extend({ kind: z.literal("text"), text: z.string().min(1) }),
  basePrompt.extend({ kind: z.literal("audio"), text: z.string().min(1).optional(), themeType: z.enum(["opening", "ending"]).optional(), mediaKey: z.string().min(1), mediaUrl: z.string().url().optional(), provider: embedProviderSchema.optional(), durationSeconds: z.number().positive().optional() }),
  basePrompt.extend({ kind: z.literal("image"), mediaKey: z.string().min(1), mediaUrl: z.string().url().optional(), alt: z.string().min(1) }),
  basePrompt.extend({ kind: z.literal("dialogue"), mediaKey: z.string().min(1), mediaUrl: z.string().url().optional(), transcript: z.string().min(1).optional() }),
  basePrompt.extend({ kind: z.literal("voice"), mediaKey: z.string().min(1), mediaUrl: z.string().url().optional(), transcript: z.string().min(1).optional() }),
  basePrompt.extend({ kind: z.literal("test-only"), text: z.string().min(1) }),
]);
export type Prompt = z.infer<typeof promptSchema>;

export type ModeDefinition = {
  kind: PromptKind;
  label: string;
  optional: boolean;
  validate: (prompt: unknown) => prompt is Prompt;
};

const definition = (kind: PromptKind, label: string, optional: boolean): ModeDefinition => ({
  kind,
  label,
  optional,
  validate: (prompt): prompt is Prompt => promptSchema.safeParse(prompt).success && (prompt as { kind: PromptKind }).kind === kind,
});

/** Every renderer and publisher uses this registry. Adding a mode never changes lobby or scoring. */
export const modeRegistry = {
  text: definition("text", "Anime & Series Quiz", false),
  audio: definition("audio", "OP Battle", true),
  image: definition("image", "Image prompts", true),
  dialogue: definition("dialogue", "Who’s Talking?", true),
  voice: definition("voice", "Who’s Talking?", true),
  "test-only": definition("test-only", "Adapter test prompt", true),
} as const satisfies Record<PromptKind, ModeDefinition>;

export function parsePrompt(input: unknown): Prompt | null {
  const parsed = promptSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
