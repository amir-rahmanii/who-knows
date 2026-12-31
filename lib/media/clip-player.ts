/** Playback lifecycle of one round's clip, kept apart from React so it can be tested. */
export type ClipStatus = "loading" | "idle" | "ended" | "playing" | "error";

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
  let ended = false;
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
  audio.onpause = () => {
    if (!failed) onStatus(ended || audio.currentTime >= seconds ? "ended" : "idle");
  };
  audio.onended = () => {
    if (failed) return;
    ended = true;
    // Opus pre-skip can leave the decoded endpoint a few milliseconds short.
    onElapsed(audio.currentTime >= seconds - 0.05 ? seconds : audio.currentTime);
    onStatus("ended");
  };
  audio.ontimeupdate = update;
  audio.onerror = fail;

  async function resume() {
    if (disposed || failed || ended || audio.currentTime >= seconds) return;
    const mine = run;
    options.cancelFrame(frame);
    try {
      await audio.play();
      if (!disposed && mine === run) frame = options.requestFrame(tick);
    } catch {
      if (!disposed && mine === run && !failed) onStatus("idle");
    }
  }
  return {
    resume,
    /** Prepare the authorized source. Only the latest call takes effect. */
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
      ended = false;
      audio.src = src;
      await resume();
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
