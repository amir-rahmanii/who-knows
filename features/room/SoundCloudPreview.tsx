"use client";
import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import type { ClipStatus } from "@/lib/media/clip-player";
import { clipSeconds } from "@/lib/content/preview";
import { ClipVisualizer } from "./ClipVisualizer";

type Widget = {
  bind: (event: string, handler: (event: { currentPosition: number }) => void) => void;
  unbind: (event: string) => void;
  play: () => void;
  pause: () => void;
};
type WidgetApi = {
  (frame: HTMLIFrameElement): Widget;
  Events: Record<"READY" | "PLAY" | "PLAY_PROGRESS" | "ERROR" | "PAUSE" | "FINISH", string>;
};

// https://developers.soundcloud.com/docs/api/html5-widget
// Use playback events instead of showing the provider's title or cover art.
export function SoundCloudPreview({ url, live }: { url: string; live: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const player = useRef<Widget | null>(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<ClipStatus>("loading");
  const [elapsed, setElapsed] = useState(0);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const api = (window as Window & { SC?: { Widget: WidgetApi } }).SC?.Widget;
    if (!live || !ready || !frame.current || !api) return;
    const widget = api(frame.current);
    player.current = widget;
    const events = api.Events;
    const timeout = setTimeout(() => setStatus("error"), 6000);
    widget.bind(events.READY, () => {
      clearTimeout(timeout);
      setStatus("idle");
    });
    widget.bind(events.PLAY, () => setStatus("playing"));
    widget.bind(events.PLAY_PROGRESS, ({ currentPosition }) => {
      const time = currentPosition / 1000;
      setElapsed(Math.min(time, clipSeconds));
      if (time >= clipSeconds) widget.pause();
    });
    widget.bind(events.ERROR, () => setStatus("error"));
    widget.bind(events.PAUSE, () => setStatus("idle"));
    widget.bind(events.FINISH, () => setStatus("ended"));
    return () => {
      clearTimeout(timeout);
      for (const event of [events.READY, events.PLAY, events.PLAY_PROGRESS, events.ERROR, events.PAUSE, events.FINISH])
        widget.unbind(event);
      player.current = null;
    };
  }, [live, ready, attempt]);
  return (
    <>
      {live && (
        <>
          <Script
            key={"api" + attempt}
            src="https://w.soundcloud.com/player/api.js"
            onReady={() => setReady(true)}
            onError={() => setStatus("error")}
          />
          <iframe
            key={attempt}
            hidden
            allow="autoplay"
            ref={frame}
            title="SoundCloud audio prompt"
            src={`https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&auto_play=false&show_user=false&show_artwork=false`}
          />
        </>
      )}
      <ClipVisualizer
        live={live}
        elapsed={elapsed}
        status={status}
        play={() => {
          if (status === "error") {
            setStatus("loading");
            setElapsed(0);
            setAttempt((n) => n + 1);
            return;
          }

          player.current?.play();
        }}
      />
    </>
  );
}
