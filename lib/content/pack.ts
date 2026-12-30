import { z } from "zod";
import { minTrackSeconds } from "./preview.ts";
import { promptKindSchema } from "./modes.ts";
import { modeIssues } from "./mode-content.ts";

export const spoilerLevels = ["none", "mild", "major"] as const;

export const rightsEntrySchema = z.object({
  id: z.string().min(1),
  owner: z.string().min(1),
  provenance: z.enum(["original", "licensed", "public-domain", "third-party-stream"]),
  evidence: z.string().min(1),
  permittedUses: z.array(z.string().min(1)).min(1),
  territories: z.array(z.string().min(1)).min(1),
  credit: z.string().min(1),
  reviewedAt: z.string().date(),
  reviewExpiresAt: z.string().date(),
  withdrawn: z.boolean().default(false),
});

export const questionDraftSchema = z.object({
  key: z.string().min(1),
  work: z.object({
    title: z.string().min(1),
    aliases: z.array(z.string()).default([]),
    kind: z.enum(["anime", "series", "character", "fact"]),
  }),
  characters: z.array(z.string().min(1)).default([]),
  language: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/),
  spoilerLevel: z.enum(spoilerLevels),
  source: z.string().min(1),
  rightsId: z.string().min(1),
  prompt: z.string().min(1),
  mode: promptKindSchema.default("text"),
  mediaKey: z.string().min(1).optional(),
  mediaAlt: z.string().min(1).optional(),
  mediaProvider: z.enum(["private", "soundcloud", "external"]).default("private"),
  mediaUrl: z.string().url().optional(),
  themeType: z.enum(["opening", "ending"]).optional(),
  difficulty: z.enum(["easy", "medium", "hard"]).optional(),
  metadata: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  options: z.array(z.object({ label: z.string().min(1), correct: z.boolean().default(false) })),
  verificationNote: z.string().min(1),
});

/** Where a mediaKey points. Kept apart from questions so a source can change without a new question version. */
export const externalMediaSchema = z.object({
  key: z.string().min(1),
  url: z.string().url().startsWith("https://"),
  mime: z.string().min(1),
  videoUrl: z.string().url().startsWith("https://").optional(),
  videoMime: z.string().min(1).optional(),
  videoResolution: z.number().int().positive().nullable().optional(),
  sourceUrl: z.string().url(),
  durationSeconds: z.number().positive(),
  rightsId: z.string().min(1),
});

export const packSchema = z.object({
  packVersion: z.number().int().positive(),
  name: z.string().min(1),
  rights: z.array(rightsEntrySchema),
  media: z.array(externalMediaSchema).default([]),
  questions: z.array(questionDraftSchema),
});

export type Pack = z.infer<typeof packSchema>;

export type LintIssue = { where: string; message: string };

export const normalize = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export function lintPack(input: unknown, today = new Date().toISOString().slice(0, 10)): LintIssue[] {
  const parsed = packSchema.safeParse(input);
  if (!parsed.success) {
    return parsed.error.issues.map((i) => ({ where: i.path.join(".") || "pack", message: i.message }));
  }
  const pack = parsed.data;
  const issues: LintIssue[] = [];
  const add = (where: string, message: string) => issues.push({ where, message });

  const rights = new Map<string, Pack["rights"][number]>();
  for (const r of pack.rights) {
    if (rights.has(r.id)) add(`rights.${r.id}`, "duplicate rights id");
    rights.set(r.id, r);
  }

  const media = new Set<string>();
  for (const m of pack.media) {
    if (media.has(m.key)) add(`media.${m.key}`, "duplicate media key");
    media.add(m.key);
    if (m.durationSeconds < minTrackSeconds) add(`media.${m.key}`, "track too short for a clip");
    if (!rights.has(m.rightsId)) add(`media.${m.key}`, `missing rights grant ${m.rightsId}`);
  }

  const keys = new Set<string>();
  const prompts = new Set<string>();
  const aliasOwner = new Map<string, string>();

  for (const q of pack.questions) {
    const at = `question.${q.key}`;
    for (const issue of modeIssues(q)) add(at, issue);
    if (keys.has(q.key)) add(at, "duplicate question key");
    keys.add(q.key);

    if (q.mediaProvider === "external" && !media.has(q.mediaKey ?? "")) add(at, "external media has no media entry");

    // Media questions share wording; the clip is what tells them apart.
    const p = normalize(`${q.prompt} ${q.mediaKey ?? ""}`);
    if (prompts.has(p)) add(at, "duplicate prompt");
    prompts.add(p);

    const r = rights.get(q.rightsId);
    if (!r) add(at, `missing rights grant ${q.rightsId}`);
    else {
      if (r.withdrawn) add(at, `rights ${r.id} withdrawn`);
      if (r.reviewExpiresAt < today) add(at, `rights ${r.id} review expired ${r.reviewExpiresAt}`);
    }

    if (q.options.length !== 4) add(at, `needs exactly four choices, got ${q.options.length}`);
    const correct = q.options.filter((o) => o.correct).length;
    if (correct !== 1) add(at, `needs exactly one key, got ${correct}`);
    const norm = q.options.map((o) => normalize(o.label));
    if (new Set(norm).size !== norm.length) add(at, "duplicate or equivalent options");

    for (const name of [q.work.title, ...q.work.aliases]) {
      const n = normalize(name);
      const prev = aliasOwner.get(n);
      if (prev && prev !== q.work.title) add(at, `ambiguous alias "${name}" also names "${prev}"`);
      else aliasOwner.set(n, q.work.title);
    }
  }

  if (pack.questions.length >= 20) {
    const counts = [0, 0, 0, 0];
    for (const q of pack.questions) {
      const at = q.options.findIndex((o) => o.correct);
      if (at >= 0 && at < 4) counts[at]++;
    }
    const max = Math.max(...counts);
    if (max / pack.questions.length > 0.4) add("pack", `answer position skew: ${counts.join("/")}`);
  }
  return issues;
}
