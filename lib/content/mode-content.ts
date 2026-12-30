import { z } from "zod";
import { promptKindSchema } from "./modes.ts";

export const modeQuestionSchema = z.object({
  mode: promptKindSchema.default("text"),
  prompt: z.string().min(1),
  mediaKey: z.string().min(1).optional(),
  mediaAlt: z.string().min(1).optional(),
  mediaProvider: z.enum(["private", "soundcloud", "external"]).optional(),
  mediaUrl: z.string().url().optional(),
  transcript: z.string().min(1).optional(),
});

export type ModeQuestion = z.infer<typeof modeQuestionSchema>;

export function modeIssues(question: ModeQuestion): string[] {
  const issues: string[] = [];
  const add = (message: string) => issues.push(message);
  if (question.mode === "image") {
    if (!question.mediaKey) add("image mode needs an opaque mediaKey");
    if (!question.mediaAlt) add("image mode needs neutral mediaAlt");
  } else if (["audio", "dialogue", "voice"].includes(question.mode)) {
    if (!question.mediaKey) add(`${question.mode} mode needs an opaque mediaKey`);
    if (
      question.mediaProvider === "soundcloud" &&
      (!question.mediaUrl || !question.mediaUrl.startsWith("https://soundcloud.com/"))
    )
      add("SoundCloud mode needs a SoundCloud track URL");
  } else if (question.mode === "test-only" && !question.prompt.startsWith("[test]")) {
    add("test-only prompts must be explicitly marked [test]");
  }
  return issues;
}
