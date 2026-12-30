"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { reconcileRevision, retryDelay, revisionHintSchema } from "@/lib/room/reliability";

type Props = { roomId: string; revision: number | undefined; terminal: boolean; refresh: () => void };

/** Subscribes before the first fetch, ignores stale hints, and falls back to bounded polling. */
export function useRoomRealtime({ roomId, revision, terminal, refresh }: Props) {
  const [healthy, setHealthy] = useState(false);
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
    const channel = getSupabase()
      .channel(`room:${roomId}`, { config: { private: true } })
      .on("broadcast", { event: "revision" }, (message) => {
        const hint = revisionHintSchema.safeParse(message.payload);
        if (!hint.success || hint.data.roomId !== roomId) return;
        const action = reconcileRevision(current.current, hint.data.revision);
        if (action === "ignore") return;
        current.current = hint.data.revision;
        refreshRef.current();
      })
      .subscribe((status) => {
        if (cancelled) return;
        const connected = status === "SUBSCRIBED";
        setHealthy(connected);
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
    };
  }, [roomId, terminal]);
  return { healthy };
}
