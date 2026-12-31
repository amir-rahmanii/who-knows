"use client";

import { useSyncExternalStore } from "react";
import { Button } from "@/features/ui/Button";
import { Icon } from "@/features/ui/Icon";
import type { LobbySnapshot } from "@/lib/room/commands";
import { getClipPreloadSnapshot, subscribeClipPreload, type ClipPreloadSnapshot } from "@/lib/media/clip-preloader";
import { cn } from "@/lib/ui";

type Props = {
  players: LobbySnapshot["players"];
  round: number;
  roundKey: string;
  path: string;
  onRetry: () => void;
  countdownSeconds: number;
};

function PlayerState({ player, round }: { player: Props["players"][number]; round: number }) {
  const state = !player.connected
    ? "reconnecting"
    : player.audioStateRound === round
      ? (player.audioState ?? "downloading")
      : "downloading";
  const details = {
    downloading: { label: "Preparing", icon: "clock" as const, tone: "text-lilac" },
    ready: { label: "Ready", icon: "check" as const, tone: "text-success" },
    failed: { label: "Needs retry", icon: "close" as const, tone: "text-danger" },
    reconnecting: { label: "Reconnecting", icon: "clock" as const, tone: "text-gold" },
  }[state];
  return (
    <li className="flex min-w-0 items-center gap-2.5 rounded-control border border-line bg-night/35 px-3 py-2.5">
      <span
        className={cn(
          "grid size-8 flex-none place-items-center rounded-full bg-white/8",
          details.tone,
          state === "ready" && "motion-safe:animate-pop",
        )}
      >
        <Icon name={details.icon} size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-heavy">{player.isSelf ? "You" : player.nickname}</span>
        <span className={cn("block text-xs font-bold", details.tone)}>{details.label}</span>
      </span>
    </li>
  );
}

function PreparationMeter({ snapshot, ready, total }: { snapshot: ClipPreloadSnapshot; ready: number; total: number }) {
  const percent =
    snapshot.totalBytes && snapshot.totalBytes > 0
      ? Math.min(100, Math.round((snapshot.loadedBytes / snapshot.totalBytes) * 100))
      : null;
  return (
    <div className="mt-5" aria-label={`${ready} of ${total} players ready`}>
      <div className="mb-2 flex items-center justify-between gap-3 text-sm font-heavy">
        <span className="text-lilac">Room readiness</span>
        <span className="text-gold tabular-nums">
          {ready} / {total} ready
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-night/70"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={ready}
      >
        <div
          className={cn(
            "h-full rounded-full bg-gradient-to-r from-gold via-coral to-orchid transition-[width] duration-500 ease-game",
          )}
          style={{ width: `${Math.max(ready ? (ready / Math.max(1, total)) * 100 : 0, ready ? 4 : 0)}%` }}
        />
      </div>
      {snapshot.status === "downloading" && percent !== null && (
        <div className="mt-3 flex items-center gap-2 text-xs font-bold text-muted">
          <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-night/70">
            <div
              className="h-full rounded-full bg-wave transition-[width] duration-200"
              style={{ width: `${percent}%` }}
            />
          </div>
          <span className="tabular-nums">{percent}% downloaded</span>
        </div>
      )}
      <p className="mt-2 text-center text-xs font-bold text-muted" role="status" aria-live="polite">
        {snapshot.status === "failed"
          ? "Your audio needs another try."
          : percent !== null && percent < 100
            ? `Preparing your clue · ${percent}%`
            : ready === total
              ? "Everyone is ready. Starting together…"
              : "Everyone listens together. Hang tight…"}
      </p>
    </div>
  );
}

export function AudioPreparation({ players, round, roundKey, path, onRetry, countdownSeconds }: Props) {
  const snapshot = useSyncExternalStore(
    (listener) => subscribeClipPreload(path, roundKey, listener),
    () => getClipPreloadSnapshot(path, roundKey),
    () => ({ status: "downloading", loadedBytes: 0, totalBytes: null }) satisfies ClipPreloadSnapshot,
  );
  const ready = players.filter((player) => player.audioStateRound === round && player.audioState === "ready").length;
  const failed = snapshot.status === "failed";
  const starting = ready === players.length && countdownSeconds <= 3;
  return (
    <div className="grid min-h-[360px] content-center gap-4 py-8 text-center compact:min-h-[320px] compact:py-4">
      <div className="mx-auto grid size-20 place-items-center rounded-full border border-gold/35 bg-gold/10 text-gold shadow-[0_0_45px_#ffdf4922]">
        <div className="flex items-end gap-1" aria-hidden="true">
          {["h-4", "h-8", "h-6", "h-10", "h-5"].map((height, index) => (
            <span
              className={cn("w-1.5 rounded-full bg-current motion-safe:animate-pulse", height)}
              style={{ animationDelay: `${index * 110}ms` }}
              key={height}
            />
          ))}
        </div>
      </div>
      <div>
        <p className="mb-1 text-xs font-heavy tracking-[0.16em] text-lilac uppercase">Audio round</p>
        <h2 className="text-[clamp(1.55rem,4vw,2.2rem)]">{starting ? "Get ready" : "Tuning the room"}</h2>
        <p className="mx-auto mt-2 max-w-[34rem] text-sm text-muted">
          We’re getting the clue ready so everyone hears it at the same moment.
        </p>
      </div>
      <PreparationMeter snapshot={snapshot} ready={ready} total={players.length} />
      {starting && (
        <div className="mx-auto flex items-center justify-center gap-3 text-gold">
          <span className="text-xs font-heavy tracking-[0.16em] text-lilac uppercase">Starting in</span>
          <strong
            className="font-display text-5xl leading-none text-shadow-count motion-safe:animate-pop"
            key={countdownSeconds}
          >
            {Math.max(1, countdownSeconds)}
          </strong>
        </div>
      )}
      <ul
        className="mx-auto grid w-full max-w-[560px] grid-cols-1 gap-2 text-left choices:grid-cols-2"
        aria-label="Player readiness"
      >
        {players.map((player) => (
          <PlayerState key={player.seatId} player={player} round={round} />
        ))}
      </ul>
      {failed && (
        <div className="mx-auto flex max-w-[360px] flex-wrap items-center justify-center gap-3 rounded-control border border-danger/45 bg-danger/10 px-4 py-3 text-sm">
          <span className="text-danger">Couldn’t prepare your clue.</span>
          <Button className="min-h-9 px-3 py-1 text-xs" onClick={onRetry} variant="secondary">
            Try again
          </Button>
        </div>
      )}
    </div>
  );
}
