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
import { useRoomStore } from "@/lib/room/store";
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
  const setStoredSnapshot = useRoomStore((state) => state.setSnapshot);
  const { record, now } = useServerClock();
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
      record(result.sentAt, result.receivedAt, result.snapshot.serverTime);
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
  }, [roomId, record, setStoredSnapshot]);

  const connection = useRoomStore((state) => state.connection);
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
  const audioDone = gone || matchPhase === "finished" || matchPhase === "void";
  useEffect(() => {
    if (!audioDone) return releaseSpectrum;
  }, [audioDone]);
  const matchRevision = snapshot?.match?.revision;
  const deadlineIso = snapshot?.match?.phaseDeadlineAt;
  useEffect(() => {
    if (matchPhase === undefined || matchRevision === undefined || !deadlineIso) return;
    if (matchPhase === "finished" || matchPhase === "void") return; // finished games stop asking
    let cancelled = false;
    const wait = Math.max(0, Date.parse(deadlineIso) - now()) + 150;
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      await advanceMatch(roomId, matchRevision);
      if (!cancelled) void refresh();
    }, wait);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [matchPhase, matchRevision, deadlineIso, roomId, now, refresh]);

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
            <LoadingRoom />
          )}
        </div>
      </main>
    );
  }

  const terminal = snapshot.match?.phase === "finished" || snapshot.match?.phase === "void";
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
        <Lobby snapshot={snapshot} start={start} busy={busy} toggleReady={toggleReady} startError={startError} />
      )}
    </>
  );
}
