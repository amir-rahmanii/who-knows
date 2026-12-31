/** A read-only tap. The media element remains the sole audio output even if Web Audio is blocked. */
type CapturableAudio = HTMLAudioElement & {
  captureStream?: () => MediaStream;
  mozCaptureStream?: () => MediaStream;
};

let context: AudioContext | undefined;

export function releaseSpectrum() {
  const previous = context;
  context = undefined;
  if (previous && previous.state !== "closed") void previous.close().catch(() => {});
}

export function clipSpectrum(audio: CapturableAudio) {
  const capture = audio.captureStream ?? audio.mozCaptureStream;
  if (!capture || typeof AudioContext === "undefined") return;
  let stream: MediaStream | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  const dispose = () => {
    source?.disconnect();
    stream?.getTracks().forEach((track) => track.stop());
  };
  try {
    stream = capture.call(audio);
    if (!stream.getAudioTracks().length) {
      dispose();
      return;
    }
    const ctx = (context ??= new AudioContext());
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.78;
    analyser.minDecibels = -85;
    analyser.maxDecibels = -18;
    source = ctx.createMediaStreamSource(stream);
    source.connect(analyser);
    const bins = new Uint8Array(analyser.frequencyBinCount);
    const bin = (hz: number) =>
      Math.min(bins.length, Math.max(1, Math.round((hz * analyser.fftSize) / ctx.sampleRate)));
    const low = bin(260),
      mid = bin(2200),
      high = bin(10000);
    function energy(start: number, end: number) {
      let sum = 0;
      for (let i = start; i < end; i++) sum += bins[i] ** 2;
      return Math.sqrt(sum / Math.max(1, end - start)) / 255;
    }
    return {
      read() {
        if (ctx.state !== "running" || !stream?.active) return;
        analyser.getByteFrequencyData(bins);
        return { bass: energy(1, low), body: energy(low, mid), air: energy(mid, high) };
      },
      dispose,
    };
  } catch {
    dispose();
    return;
  }
}
