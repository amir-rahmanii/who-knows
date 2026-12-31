import { clipSeconds } from "@/lib/content/preview";

type Bands = { bass: number; body: number; air: number };

/** Draw at CSS pixel coordinates. Cache the theme and backing store until the next resize. */
export function createRibbonPainter(canvas: HTMLCanvasElement) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!canvas.isConnected || !width || !height) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const theme = getComputedStyle(canvas);
  // Canvas ignores invalid fillStyle assignments, but addColorStop throws on them.
  // Resolve once per resize with the canvas's own color parser.
  const color = (token: string, fallback: string) => {
    ctx.fillStyle = fallback;
    const value = theme.getPropertyValue(token).trim();
    if (value) ctx.fillStyle = value;
    return ctx.fillStyle;
  };
  const gold = color("--color-gold", "#ffdf49");
  const coral = color("--color-coral", "#ff9174");
  const orchid = color("--color-orchid", "#f27bff");
  const wave = color("--color-wave", "#9976fa");
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, (height * ratio) / 2);
  const start = 9,
    span = Math.max(1, width - start * 2);
  const samples = Math.ceil(span / 3);
  const envelope = Array.from({ length: samples + 1 }, (_, i) => Math.sin((Math.PI * i) / samples) ** 0.72);
  // Three curves bound two fans of filaments. Adjacent strands share the same audio samples.
  const lower = new Float32Array(samples + 1),
    middle = lower.slice(),
    upper = lower.slice();
  let lastStaticPosition = -1;
  return (elapsed: number, bands: Bands | undefined, active: boolean, reduced: boolean) => {
    if (reduced && lastStaticPosition === elapsed) return;
    lastStaticPosition = reduced ? elapsed : -1;
    const progress = Math.min(1, elapsed / clipSeconds);
    const cursor = start + span * progress;
    const time = reduced ? 0 : elapsed;
    const bass = bands?.bass ?? 0.34,
      body = bands?.body ?? 0.32,
      air = bands?.air ?? 0.17;
    const scale = height * 0.38;
    ctx.clearRect(0, -height / 2, width, height);
    const gradient = ctx.createLinearGradient(cursor - span * 0.55, 0, cursor + span * 0.54, 0);
    gradient.addColorStop(0, gold);
    gradient.addColorStop(0.46, gold);
    gradient.addColorStop(0.56, coral);
    gradient.addColorStop(0.72, orchid);
    gradient.addColorStop(1, wave);
    ctx.strokeStyle = gradient;
    ctx.fillStyle = gradient;
    ctx.lineCap = "round";
    ctx.globalAlpha = active ? 0.42 : 0.24;
    ctx.fillRect(start, 0, span, 1);
    for (let i = 0; i <= samples; i++) {
      const x = i / samples;
      const phase = x * Math.PI * 2;
      const amp = scale * envelope[i];
      const detail = air * 0.23 * Math.sin(phase * 6 + time * 3);
      lower[i] =
        amp * ((0.54 + 0.62 * bass) * Math.sin(phase * 1.72 - time * 2.15) + 0.15 * Math.sin(phase * 3.7 + time));
      upper[i] = amp * ((0.63 + 0.65 * body) * Math.cos(phase * 2.2 + time * 1.78) + detail);
      middle[i] = amp * (0.48 * Math.sin(phase * 2.9 - time * 1.35) + 0.12 * Math.cos(phase * 4.3 + time * 2) - detail);
    }

    ctx.globalCompositeOperation = "lighter";
    // Translucent folds collect light where the two ribbons cross.
    for (const boundary of [lower, upper]) {
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) ctx.lineTo(start + (span * i) / samples, boundary[i]);
      for (let i = samples; i >= 0; i--) ctx.lineTo(start + (span * i) / samples, middle[i]);
      ctx.globalAlpha = active ? 0.095 : 0.035;
      ctx.fill();
    }
    for (let strand = 0; strand <= 24; strand++) {
      const from = strand < 12 ? lower : middle,
        to = strand < 12 ? middle : upper;
      const fraction = strand === 24 ? 1 : (strand % 12) / 12;
      const mix = (1 - Math.cos(fraction * Math.PI)) * 0.5;
      const edge = strand % 12 === 0;
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const y = from[i] + (to[i] - from[i]) * mix;
        ctx.lineTo(start + (span * i) / samples, y);
      }
      if (edge && active) {
        ctx.lineWidth = 7;
        ctx.globalAlpha = 0.045;
        ctx.stroke();
      }
      ctx.lineWidth = edge ? 1.55 : 0.85;
      ctx.globalAlpha = (edge ? 0.8 : 0.26) * (active ? 1 : 0.52);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    // The light sits on the playback axis and travels exactly once per clip.
    const halo = ctx.createRadialGradient(cursor, 0, 0, cursor, 0, 22);
    halo.addColorStop(0, "#fff9d8db");
    halo.addColorStop(0.25, "#ffd57460");
    halo.addColorStop(1, "#ffb55b00");
    ctx.fillStyle = halo;
    ctx.fillRect(cursor - 22, -22, 44, 44);
    ctx.fillStyle = "#fffbe9";
    ctx.beginPath();
    ctx.arc(cursor, 0, 3.2, 0, 2 * Math.PI);
    ctx.fill();
  };
}
