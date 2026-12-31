type Entry = {
  controller: AbortController;
  promise: Promise<string>;
  ready: boolean;
};

export type ClipPreloadSnapshot = {
  status: "idle" | "downloading" | "ready" | "failed";
  loadedBytes: number;
  totalBytes: number | null;
};

type Listener = () => void;

const entries = new Map<string, Entry>();
const snapshots = new Map<string, ClipPreloadSnapshot>();
const listeners = new Map<string, Set<Listener>>();

function key(path: string, roundKey: string) {
  return `${path}?round=${encodeURIComponent(roundKey)}&preload=1`;
}

const idle: ClipPreloadSnapshot = { status: "idle", loadedBytes: 0, totalBytes: null };

function notify(url: string, snapshot: ClipPreloadSnapshot) {
  snapshots.set(url, snapshot);
  listeners.get(url)?.forEach((listener) => listener());
}

export function getClipPreloadSnapshot(path: string, roundKey: string) {
  return snapshots.get(key(path, roundKey)) ?? idle;
}

export function subscribeClipPreload(path: string, roundKey: string, listener: Listener) {
  const url = key(path, roundKey);
  const current = listeners.get(url) ?? new Set<Listener>();
  current.add(listener);
  listeners.set(url, current);
  return () => {
    current.delete(listener);
    if (!current.size) listeners.delete(url);
  };
}

/** Starts one authenticated background download for a clip. */
export function preloadClip(path: string, roundKey: string, token: string) {
  const url = key(path, roundKey);
  const existing = entries.get(url);
  if (existing) return existing.promise;

  const controller = new AbortController();
  const entry = {} as Entry;
  entry.controller = controller;
  notify(url, { status: "downloading", loadedBytes: 0, totalBytes: null });
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `clip_token=${token}; Path=${path}; SameSite=Strict; Max-Age=60${secure}`;
  entry.promise = fetch(url, {
    credentials: "same-origin",
    signal: controller.signal,
  }).then(async (response) => {
    if (!response.ok) throw new Error(`clip preload failed: HTTP ${response.status}`);
    const total = Number(response.headers.get("content-length"));
    const totalBytes = Number.isFinite(total) && total > 0 ? total : null;
    const chunks: Uint8Array[] = [];
    let loadedBytes = 0;
    if (response.body) {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loadedBytes += value.byteLength;
          notify(url, { status: "downloading", loadedBytes, totalBytes });
        }
      }
    } else {
      const value = new Uint8Array(await response.arrayBuffer());
      chunks.push(value);
      loadedBytes = value.byteLength;
    }
    const objectUrl = URL.createObjectURL(new Blob(chunks as BlobPart[], { type: "audio/ogg" }));
    entry.ready = true;
    notify(url, { status: "ready", loadedBytes, totalBytes: totalBytes ?? loadedBytes });
    return objectUrl;
  });
  entry.promise.catch(() => {
    notify(url, {
      status: "failed",
      loadedBytes: snapshots.get(url)?.loadedBytes ?? 0,
      totalBytes: snapshots.get(url)?.totalBytes ?? null,
    });
    if (entries.get(url) === entry) entries.delete(url);
  });
  entries.set(url, entry);
  return entry.promise;
}

/** Returns a completed preload without waiting for a slow background download. */
export function takeReadyClip(path: string, roundKey: string) {
  const url = key(path, roundKey);
  const entry = entries.get(url);
  if (!entry?.ready) return undefined;
  entries.delete(url);
  return entry.promise;
}

/** Stops an incomplete preload so the regular streaming request can take over. */
export function cancelPreload(path: string, roundKey: string) {
  const url = key(path, roundKey);
  const entry = entries.get(url);
  if (!entry) return;
  entries.delete(url);
  entry.controller.abort();
  notify(url, idle);
}

export function releaseClip(objectUrl: string) {
  if (objectUrl.startsWith("blob:")) URL.revokeObjectURL(objectUrl);
}
