"use client";

import { useEffect, useState, type RefObject } from "react";
import type { LobbySnapshot } from "@/lib/room/commands";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { ensureGuestSession, getSupabase } from "@/lib/supabase/client";
import {
  presentSeats,
  reconcileRevision,
  retryDelay,
  revisionEvent,
  revisionHintSchema,
  type SeatPresence,
} from "@/lib/room/reliability";

type Props = {
  roomId: string;
  seatId?: string;
  terminal: boolean;
  refresh: () => Promise<void>;
  currentSnapshot: () => LobbySnapshot | null;
  /** Called by the owner after every successful read; postpones the next poll. */
  onReadRef: RefObject<() => void>;
};
type Connection = "connecting" | "connected" | "degraded" | "offline";

// The SDK reuses a channel by topic until unsubscribe completes.
const closing = new Map<string, Promise<void>>();
// Broadcast and the heartbeat revision cover missed changes; this is the last resort.
const healthyPollMs = 30_000;
// Returning to a tab fires both focus and visibilitychange.
const wakeDedupeMs = 500;
function release(topic: string, channel: RealtimeChannel) {
  // Send untrack before leave, without delaying navigation for its ack.
  if (channel.state === "joined") void channel.untrack().catch(() => console.warn("Room untrack failed"));
  const done = getSupabase()
    .removeChannel(channel)
    .then(
      (status) => {
        if (status !== "ok") console.warn("Room channel cleanup incomplete", status);
      },
      () => console.warn("Room channel cleanup failed"),
    )
    .finally(() => {
      if (closing.get(topic) === done) closing.delete(topic);
    });
  closing.set(topic, done);
}

export function useRoomRealtime({ roomId, seatId, currentSnapshot, onReadRef, terminal, refresh }: Props) {
  const [connection, setConnection] = useState<Connection>("connecting");
  const [absent, setAbsent] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (terminal) return;
    let cancelled = false;
    let healthy = false;
    let attempt = 0;
    let retry: number | undefined;
    let poll: number | undefined;
    let channel: RealtimeChannel | undefined;
    let join = 0;
    const topic = `room:${roomId}`;
    const seen = new Set<string>();
    let pendingRevision = -1;
    let wokeAt = -Infinity;
    const wake = () => {
      if (!cancelled && document.visibilityState === "visible") return refresh();
    };
    const schedulePoll = () => {
      window.clearTimeout(poll);
      poll = window.setTimeout(
        async () => {
          await wake();
          if (!cancelled) schedulePoll();
        },
        healthy ? healthyPollMs : retryDelay(2),
      );
    };
    const reveal = () => {
      if (document.visibilityState !== "visible" || performance.now() - wokeAt < wakeDedupeMs) return;
      wokeAt = performance.now();
      void wake();
    };
    const degrade = () => {
      if (healthy) {
        healthy = false;
        schedulePoll();
      }
      setConnection(navigator.onLine ? "degraded" : "offline");
      setAbsent(new Set());
    };
    const retrySetup = (delay: number) => {
      if (cancelled || retry !== undefined || !seatId) return;
      retry = window.setTimeout(() => {
        retry = undefined;
        const old = channel;
        channel = undefined;
        if (old) release(topic, old);
        void setup(seatId);
      }, delay);
    };
    async function setup(self: string) {
      try {
        const supabase = getSupabase();
        await ensureGuestSession(supabase);
        if (cancelled) return;
        await supabase.realtime.setAuth();
        await closing.get(topic);
        if (cancelled) return;
        const next = supabase.channel(topic, { config: { private: true, presence: { enabled: true } } });
        channel = next;
        const active = () => !cancelled && channel === next;
        next
          .on("broadcast", { event: revisionEvent }, ({ payload }) => {
            if (!active()) return;
            const hint = revisionHintSchema.safeParse(payload);
            if (!hint.success || hint.data.roomId !== roomId) return;
            const snapshot = currentSnapshot();
            if (snapshot?.match && snapshot.match.id !== hint.data.gameId) return;
            const revision = hint.data.revision;
            if (revision <= pendingRevision || reconcileRevision(snapshot?.revision ?? -1, revision) === "ignore")
              return;
            pendingRevision = revision;
            void refresh().finally(() => {
              if (pendingRevision === revision) pendingRevision = -1;
            });
          })
          .on("presence", { event: "sync" }, () => {
            if (!active()) return;
            const online = presentSeats(next.presenceState<SeatPresence>());
            const roster = new Set(currentSnapshot()?.players.map((p) => p.seatId));
            for (const seat of seen) if (!roster.has(seat)) seen.delete(seat);
            for (const seat of online) if (roster.has(seat)) seen.add(seat);
            // Never override a disconnected lease or trust client claims for authorization.
            setAbsent(new Set([...seen].filter((id) => id !== self && !online.has(id))));
          })
          .subscribe((status, error) => {
            if (!active()) return;
            const current = ++join;
            if (status !== "SUBSCRIBED") {
              if (error) console.warn("Room subscription failed", status, error.name);
              degrade();
              // The SDK handles socket reconnect and channel rejoin. Replace
              // closed channels or recover if the SDK stalls.
              retrySetup(status === "CLOSED" ? retryDelay(attempt++) : 15000);
              return;
            }
            window.clearTimeout(retry);
            retry = undefined;
            void refresh();
            const trackingFailed = () => {
              if (!active() || current !== join) return;
              console.warn("Room presence tracking failed");
              degrade();
              retrySetup(retryDelay(attempt++));
            };
            void next.track({ seatId: self } satisfies SeatPresence).then((result) => {
              if (!active() || current !== join) return;
              if (result !== "ok") return trackingFailed();
              attempt = 0;
              healthy = true;
              setConnection("connected");
              schedulePoll();
            }, trackingFailed);
          });
      } catch {
        if (cancelled) return;
        degrade();
        retrySetup(retryDelay(attempt++));
      }
    }
    const online = () => {
      wake();
      if (channel && !healthy) retrySetup(retryDelay(0));
    };
    onReadRef.current = schedulePoll;
    schedulePoll();
    if (seatId) void setup(seatId);
    window.addEventListener("offline", degrade);
    window.addEventListener("online", online);
    window.addEventListener("focus", reveal);
    document.addEventListener("visibilitychange", reveal);
    return () => {
      cancelled = true;
      window.clearTimeout(poll);
      window.clearTimeout(retry);
      window.removeEventListener("offline", degrade);
      window.removeEventListener("online", online);
      window.removeEventListener("focus", reveal);
      document.removeEventListener("visibilitychange", reveal);
      onReadRef.current = () => {};
      if (channel) release(topic, channel);
    };
  }, [roomId, seatId, currentSnapshot, onReadRef, terminal, refresh]);
  return { connection, absent };
}
