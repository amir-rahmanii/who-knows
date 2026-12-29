export const grantTtlSeconds = 20;

export type MediaGrantDeps = {
  /** Caller is an active seat in the room. */
  isMember(userId: string, roomId: string): Promise<boolean>;
  /** Media path of the current live round's question, or null when no round is live. */
  liveRoundMedia(roomId: string): Promise<{ path: string; suspended: boolean } | null>;
  sign(path: string, ttlSeconds: number): Promise<string>;
};

export type MediaGrantResult =
  | { ok: true; url: string; expiresInSeconds: number }
  | { ok: false; status: 403 | 404 };

/** Server-only. Issues a short-lived read grant for the live round asset only. */
export async function issueMediaGrant(
  deps: MediaGrantDeps,
  input: { userId: string | null; roomId: string; path: string },
): Promise<MediaGrantResult> {
  if (!input.userId) return { ok: false, status: 403 };
  if (!(await deps.isMember(input.userId, input.roomId))) return { ok: false, status: 403 };
  const live = await deps.liveRoundMedia(input.roomId);
  // Same status for absent, future, other-round and suspended assets: no existence oracle.
  if (!live || live.suspended || live.path !== input.path) return { ok: false, status: 404 };
  return { ok: true, url: await deps.sign(input.path, grantTtlSeconds), expiresInSeconds: grantTtlSeconds };
}
