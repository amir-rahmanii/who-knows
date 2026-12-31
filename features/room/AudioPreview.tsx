"use client";

import { useEffect, useRef, useState } from "react";
import { ClipVisualizer } from "./ClipVisualizer";
import { clipSeconds } from "@/lib/content/preview";
import { createClipPlayer, type ClipStatus } from "@/lib/media/clip-player";
import { sharedAudio } from "@/lib/media/shared-audio";
import { getSupabase } from "@/lib/supabase/client";
import { cancelPreload, releaseClip, takeReadyClip } from "@/lib/media/clip-preloader";

/** `live` is true only while answers are open; the clip must not run into the answer screen. */
type Props = { roomId: string; roundKey: string; live: boolean };

/** Streams the live round's clip, cut on our server. Mount with a new key for each question. */
export function AudioPreview({ roomId, roundKey, live }: Props) {
  const [status, setStatus] = useState<ClipStatus>("loading");
  const [elapsed, setElapsed] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const playRef = useRef<() => void>(() => {});
  const sourceRef = useRef<string | null>(null);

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
        const preloaded = takeReadyClip(path, roundKey);
        if (preloaded) {
          sourceRef.current = await preloaded;
          return sourceRef.current;
        }
        cancelPreload(path, roundKey);
        return `${path}?round=${encodeURIComponent(roundKey)}`;
      },
      onStatus: setStatus,
      onElapsed: setElapsed,
      requestFrame: (callback) => requestAnimationFrame(callback),
      cancelFrame: (handle) => cancelAnimationFrame(handle),
    });
    playRef.current = () => void player.resume();
    void player.play();
    return () => {
      playRef.current = () => {};
      player.dispose();
      if (sourceRef.current) releaseClip(sourceRef.current);
      sourceRef.current = null;
    };
  }, [roomId, roundKey, attempt, live]);

  return (
    <ClipVisualizer
      native
      live={live}
      elapsed={elapsed}
      status={status}
      play={() => {
        setStatus("loading");
        if (status === "error") setAttempt((n) => n + 1);
        else playRef.current();
      }}
    />
  );
}
