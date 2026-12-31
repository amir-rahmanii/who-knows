/**
 * One audio element for the whole game. Phones allow sound only from an element that was started by a
 * tap, so the lobby buttons unlock it and every round reuses it.
 */
let shared: HTMLAudioElement | null = null;
let unlocked = false;

export function sharedAudio(): HTMLAudioElement {
  return (shared ??= new Audio());
}

/** A few milliseconds of silence as a WAV file. */
function silence(): string {
  const samples = 400; // 50ms at 8 kHz, 8-bit mono
  const bytes = new Uint8Array(44 + samples).fill(128, 44);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => bytes.set(new TextEncoder().encode(value), at);
  text(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, "data");
  view.setUint32(40, samples, true);
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...bytes))}`;
}

/** Call from a click handler. */
export function unlockAudio() {
  if (unlocked) return;
  const audio = sharedAudio();
  const source = silence();
  audio.src = source;
  audio.play().then(
    () => {
      unlocked = true;
      // A round may already have replaced the source; leave that one playing.
      if (audio.src === source) audio.pause();
    },
    () => {},
  );
}
