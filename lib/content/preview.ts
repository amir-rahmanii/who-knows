export const clipSeconds = 15;
/** A track needs one spare second after the clip. Matches the database draw. */
export const minTrackSeconds = clipSeconds + 1;

/** Accepts only a server clip of exactly 15 seconds. */
export function serverClip(startTime?: number, endTime?: number): { start: number; end: number } | null {
  if (startTime === undefined || endTime === undefined || startTime < 0) return null;
  return Math.abs(endTime - startTime - clipSeconds) < 0.01 ? { start: startTime, end: endTime } : null;
}
