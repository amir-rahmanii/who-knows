/**
 * One upstream download per clip, however many players ask for it. Each reader has its own position,
 * and the download is aborted when the last reader leaves. State is per server process.
 */
type Load = (signal: AbortSignal) => Promise<AsyncIterable<Uint8Array>>;

type Entry = {
  parts: Uint8Array[];
  bytes?: Uint8Array<ArrayBuffer>; // set once the whole clip has arrived
  error?: unknown;
  readers: number;
  abort: AbortController;
  waiting: Set<() => void>;
};

export type Reader = {
  /** Resolves with the first audio, or rejects if the download fails before that. */
  ready(): Promise<void>;
  /** A stream of the clip from its first byte. Leaves the download when it ends or is cancelled. */
  stream(): ReadableStream<Uint8Array>;
  /** The complete clip, for requests that need its length. */
  whole(): Promise<Uint8Array<ArrayBuffer>>;
  leave(): void;
};

export function createClipHub(limit = 20) {
  const entries = new Map<string, Entry>();

  const wake = (entry: Entry) => {
    const waiting = [...entry.waiting];
    entry.waiting.clear();
    for (const resume of waiting) resume();
  };
  const changed = (entry: Entry) => new Promise<void>((resolve) => entry.waiting.add(resolve));

  async function download(key: string, entry: Entry, load: Load) {
    try {
      for await (const part of await load(entry.abort.signal)) {
        entry.abort.signal.throwIfAborted();
        entry.parts.push(part);
        wake(entry);
      }
      const bytes = new Uint8Array(entry.parts.reduce((sum, p) => sum + p.length, 0));
      entry.parts.reduce((at, p) => (bytes.set(p, at), at + p.length), 0);
      entry.bytes = bytes;
      // Keep the newest finished clips; never evict one that is still downloading.
      for (const [oldKey, old] of entries) {
        if (entries.size <= limit) break;
        if (old.bytes) entries.delete(oldKey);
      }
    } catch (error) {
      entry.error = error ?? new Error("download failed");
      if (entries.get(key) === entry) entries.delete(key); // the next request starts afresh
    }
    wake(entry);
  }

  return {
    size: () => entries.size,
    /** The finished clip, if a previous request completed it. */
    finished: (key: string) => entries.get(key)?.bytes,
    join(key: string, load: Load): Reader {
      let entry = entries.get(key);
      if (!entry) {
        entry = { parts: [], readers: 0, abort: new AbortController(), waiting: new Set() };
        entries.set(key, entry);
        void download(key, entry, load);
      }
      const shared = entry;
      shared.readers++;
      let left = false;
      const leave = () => {
        if (left) return;
        left = true;
        shared.readers--;
        if (shared.readers === 0 && !shared.bytes && !shared.error) {
          shared.abort.abort();
          if (entries.get(key) === shared) entries.delete(key);
        }
        wake(shared); // releases this reader if it is waiting
      };
      const until = async (done: () => boolean) => {
        while (!done() && !shared.error && !left) await changed(shared);
        if (shared.error) throw shared.error;
        if (left) throw new Error("reader left");
      };

      return {
        leave,
        ready: () => until(() => shared.parts.length > 0 || !!shared.bytes),
        async whole() {
          try {
            await until(() => !!shared.bytes);
            return shared.bytes!;
          } finally {
            leave();
          }
        },
        stream() {
          let next = 0;
          return new ReadableStream<Uint8Array>({
            async pull(controller) {
              try {
                await until(() => next < shared.parts.length || !!shared.bytes);
              } catch (error) {
                if (left) return; // cancelled: the stream is already closed
                leave();
                return controller.error(error);
              }
              if (next < shared.parts.length) return controller.enqueue(shared.parts[next++]);
              leave();
              controller.close();
            },
            cancel: leave,
          });
        },
      };
    },
  };
}
