"use client";

import { useEffect, useRef, useState } from "react";
import { ensureGuestSession, getSupabase } from "@/lib/supabase/client";
import { reconcileRevision, retryDelay, revisionHintSchema } from "@/lib/room/reliability";
import { useRoomStore } from "@/lib/room/store";
import { createRoomSocket } from "@/lib/room/socket";

type Props = { roomId: string; revision: number | undefined; terminal: boolean; refresh: () => void };

/** Authenticates before subscribing, ignores stale hints, and falls back to bounded polling. */
export function useRoomRealtime({ roomId, revision, terminal, refresh }: Props) {
  const [healthy, setHealthy] = useState(false);
  const setConnection = useRoomStore((state) => state.setConnection);
  const current = useRef(revision ?? 0);
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
    current.current = Math.max(current.current, revision ?? 0);
  }, [refresh, revision]);

  useEffect(() => {
    if (terminal) return;
    let cancelled = false;
    let fallback: number | undefined;
    let watchdog: number | undefined;
    let channel: ReturnType<ReturnType<typeof getSupabase>["channel"]> | null = null;
    let auxiliarySocket: ReturnType<typeof createRoomSocket> | null = null;
    const supabase = getSupabase();
    const poll = () => {
      if (!cancelled && document.visibilityState === "visible") refreshRef.current();
      if (!cancelled) fallback = window.setTimeout(poll, retryDelay(2));
    };
    const scheduleFallback = (attempt = 0) => {
      if (!fallback && !cancelled) fallback = window.setTimeout(poll, retryDelay(attempt));
    };
    const handleHint = (input: unknown) => {
      const hint = revisionHintSchema.safeParse(input);
      if (!hint.success || hint.data.roomId !== roomId) return;
      const action = reconcileRevision(current.current, hint.data.revision);
      if (action === "ignore") return;
      current.current = hint.data.revision;
      refreshRef.current();
    };
    const wake = () => refreshRef.current();
    const setup = async () => {
      try {
        // Auth must exist before a private channel is joined. Anonymous sign-in is async.
        await ensureGuestSession(supabase);
        if (cancelled) return;
        auxiliarySocket = process.env.NEXT_PUBLIC_ROOM_SOCKET_URL
          ? createRoomSocket(
              `${process.env.NEXT_PUBLIC_ROOM_SOCKET_URL}?roomId=${encodeURIComponent(roomId)}`,
              (event) => {
                try {
                  handleHint(JSON.parse(event.data as string));
                } catch {
                  /* malformed messages are ignored */
                }
              },
            )
          : null;
        channel = supabase
          .channel(`room:${roomId}`, { config: { private: true } })
          .on("broadcast", { event: "revision" }, (message) => handleHint(message.payload))
          .on(
            "postgres_changes",
            { event: "UPDATE", schema: "public", table: "rooms", filter: `id=eq.${roomId}` },
            (payload) => {
              const row = payload.new as { id?: unknown; revision?: unknown };
              handleHint({ roomId: row.id, revision: row.revision });
            },
          )
          .subscribe((status) => {
            if (cancelled) return;
            const connected = status === "SUBSCRIBED";
            setHealthy(connected);
            setConnection(connected ? "connected" : "degraded");
            if (connected) {
              if (fallback) window.clearTimeout(fallback);
              fallback = undefined;
            } else scheduleFallback();
          });
        // A slow or silent socket gets a low-frequency safety refresh.
        const safetyRefresh = () => {
          if (!cancelled && document.visibilityState === "visible") refreshRef.current();
          if (!cancelled) watchdog = window.setTimeout(safetyRefresh, 15_000);
        };
        watchdog = window.setTimeout(safetyRefresh, 15_000);
      } catch {
        if (!cancelled) {
          setHealthy(false);
          setConnection("degraded");
          scheduleFallback();
        }
      }
    };
    void setup();
    window.addEventListener("online", wake);
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      cancelled = true;
      if (fallback) window.clearTimeout(fallback);
      if (watchdog) window.clearTimeout(watchdog);
      window.removeEventListener("online", wake);
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
      if (channel) {
        void supabase.removeChannel(channel);
        auxiliarySocket?.close();
      }
    };
  }, [roomId, terminal, setConnection]);
  return { healthy };
}
