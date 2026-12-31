import Image from "next/image";
import { useState } from "react";
import { SoundCloudPreview } from "./SoundCloudPreview";
import { AudioPreview } from "./AudioPreview";
import type { Prompt } from "@/lib/content/modes";

const promptLayout =
  "grid grid-cols-1 content-center justify-items-center text-center font-black leading-tight min-h-[145px] gap-2.5 py-4 choices:min-h-[clamp(175px,30vh,310px)] choices:gap-3.5 choices:py-5.5 compact:min-h-[110px] compact:gap-2 compact:py-2.5";
export const textPrompt = promptLayout + " text-prompt text-balance";
const audioPrompt = promptLayout + " text-caption";
type Props = { prompt: Prompt; roomId: string; roundKey: string; live: boolean };

export function ModePrompt({ prompt, roomId, roundKey, live }: Props) {
  const [failed, setFailed] = useState(false);
  switch (prompt.kind) {
    case "text":
    case "test-only":
      return (
        <p className={textPrompt} aria-live="polite">
          {prompt.text}
        </p>
      );
    case "image":
      return (
        <figure className={promptLayout + " text-lg"}>
          <div className="grid h-[clamp(135px,24svh,260px)] w-full place-items-center overflow-hidden rounded-control bg-frame choices:h-[clamp(145px,32svh,360px)] compact:h-[20svh]">
            {prompt.mediaUrl && !failed ? (
              <Image
                className="size-full min-h-0 object-contain"
                unoptimized
                loading="eager"
                alt={prompt.alt}
                onError={() => setFailed(true)}
                src={prompt.mediaUrl}
                width={640}
                height={360}
              />
            ) : (
              <span role="alert">Image unavailable</span>
            )}
          </div>
          <figcaption>{prompt.alt}</figcaption>
        </figure>
      );
    case "audio":
      return (
        <div className={audioPrompt}>
          <p>{prompt.text ?? "Listen and choose the matching show."}</p>
          {!prompt.mediaUrl ? (
            <span>Clip unavailable</span>
          ) : prompt.provider === "soundcloud" ? (
            <SoundCloudPreview url={prompt.mediaUrl} live={live} />
          ) : (
            <AudioPreview key={roundKey} live={live} roomId={roomId} roundKey={roundKey} />
          )}
        </div>
      );
    case "dialogue":
    case "voice":
      return (
        <div className={audioPrompt}>
          <p>Who is talking?</p>
          {!live ? (
            "Clip ended"
          ) : prompt.mediaUrl && !failed ? (
            <audio
              className="max-w-full"
              controls
              preload="metadata"
              onError={() => setFailed(true)}
              src={prompt.mediaUrl}
            />
          ) : (
            "Clip unavailable"
          )}
        </div>
      );
  }
}
