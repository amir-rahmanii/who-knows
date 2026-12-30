import type { Prompt } from "@/lib/content/modes";

type Props = { prompt: Prompt };

/** Renders a registered prompt kind without exposing answer-bearing metadata. */
export function ModePrompt({ prompt }: Props) {
  switch (prompt.kind) {
    case "text":
    case "test-only":
      return (
        <p aria-live="polite" className="py-8 text-center text-2xl font-semibold tracking-tight sm:py-10">
          {prompt.text}
        </p>
      );
    case "image":
      return (
        <figure className="space-y-3 py-6 text-center">
          {prompt.mediaUrl ? (
            <img
              alt={prompt.alt}
              className="mx-auto max-h-72 rounded-lg object-contain"
              height={288}
              src={prompt.mediaUrl}
              width={512}
            />
          ) : null}
          {!prompt.mediaUrl ? (
            <div className="mx-auto flex min-h-40 items-center justify-center rounded-lg bg-zinc-100 px-4 text-sm text-zinc-600">
              Approved image prompt · {prompt.mediaKey}
            </div>
          ) : null}
          <figcaption className="text-sm text-zinc-600">{prompt.alt}</figcaption>
        </figure>
      );
    case "audio":
      return (
        <div className="space-y-4 py-8 text-center">
          <p className="text-lg font-semibold">{prompt.text ?? "Listen and choose the matching work."}</p>
          {prompt.provider === "soundcloud" && prompt.mediaUrl ? (
            <iframe
              allow="autoplay"
              className="mx-auto h-166 w-full max-w-xl rounded-lg border-0"
              title="SoundCloud audio prompt"
              src={`https://w.soundcloud.com/player/?url=${encodeURIComponent(prompt.mediaUrl)}&auto_play=false&hide_related=true&show_comments=false&show_user=true&visual=false`}
            />
          ) : prompt.mediaUrl ? (
            <audio
              autoPlay
              className="mx-auto w-full"
              controls
              key={prompt.mediaUrl}
              preload="metadata"
              src={prompt.mediaUrl}
            />
          ) : null}
          <p className="text-sm text-zinc-500">Audio item {prompt.mediaKey}</p>
          <p className="text-xs text-zinc-500">Playback is enabled only after the room gesture and readiness checks.</p>
        </div>
      );
    case "dialogue":
    case "voice":
      return (
        <div className="space-y-4 py-8 text-center">
          <p className="text-lg font-semibold">Who is talking?</p>
          {prompt.mediaUrl ? (
            <audio className="mx-auto w-full" controls preload="metadata" src={prompt.mediaUrl} />
          ) : null}
          <p className="text-sm text-zinc-500">Voice item {prompt.mediaKey}</p>
        </div>
      );
  }
}
