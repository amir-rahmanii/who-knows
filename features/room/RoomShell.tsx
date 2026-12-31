"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/ui";
import { useRouter } from "next/navigation";
import { Button } from "@/features/ui/Button";
import { Lobby } from "./Lobby";
import { Navigation } from "@/features/ui/Navigation";
import { StatePanel, LoadingRoom } from "@/features/ui/StatePanel";
import { StatusBanner } from "@/features/ui/StatusBanner";
import { GameView } from "@/features/room/GameView";
import { useServerClock } from "@/features/room/useServerClock";
import { useRoomRealtime } from "@/features/room/useRoomRealtime";
import { createAttempt, lobbyView, type LobbySnapshot, type MatchView, type RoomFailure } from "@/lib/room/commands";
import {
  advanceMatch,
  fetchSnapshot,
  heartbeat,
  leaveRoom,
  setReady,
  startMatch,
  submitAnswer,
} from "@/lib/room/gateway";
import { releaseSpectrum } from "@/lib/media/clip-spectrum";
import { unlockAudio } from "@/lib/media/shared-audio";

const heartbeatMs = 10_000;

export function RoomShell({ roomId }: { roomId: string }) {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<LobbySnapshot | null>(null);
  const [error, setError] = useState<RoomFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const { record, now } = useServerClock();
  const leaveAttempt = useRef(createAttempt());
  const leaving = useRef(false);
  const startAttempt = useRef(createAttempt());
  const answerAttempt = useRef(createAttempt());
  const latest = useRef<LobbySnapshot | null>(null);
  const mounted = useRef(true);
  const loading = useRef<Promise<void> | null>(null);
  const queued = useRef(false);
  const onReadRef = useRef(() => {});
  const currentSnapshot = useCallback(() => latest.current, []);
  const read = useCallback(async () => {
    const result = await fetchSnapshot(roomId);
    if (!mounted.current) return;
    if (result.ok) {
      onReadRef.current();
      if (result.snapshot.revision < (latest.current?.revision ?? -1)) return;
      record(result.sentAt, result.receivedAt, result.snapshot.serverTime);
      latest.current = result.snapshot;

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
  }, [roomId, record]);

  // Collapse a burst into one trailing read. A command awaiting refresh
  // must see the read that started after its acknowledgement.
  const refresh = useCallback((): Promise<void> => {
    if (!mounted.current) return Promise.resolve();
    if (loading.current) {
      queued.current = true;
      return loading.current;
    }
    loading.current = (async () => {
      try {
        // Triggers from the same tick share the first read.
        await Promise.resolve();
        do {
          queued.current = false;
          await read();
        } while (mounted.current && queued.current);
      } finally {
        loading.current = null;
      }
    })();
    return loading.current;
  }, [read]);

  const matchPhase = snapshot?.match?.phase;
  const terminal = matchPhase === "finished" || matchPhase === "void";
  const stopped = gone || terminal;
  const seatId = snapshot?.players.find((p) => p.isSelf)?.seatId;
  const { connection, absent } = useRoomRealtime({
    roomId,
    seatId,
    currentSnapshot,
    onReadRef,
    terminal: stopped,
    refresh,
  });

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
    };
  }, [refresh]);

  useEffect(() => {
    if (stopped || !seatId) return;
    let cancelled = false;
    let pending = false;
    const beat = async () => {
      if (pending || leaving.current) return;
      pending = true;
      const { error: failure, revision } = await heartbeat(roomId);
      pending = false;
      if (cancelled) return;
      if (failure) setError(failure);
      // Compare after the await: a read may have caught up while the beat was in flight.
      const missed = revision !== undefined && revision > (latest.current?.revision ?? -1);
      if (failure?.kind === "unavailable" || latest.current?.players.some((p) => p.isSelf && !p.connected))
        void refresh();
      else if (missed) void refresh();
    };
    void beat();
    const timer = window.setInterval(beat, heartbeatMs);
    window.addEventListener("online", beat);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("online", beat);
    };
  }, [roomId, seatId, stopped, refresh]);

  // Phase driver: any seat wakes at the server deadline and asks to advance. Server decides if it is due.
  useEffect(() => {
    if (!stopped) return releaseSpectrum;
  }, [stopped]);
  const matchRevision = snapshot?.match?.revision;
  const deadlineIso = snapshot?.match?.phaseDeadlineAt;
  useEffect(() => {
    if (stopped || matchRevision === undefined || !deadlineIso) return;
    let cancelled = false;
    let timer: number;
    let retries = 0;
    const advance = async () => {
      if (cancelled) return;
      const failure = await advanceMatch(roomId, matchRevision);
      if (cancelled) return;
      if (failure) setError(failure);
      await refresh();
      if (!cancelled && latest.current?.match?.revision === matchRevision) {
        // Early by clock skew, a failed RPC, or a lost snapshot.
        timer = window.setTimeout(advance, Math.min(4000, 500 * 2 ** retries++));
      }
    };
    timer = window.setTimeout(advance, Math.max(0, Date.parse(deadlineIso) - now()) + 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [stopped, matchRevision, deadlineIso, roomId, now, refresh]);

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
    if (!mounted.current) return;
    setBusy(false);
    if (!result.ok) {
      if (result.code !== "timeout" && result.code !== "offline") startAttempt.current.settle();
      setStartError(result.message);
    } else startAttempt.current.settle();
    await refresh();
  }

  async function answer(optionId: string) {
    const match = snapshot?.match;
    if (match?.phase !== "answering" || match.revision !== latest.current?.match?.revision) return false;
    const result = await submitAnswer(
      answerAttempt.current.idFor(`${match.round}:${optionId}`),
      roomId,
      match.round,
      optionId,
    );
    // A lost acknowledgement reconciles from the next snapshot, which carries our own receipt.
    await refresh();
    const current = latest.current?.match;
    const confirmed = current?.id === match.id && current.round === match.round && !!current.mine;
    if (result.ok || confirmed) answerAttempt.current.settle();
    return result.ok || confirmed;
  }

  async function toggleReady() {
    if (!snapshot || busy) return;
    unlockAudio(); // must run inside the tap, before any await
    const me = lobbyView(snapshot).self;
    setBusy(true);
    const failed = await setReady(roomId, !me?.ready, snapshot.revision);
    await refresh();
    if (!mounted.current) return;
    setBusy(false);
    if (failed) setError(failed);
  }

  async function leave() {
    if (leaving.current) return;
    leaving.current = true;
    const failure = terminal ? null : await leaveRoom(roomId, leaveAttempt.current.idFor(roomId));
    if (!mounted.current) return;
    if (failure && failure.kind !== "unavailable") {
      leaving.current = false;
      setError(failure);
      return;
    }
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
            <LoadingRoom />
          )}
        </div>
      </main>
    );
  }

  return (
    <>
      <Navigation>
        {!terminal && (
          <output
            className={cn(
              "mr-2 text-sm font-emphasis before:mr-2 before:inline-block before:size-2 before:rounded-full before:bg-current max-[481px]:absolute max-[481px]:-bottom-1 max-[481px]:left-[5%] max-[481px]:text-xs",
              connection === "connected" ? "text-success" : "text-gold",
            )}
          >
            {connection === "connected" ? "Live" : connection === "connecting" ? "Connecting…" : "Reconnecting…"}
          </output>
        )}
        {!terminal && (
          <Button variant="nav" onClick={() => void leave()}>
            Leave room
          </Button>
        )}
      </Navigation>
      {!terminal && error && (
        <div className="mx-auto mb-3 max-w-[640px] px-4 text-center">
          <StatusBanner tone="warning">{error.message}</StatusBanner>
        </div>
      )}
      {snapshot.match ? (
        <GameView
          onAnswer={answer}
          onLeave={() => void leave()}
          serverNow={now}
          snapshot={snapshot as LobbySnapshot & { match: MatchView }}
        />
      ) : (
        <Lobby
          absent={absent}
          snapshot={snapshot}
          start={start}
          busy={busy}
          toggleReady={toggleReady}
          startError={startError}
        />
      )}
    </>
  );
}
