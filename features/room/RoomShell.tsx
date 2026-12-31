"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/features/ui/Button";
import { CopyCodeButton } from "@/features/room/CopyCodeButton";
import { StatePanel } from "@/features/ui/StatePanel";
import { StatusBanner } from "@/features/ui/StatusBanner";
import { GameView } from "@/features/room/GameView";
import { useServerClock } from "@/features/room/useServerClock";
import { useRoomRealtime } from "@/features/room/useRoomRealtime";
import { useRoomStore } from "@/lib/room/store";
import {
  createAttempt,
  lobbyView,
  maxPlayers,
  minPlayers,
  type LobbySnapshot,
  type MatchView,
  type RoomFailure,
} from "@/lib/room/commands";
import {
  advanceMatch,
  fetchSnapshot,
  heartbeat,
  leaveRoom,
  setReady,
  startMatch,
  submitAnswer,
} from "@/lib/room/gateway";
import { unlockAudio } from "@/lib/media/shared-audio";

const heartbeatMs = 10_000;

export function RoomShell({ roomId }: { roomId: string }) {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<LobbySnapshot | null>(null);
  const [error, setError] = useState<RoomFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const setStoredSnapshot = useRoomStore((state) => state.setSnapshot);
  const clock = useServerClock();
  const startAttempt = useRef(createAttempt());
  const answerAttempt = useRef(createAttempt());
  const latest = useRef<LobbySnapshot | null>(null);
  const mounted = useRef(true);
  const loading = useRef(false);

  const refresh = useCallback(async () => {
    if (loading.current) return; // never overlap requests
    loading.current = true;
    const result = await fetchSnapshot(roomId);
    loading.current = false;
    if (!mounted.current) return;
    if (result.ok) {
      clock.record(result.sentAt, result.receivedAt, result.snapshot.serverTime);
      latest.current = result.snapshot;
      setStoredSnapshot(result.snapshot);
      // serverTime changes every call; skip re-render when nothing else did.
      setSnapshot((prev) => {
        const { serverTime: a, ...next } = result.snapshot;
        const { serverTime: b, ...old } = prev ?? result.snapshot;
        void a;
        void b;
        return prev && JSON.stringify(old) === JSON.stringify(next) ? prev : result.snapshot;
      });
      setError(null);
      setGone(result.snapshot.phase === "expired");
    } else {
      setError(result);
      if (result.kind === "unavailable") setGone(true);
    }
  }, [roomId, clock, setStoredSnapshot]);

  useRoomRealtime({ roomId, revision: snapshot?.revision, terminal: gone, refresh });

  useEffect(() => {
    mounted.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load from server snapshot
    void refresh();
    const beat = window.setInterval(() => void heartbeat(roomId), heartbeatMs);
    return () => {
      mounted.current = false;
      window.clearInterval(beat);
    };
  }, [refresh, roomId]);

  // Phase driver: any seat wakes at the server deadline and asks to advance. Server decides if it is due.
  const matchPhase = snapshot?.match?.phase;
  const matchRevision = snapshot?.match?.revision;
  const deadlineIso = snapshot?.match?.phaseDeadlineAt;
  useEffect(() => {
    if (matchPhase === undefined || matchRevision === undefined || !deadlineIso) return;
    if (matchPhase === "finished" || matchPhase === "void") return; // finished games stop asking
    let cancelled = false;
    const wait = Math.max(0, Date.parse(deadlineIso) - clock.now()) + 150;
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      await advanceMatch(roomId, matchRevision);
      if (!cancelled) void refresh();
    }, wait);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [matchPhase, matchRevision, deadlineIso, roomId, clock, refresh]);

  async function start() {
    unlockAudio();
    if (!snapshot || busy) return;
    setBusy(true);
    setStartError(null);
    const result = await startMatch(
      startAttempt.current.idFor(`${roomId}:${snapshot.revision}`),
      roomId,
      snapshot.revision,
    );
    setBusy(false);
    if (!result.ok) {
      if (result.code !== "timeout" && result.code !== "offline") startAttempt.current.settle();
      setStartError(result.message);
    } else startAttempt.current.settle();
    await refresh();
  }

  async function answer(optionId: string) {
    const match = latest.current?.match;
    if (!match) return false;
    const result = await submitAnswer(
      answerAttempt.current.idFor(`${match.round}:${optionId}`),
      roomId,
      match.round,
      optionId,
    );
    // A lost acknowledgement reconciles from the next snapshot, which carries our own receipt.
    await refresh();
    if (result.ok) answerAttempt.current.settle();
    return result.ok || result.code === "already_answered";
  }

  async function toggleReady() {
    if (!snapshot || busy) return;
    unlockAudio(); // must run inside the tap, before any await
    const me = lobbyView(snapshot).self;
    setBusy(true);
    const failed = await setReady(roomId, !me?.ready, snapshot.revision);
    setBusy(false);
    if (failed) setError(failed);
    await refresh();
  }

  async function leave() {
    await leaveRoom(roomId);
    router.push("/");
  }

  if (!snapshot || gone) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-3xl items-center px-4 py-12">
        <div className="w-full">
          {error ? (
            <StatePanel
              title="Room unavailable"
              action={
                <div className="flex justify-center gap-3">
                  {gone ? null : (
                    <Button onClick={() => void refresh()} variant="secondary">
                      Retry
                    </Button>
                  )}
                  <Button onClick={() => router.push("/")} variant="quiet">
                    Back home
                  </Button>
                </div>
              }
            >
              <p>{gone ? "This room has ended or expired." : error.message}</p>
            </StatePanel>
          ) : gone ? (
            <StatePanel
              title="Room unavailable"
              action={
                <Button onClick={() => router.push("/")} variant="quiet">
                  Back home
                </Button>
              }
            >
              <p>This room has ended or expired.</p>
            </StatePanel>
          ) : (
            <StatusBanner>Loading room…</StatusBanner>
          )}
        </div>
      </main>
    );
  }

  if (snapshot.match) {
    return (
      <GameView
        onAnswer={answer}
        onLeave={() => void leave()}
        serverNow={clock.now}
        snapshot={snapshot as LobbySnapshot & { match: MatchView }}
      />
    );
  }

  const view = lobbyView(snapshot);
  const total = snapshot.players.length;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
      <header className="space-y-3">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-indigo-700">WhoKnows room</p>
        <h1 className="text-3xl font-semibold tracking-tight">Waiting room</h1>
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-[0.14em] text-zinc-500">Room code</p>
          <CopyCodeButton code={snapshot.code} />
        </div>
        {error ? (
          <StatusBanner tone="warning" live="assertive">
            {error.message}
          </StatusBanner>
        ) : null}
      </header>

      <section aria-labelledby="players-heading" className="rounded-xl border border-black/10 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold" id="players-heading">
            Players
          </h2>
          <span className="text-sm text-zinc-500">
            {total} / {maxPlayers} · {view.readyCount} ready
          </span>
        </div>
        <ol className="mt-4 space-y-2">
          {snapshot.players.map((p) => (
            <li
              className="flex items-center justify-between rounded-lg border border-black/10 px-3 py-2.5 text-sm"
              key={p.seatId}
            >
              <span className="font-medium">
                {p.nickname}
                {p.isSelf ? " (you)" : ""}
                {p.seatId === snapshot.hostSeatId ? " · Host" : ""}
              </span>
              <span className={p.ready ? "font-semibold text-emerald-700" : "text-zinc-500"}>
                {!p.connected ? "Reconnecting…" : p.ready ? "Ready" : "Not ready"}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="settings-heading" className="rounded-xl border border-black/10 bg-white p-5 shadow-sm">
        <h2 className="font-semibold" id="settings-heading">
          Game settings
        </h2>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <dt className="text-zinc-500">Mode</dt>
          <dd>Anime &amp; Series Quiz</dd>
          <dt className="text-zinc-500">Rounds</dt>
          <dd>{snapshot.settings.rounds}</dd>
          <dt className="text-zinc-500">Seconds per question</dt>
          <dd>{snapshot.settings.secondsPerQuestion}</dd>
          <dt className="text-zinc-500">Choices</dt>
          <dd>{snapshot.settings.choicesPerQuestion}</dd>
        </dl>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={busy} onClick={() => void toggleReady()} variant={view.self?.ready ? "secondary" : "primary"}>
          {view.self?.ready ? "Not ready" : "I'm ready"}
        </Button>
        {view.showStart ? (
          <Button
            disabled={!view.canStart || busy}
            onClick={() => void start()}
            title={view.canStart ? undefined : `Needs ${minPlayers}–${maxPlayers} players, all ready`}
          >
            Start game
          </Button>
        ) : null}
        <Button onClick={() => void leave()} variant="quiet">
          Leave room
        </Button>
      </div>
      {startError ? (
        <StatusBanner tone="warning" live="assertive">
          {startError}
        </StatusBanner>
      ) : null}
      {view.showStart && !view.canStart ? (
        <p className="text-xs text-zinc-500">
          Start unlocks when {minPlayers}–{maxPlayers} players are all ready.
        </p>
      ) : null}
    </main>
  );
}
