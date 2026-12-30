"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { reconcileRevision, retryDelay, revisionHintSchema } from "@/lib/room/reliability";
import { useRoomStore } from "@/lib/room/store";
import { createRoomSocket } from "@/lib/room/socket";

type Props = { roomId: string; revision: number | undefined; terminal: boolean; refresh: () => void };

/** Subscribes before the first fetch, ignores stale hints, and falls back to bounded polling. */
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
    const poll = () => {
      if (!cancelled && document.visibilityState === "visible") refreshRef.current();
      if (!cancelled) fallback = window.setTimeout(poll, retryDelay(2));
    };
    const auxiliarySocket = process.env.NEXT_PUBLIC_ROOM_SOCKET_URL
      ? createRoomSocket(`${process.env.NEXT_PUBLIC_ROOM_SOCKET_URL}?roomId=${encodeURIComponent(roomId)}`, (event) => {
          try {
            const hint = revisionHintSchema.safeParse(JSON.parse(event.data as string));
            if (hint.success && hint.data.roomId === roomId && reconcileRevision(current.current, hint.data.revision) !== "ignore") refreshRef.current();
          } catch { /* malformed auxiliary messages are ignored */ }
        })
      : null;
    const handleHint = (input: unknown) => {
      const hint = revisionHintSchema.safeParse(input);
      if (!hint.success || hint.data.roomId !== roomId) return;
      const action = reconcileRevision(current.current, hint.data.revision);
      if (action === "ignore") return;
      current.current = hint.data.revision;
      refreshRef.current();
    };
    const channel = getSupabase()
      .channel(`room:${roomId}`, { config: { private: true } })
      .on("broadcast", { event: "revision" }, (message) => handleHint(message.payload))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "rooms", filter: `id=eq.${roomId}` }, (payload) => {
        const row = payload.new as { id?: unknown; revision?: unknown };
        handleHint({ roomId: row.id, revision: row.revision });
      })
      .subscribe((status) => {
        if (cancelled) return;
        const connected = status === "SUBSCRIBED";
        setHealthy(connected);
        setConnection(connected ? "connected" : "degraded");
        if (connected) {
          if (fallback) window.clearTimeout(fallback);
          fallback = undefined;
        } else if (!fallback) fallback = window.setTimeout(poll, retryDelay(0));
      });
    const wake = () => refreshRef.current();
    window.addEventListener("online", wake);
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      cancelled = true;
      if (fallback) window.clearTimeout(fallback);
      window.removeEventListener("online", wake);
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
      void getSupabase().removeChannel(channel);
      auxiliarySocket?.close();
    };
  }, [roomId, terminal, setConnection]);
  return { healthy };
}
