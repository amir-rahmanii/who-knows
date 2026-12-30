"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/features/ui/Button";
import { clipSeconds, serverClip } from "@/lib/content/preview";

type Props = { src: string; startTime?: number; endTime?: number };
type Status = "loading" | "idle" | "buffering" | "playing" | "error";

/** Plays the clip the server chose for this round. Mount with a new key for each question. */
export function AudioPreview({ src, startTime, endTime }: Props) {
  const [status, setStatus] = useState<Status>("loading");
  const [elapsed, setElapsed] = useState(0);
  const playRef = useRef<() => void>(() => {});

  useEffect(() => {
    const clip = serverClip(startTime, endTime);
    if (!clip) return;
    const audio = new Audio();
    let ready = false;
    let frame = 0;
    let disposed = false;

    const update = () => {
      if (audio.paused || audio.seeking) return;
      // A browser that ignored the seek would otherwise play the track from the top.
      if (audio.currentTime < clip.start - 0.5) {
        setStatus("error");
        return audio.pause();
      }
      setElapsed(Math.max(0, Math.min(audio.currentTime, clip.end) - clip.start));
      if (audio.currentTime >= clip.end) audio.pause();
    };
    // Animation frames give a precise stop; "timeupdate" still fires when the tab is hidden.
    const tick = () => {
      update();
      if (!audio.paused) frame = requestAnimationFrame(tick);
    };
    const play = () => {
      if (!ready) return;
      cancelAnimationFrame(frame);
      audio.currentTime = clip.start;
      setElapsed(0);
      // Rejected when the browser blocks sound before a click. The play button covers that.
      audio.play().then(
        () => {
          if (!disposed) frame = requestAnimationFrame(tick);
        },
        () => {
          if (!disposed) setStatus((s) => (s === "error" ? s : "idle"));
        },
      );
    };
    playRef.current = play;

    audio.onloadedmetadata = () => {
      // Never play a shorter clip silently.
      if (audio.duration < clip.end - 0.1) return setStatus("error");
      ready = true;
      setStatus("idle");
      play();
    };
    audio.onplaying = () => setStatus("playing");
    audio.onwaiting = () => setStatus("buffering");
    audio.onpause = () => setStatus((s) => (s === "error" ? s : "idle"));
    audio.ontimeupdate = update;
    audio.onerror = () => setStatus("error");
    audio.preload = "metadata";
    audio.src = src;

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      audio.onloadedmetadata =
        audio.onplaying =
        audio.onwaiting =
        audio.onpause =
        audio.ontimeupdate =
        audio.onerror =
          null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load(); // stops the download
    };
  }, [src, startTime, endTime]);

  if (status === "error" || !serverClip(startTime, endTime)) {
    return (
      <p className="text-sm text-red-700" role="alert">
        This clip could not be played in your browser.
      </p>
    );
  }
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-3">
      <progress aria-label="Clip progress" className="h-2 w-full accent-indigo-700" max={clipSeconds} value={elapsed} />
      <Button disabled={status === "loading"} onClick={() => playRef.current()} variant="secondary">
        {status === "loading" || status === "buffering"
          ? "Loading clip…"
          : status === "playing"
            ? "Restart clip"
            : "Play clip"}
      </Button>
    </div>
  );
}
