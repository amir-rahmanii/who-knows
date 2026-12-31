import { describe, expect, it, vi } from "vitest";
import { createClipPlayer, type ClipAudio, type ClipStatus } from "@/lib/media/clip-player";

function setup({ prepare = async () => "/clip", blocked = false } = {}) {
  let paused = true;
  let src = "";
  let frame: (() => void) | null = null;
  const audio = {
    get src(): string {
      return src;
    },
    set src(value: string) {
      src = value;
      audio.currentTime = 0;
    },
    currentTime: 0,
    get paused() {
      return paused;
    },
    play: vi.fn(async () => {
      if (blocked) throw new Error("NotAllowedError");
      paused = false;
      // Native play resumes at the existing position. Only replacing src resets it.
    }),
    pause: vi.fn(() => {
      paused = true;
    }),
    load: vi.fn(),
    removeAttribute: vi.fn(() => {
      audio.src = "";
    }),
  } as unknown as ClipAudio & { currentTime: number };
  const statuses: ClipStatus[] = [];
  const elapsed: number[] = [];
  const player = createClipPlayer({
    audio,
    seconds: 15,
    prepare,
    onStatus: (s) => statuses.push(s),
    onElapsed: (s) => elapsed.push(s),
    requestFrame: (callback) => ((frame = callback), 1),
    cancelFrame: () => (frame = null),
  });
  const at = (seconds: number) => {
    audio.currentTime = seconds;
    frame?.();
  };
  return { audio, player, statuses, elapsed, at };
}

const emit = (handler: unknown) => (handler as () => void)();

describe("clip player", () => {
  it("stops at 15 seconds", async () => {
    const { audio, player, elapsed, at } = setup();
    await player.play();
    at(14.9);
    expect(audio.paused).toBe(false);
    at(15.02);
    expect(audio.paused).toBe(true);
    expect(elapsed.at(-1)).toBe(15);
  });

  it("restarts the same source from the beginning", async () => {
    const { audio, player, elapsed, at } = setup();
    await player.play();
    at(6);
    await player.play();
    expect(audio.src).toBe("/clip");
    expect(audio.currentTime).toBe(0);
    expect(elapsed.at(-1)).toBe(0);
    expect(audio.play).toHaveBeenCalledTimes(2);
  });

  it("starts only once when restart is pressed before the first start is ready", async () => {
    const { audio, player } = setup();
    await Promise.all([player.play(), player.play()]);
    expect(audio.play).toHaveBeenCalledTimes(1);
  });

  it("resumes a paused clip at the same position without requesting another segment", async () => {
    const prepare = vi.fn(async () => "/clip");
    const { audio, player, at, statuses, elapsed } = setup({ prepare });
    await player.play();
    emit(audio.onplaying);
    at(5);
    emit(audio.onwaiting);
    audio.pause();
    emit(audio.onpause);
    await player.resume();
    expect(audio.currentTime).toBe(5);
    expect(prepare).toHaveBeenCalledTimes(1);
    emit(audio.onplaying);
    at(6);
    expect(elapsed.at(-1)).toBe(6);
    expect(statuses).toEqual(["playing", "loading", "idle", "playing"]);
  });

  it("finishes a decoded Opus clip just below the cutoff without offering a restart", async () => {
    const { audio, player, at, statuses, elapsed } = setup();
    await player.play();
    at(14.9935);
    emit(audio.onended);
    emit(audio.onpause);
    await player.resume();
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(elapsed.at(-1)).toBe(15);
    expect(statuses.at(-1)).toBe("ended");
  });

  it("reports a load error and keeps it through the pause that follows", async () => {
    const { audio, player, statuses } = setup();
    await player.play();
    emit(audio.onerror);
    emit(audio.onpause);
    expect(statuses.at(-1)).toBe("error");
  });

  it("reports a failed authorization as an error", async () => {
    const { audio, player, statuses } = setup({ prepare: async () => Promise.reject(new Error("no session")) });
    await player.play();
    expect(statuses.at(-1)).toBe("error");
    expect(audio.play).not.toHaveBeenCalled();
  });

  it("offers the play button when the browser blocks autoplay", async () => {
    const { player, statuses } = setup({ blocked: true });
    await player.play();
    expect(statuses.at(-1)).toBe("idle");
  });

  it("goes silent and drops the download on dispose, even mid-start", async () => {
    const { audio, player } = setup();
    await player.play();
    player.dispose();
    expect([audio.paused, audio.src, audio.onerror]).toEqual([true, "", null]);
    expect(audio.load).toHaveBeenCalled();

    const late = setup();
    const starting = late.player.play();
    late.player.dispose();
    await starting;
    expect(late.audio.play).not.toHaveBeenCalled();
  });
});
