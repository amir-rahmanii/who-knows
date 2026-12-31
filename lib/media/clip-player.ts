/** Playback lifecycle of one round's clip, kept apart from React so it can be tested. */
export type ClipStatus = "loading" | "idle" | "playing" | "error";

export type ClipAudio = {
  src: string;
  currentTime: number;
  readonly paused: boolean;
  play(): Promise<void>;
  pause(): void;
  load(): void;
  removeAttribute(name: string): void;
  onplaying: unknown;
  onwaiting: unknown;
  onpause: unknown;
  onended: unknown;
  ontimeupdate: unknown;
  onerror: unknown;
};

type Options = {
  audio: ClipAudio;
  seconds: number;
  /** Authorizes the request and returns the URL to load. */
  prepare(): Promise<string>;
  onStatus(status: ClipStatus): void;
  onElapsed(seconds: number): void;
  requestFrame(callback: () => void): number;
  cancelFrame(handle: number): void;
};

export function createClipPlayer(options: Options) {
  const { audio, seconds, onStatus, onElapsed } = options;
  let disposed = false;
  let failed = false;
  let frame = 0;
  let run = 0;

  const update = () => {
    if (audio.paused) return;
    onElapsed(Math.min(audio.currentTime, seconds));
    if (audio.currentTime >= seconds) audio.pause();
  };
  // Animation frames give a precise stop; "timeupdate" still fires when the tab is hidden.
  const tick = () => {
    update();
    if (!audio.paused) frame = options.requestFrame(tick);
  };
  const fail = () => {
    failed = true;
    onStatus("error");
  };

  audio.onplaying = () => onStatus("playing");
  audio.onwaiting = () => onStatus("loading");
  audio.onpause = audio.onended = () => {
    if (!failed) onStatus("idle");
  };
  audio.ontimeupdate = update;
  audio.onerror = fail;

  return {
    /** Starts, or restarts from the beginning. Only the latest call takes effect. */
    async play() {
      const mine = ++run;
      const stale = () => disposed || mine !== run;
      options.cancelFrame(frame);
      onElapsed(0);
      let src: string;
      try {
        src = await options.prepare();
      } catch {
        if (!stale()) fail();
        return;
      }
      if (stale()) return;
      failed = false;
      // Loading again restarts the stream from its beginning, which a streamed source cannot seek to.
      audio.src = src;
      try {
        await audio.play();
        if (!stale()) frame = options.requestFrame(tick);
      } catch {
        // Sound is blocked before a click, which the play button covers. Load errors arrive via onerror.
        if (!stale() && !failed) onStatus("idle");
      }
    },
    dispose() {
      disposed = true;
      options.cancelFrame(frame);
      audio.onplaying = audio.onwaiting = audio.onpause = audio.onended = audio.ontimeupdate = audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load(); // stops the download
    },
  };
}
