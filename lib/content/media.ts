import { z } from "zod";

export const maxMediaBytes = 5 * 1024 * 1024;
export const maxAudioSeconds = 30;
const unsafeNames = /(spoiler|title|episode|s\d{1,2}e\d{1,2}|character|official)/i;

export const mediaItemSchema = z.object({
  key: z.string().min(1),
  kind: z.enum(["audio", "image"]),
  path: z.string().regex(/^[a-z0-9][a-z0-9/_-]*\.(mp3|ogg|webp|jpg|png)$/, "path must be opaque lowercase"),
  bytes: z.number().int().positive(),
  mime: z.enum(["audio/mpeg", "audio/ogg", "image/webp", "image/jpeg", "image/png"]),
  durationSeconds: z.number().positive().optional(),
  loudnessLufs: z.number().optional(),
  transcript: z.string().optional(),
  credit: z.string().optional(),
  rightsId: z.string().min(1),
  stripped: z.boolean(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
});

export const mediaManifestSchema = z.object({ items: z.array(mediaItemSchema) });
export type MediaItem = z.infer<typeof mediaItemSchema>;

export function lintMedia(input: unknown): { where: string; message: string }[] {
  const parsed = mediaManifestSchema.safeParse(input);
  if (!parsed.success) return parsed.error.issues.map((i) => ({ where: i.path.join(".") || "manifest", message: i.message }));
  const issues: { where: string; message: string }[] = [];
  for (const m of parsed.data.items) {
    const at = `media.${m.key}`;
    const add = (message: string) => issues.push({ where: at, message });
    if (!m.credit) add("missing credit");
    if (m.bytes > maxMediaBytes) add("file too large");
    if (unsafeNames.test(m.path)) add("path reveals the answer");
    if (!m.stripped) add("metadata not stripped");
    if (m.kind === "audio") {
      if (m.durationSeconds === undefined || m.durationSeconds > maxAudioSeconds) add(`audio duration must be <= ${maxAudioSeconds}s`);
      if (!m.transcript) add("audio needs transcript");
      if (m.loudnessLufs === undefined || m.loudnessLufs < -23 || m.loudnessLufs > -14) add("loudness outside -23..-14 LUFS");
      if (!m.mime.startsWith("audio/")) add("mime does not match kind");
    } else {
      if (!m.mime.startsWith("image/")) add("mime does not match kind");
      if (!m.width || !m.height || m.width > 1600 || m.height > 1600) add("image dimensions missing or over 1600px");
    }
  }
  return issues;
}
