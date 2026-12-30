import type { PromptKind } from "@/lib/content/modes";

export type MediaReadiness = "ready" | "text-fallback" | "waiting-for-gesture" | "unavailable";

export type MediaPreflight = {
  kind: PromptKind;
  canPlay: boolean;
  userGesture: boolean;
};

/** Decides readiness before a round. It never grants a media-only time extension. */
export function mediaReadiness({ kind, canPlay, userGesture }: MediaPreflight): MediaReadiness {
  if (kind === "text" || kind === "test-only") return "ready";
  if (!canPlay) return "text-fallback";
  if ((kind === "audio" || kind === "dialogue" || kind === "voice") && !userGesture) return "waiting-for-gesture";
  return "ready";
}

export function shouldVoidForDeliveryFailure(readiness: MediaReadiness, activePlayers: number): boolean {
  return readiness === "unavailable" && activePlayers > 1;
}
