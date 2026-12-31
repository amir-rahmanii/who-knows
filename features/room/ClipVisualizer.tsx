"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { clipSeconds } from "@/lib/content/preview";
import type { ClipStatus } from "@/lib/media/clip-player";
import { clipSpectrum } from "@/lib/media/clip-spectrum";
import { sharedAudio } from "@/lib/media/shared-audio";
import { Button } from "@/features/ui/Button";
import { Icon } from "@/features/ui/Icon";
import { cn } from "@/lib/ui";
import { createRibbonPainter } from "./drawRibbons";

type Props = { live: boolean; elapsed: number; status: ClipStatus; play: () => void; native?: boolean };

function Ribbons({ elapsed, playing, native }: { elapsed: number; playing: boolean; native: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const paint = useRef<ReturnType<typeof createRibbonPainter>>(undefined);
  const spectrum = useRef<ReturnType<typeof clipSpectrum>>(undefined);
  const reduced = useRef(false);
  const draw = useEffectEvent(() => {
    const position = reduced.current ? Math.floor(elapsed) : elapsed;
    paint.current?.(position, spectrum.current?.read(), playing, reduced.current);
  });
  useEffect(() => {
    const node = canvas.current!;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const resize = () => {
      paint.current = createRibbonPainter(node);
      draw();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    const update = () => {
      reduced.current = motion.matches;
      spectrum.current?.dispose();
      spectrum.current = native && playing && !motion.matches ? clipSpectrum(sharedAudio()) : undefined;
      draw();
    };
    update();
    motion.addEventListener("change", update);
    return () => {
      motion.removeEventListener("change", update);
      observer.disconnect();
      spectrum.current?.dispose();
      spectrum.current = undefined;
    };
  }, [native, playing]);
  // The player already ticks on animation frames. No free-running visual clock.
  useEffect(() => {
    draw();
  }, [elapsed]);
  return (
    <canvas
      aria-hidden="true"
      ref={canvas}
      className={cn(
        "block h-[clamp(84px,13svh,118px)] w-full choices:h-[clamp(120px,17svh,176px)] compact:h-16 motion-safe:transition-[opacity,scale] motion-safe:ease-game motion-safe:duration-300",
        !playing && "opacity-65 motion-safe:scale-y-50",
      )}
    />
  );
}

function stamp(seconds: number) {
  return "0:" + String(Math.floor(seconds)).padStart(2, "0");
}

export function ClipVisualizer({ live, elapsed, status, play, native = false }: Props) {
  const ended = !live || status === "ended" || elapsed >= clipSeconds;
  const playing = !ended && status === "playing";
  const action = ended
    ? null
    : status === "error"
      ? "Try again"
      : status === "idle"
        ? elapsed > 0
          ? "Resume"
          : "Play clip"
        : null;
  const label = ended
    ? "Clip ended"
    : playing
      ? "Listening"
      : status === "error"
        ? "Clip unavailable"
        : status === "idle"
          ? "Paused"
          : elapsed > 0
            ? "Buffering…"
            : "Loading clip…";
  return (
    <div className="w-full max-w-[550px] text-sm tabular-nums">
      <Ribbons elapsed={elapsed} playing={playing} native={native} />
      <progress className="sr-only" aria-label="Clip progress" max={clipSeconds} value={elapsed} />
      <div className="grid min-h-11 grid-cols-[1fr_auto_1fr] items-center px-2">
        <span className="justify-self-start text-gold">{stamp(elapsed)}</span>
        {action ? (
          <Button className="min-h-11 gap-1.5 px-3 py-1 text-sm text-lilac" variant="quiet" onClick={play}>
            <span className="sr-only">{label}. </span>
            {status !== "error" && <Icon name="play" size={14} />}
            {action}
          </Button>
        ) : (
          <span
            role="status"
            className="flex items-center justify-center gap-2 text-xs font-extrabold tracking-[.13em] text-muted uppercase"
          >
            {playing && <Icon name="headphones" size={16} />}
            {label}
          </span>
        )}
        <span className="justify-self-end text-lilac">{stamp(clipSeconds)}</span>
      </div>
    </div>
  );
}
