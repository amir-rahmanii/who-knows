"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/features/ui/Button";
import { clipSeconds } from "@/lib/content/preview";
import { createClipPlayer, type ClipStatus } from "@/lib/media/clip-player";
import { sharedAudio } from "@/lib/media/shared-audio";
import { getSupabase } from "@/lib/supabase/client";

/** `live` is true only while answers are open; the clip must not run into the answer screen. */
type Props = { roomId: string; roundKey: string; live: boolean };

/** Streams the live round's clip, cut on our server. Mount with a new key for each question. */
export function AudioPreview({ roomId, roundKey, live }: Props) {
  const [status, setStatus] = useState<ClipStatus>("loading");
  const [elapsed, setElapsed] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const playRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!live) return;
    const path = `/api/rooms/${roomId}/clip`;
    const player = createClipPlayer({
      audio: sharedAudio(),
      seconds: clipSeconds,
      async prepare() {
        const { data } = await getSupabase().auth.getSession();
        if (!data.session) throw new Error("no session");
        const secure = location.protocol === "https:" ? "; Secure" : "";
        document.cookie = `clip_token=${data.session.access_token}; Path=${path}; SameSite=Strict; Max-Age=60${secure}`;
        return `${path}?round=${encodeURIComponent(roundKey)}`;
      },
      onStatus: setStatus,
      onElapsed: setElapsed,
      requestFrame: (callback) => requestAnimationFrame(callback),
      cancelFrame: (handle) => cancelAnimationFrame(handle),
    });
    playRef.current = () => void player.play();
    void player.play();
    return () => {
      playRef.current = () => {};
      player.dispose();
    };
  }, [roomId, roundKey, attempt, live]);

  if (live && status === "error") {
    return (
      <div className="flex flex-col items-center gap-3">
        <p className="text-sm text-red-700" role="alert">
          This clip could not be played.
        </p>
        <Button
          onClick={() => {
            setStatus("loading");
            setAttempt((n) => n + 1);
          }}
          variant="secondary"
        >
          Try again
        </Button>
      </div>
    );
  }
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-3">
      <progress aria-label="Clip progress" className="h-2 w-full accent-indigo-700" max={clipSeconds} value={elapsed} />
      <Button disabled={!live || status === "loading"} onClick={() => playRef.current()} variant="secondary">
        {!live
          ? "Clip ended"
          : status === "loading"
            ? "Loading clip…"
            : status === "playing"
              ? "Restart clip"
              : "Play clip"}
      </Button>
    </div>
  );
}
