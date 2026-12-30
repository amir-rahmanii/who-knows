"use client";

import { useCallback, useRef } from "react";
import { parseISO } from "date-fns";
import { estimateOffset, serverNow, type ClockSample } from "@/lib/room/clock";

/**
 * Offset between the monotonic clock (performance.now) and server epoch time, from the
 * lowest round-trip of the last three snapshot fetches.
 */
export function useServerClock() {
  const samples = useRef<ClockSample[]>([]);
  const offset = useRef<number | null>(null);

  const record = useCallback((sentAt: number, receivedAt: number, serverTimeIso: string) => {
    samples.current = [
      ...samples.current,
      { serverTimeMs: parseISO(serverTimeIso).getTime(), sentAt, receivedAt },
    ].slice(-3);
    const est = estimateOffset(samples.current);
    if (est) offset.current = est.offsetMs;
  }, []);

  /** Estimated server epoch ms. Falls back to the device clock until the first sample. */
  const now = useCallback(
    () => (offset.current === null ? Date.now() : serverNow(performance.now(), offset.current)),
    [],
  );
  return { record, now };
}
