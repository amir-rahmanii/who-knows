import type { Prompt } from "@/lib/content/modes";

type Props = { prompt: Prompt };

/** Renders a registered prompt kind without exposing answer-bearing metadata. */
export function ModePrompt({ prompt }: Props) {
  switch (prompt.kind) {
    case "text":
    case "test-only":
      return <p aria-live="polite" className="py-8 text-center text-2xl font-semibold tracking-tight sm:py-10">{prompt.text}</p>;
    case "image":
      return (
        <figure className="space-y-3 py-6 text-center">
          <div className="mx-auto flex min-h-40 items-center justify-center rounded-lg bg-zinc-100 px-4 text-sm text-zinc-600">
            Approved image prompt · {prompt.mediaKey}
          </div>
          <figcaption className="text-sm text-zinc-600">{prompt.alt}</figcaption>
        </figure>
      );
    case "audio":
      return (
        <div className="space-y-4 py-8 text-center">
          <p className="text-lg font-semibold">Listen and choose the matching work.</p>
          <p className="text-sm text-zinc-500">Audio item {prompt.mediaKey}</p>
          <p className="text-xs text-zinc-500">Playback is enabled only after the room gesture and readiness checks.</p>
        </div>
      );
    case "dialogue":
    case "voice":
      return (
        <div className="space-y-4 py-8 text-center">
          <p className="text-lg font-semibold">Who is talking?</p>
          <p className="text-sm text-zinc-500">Voice item {prompt.mediaKey}</p>
        </div>
      );
  }
}
