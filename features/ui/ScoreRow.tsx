import { useEffect, useRef } from "react";
import { cn } from "@/lib/ui";
import { Avatar } from "./Avatar";

function Points({ score }: { score: number }) {
  const element = useRef<HTMLSpanElement>(null);
  const previous = useRef(score);
  useEffect(() => {
    const node = element.current;
    const from = previous.current;
    previous.current = score;
    if (!node || from === score || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    let frame = 0;
    function render(now: number) {
      const t = Math.min(1, Math.max(0, (now - start) / 440));
      if (node) node.textContent = Math.round(score + (from - score) * (1 - t) ** 3).toLocaleString();
      if (t < 1) frame = requestAnimationFrame(render);
    }
    render(start);
    return () => {
      cancelAnimationFrame(frame);
      node.textContent = score.toLocaleString();
    };
  }, [score]);
  return (
    <span className="font-black tabular-nums">
      <span ref={element}>{score.toLocaleString()}</span> pts
    </span>
  );
}
export function ScoreRow({
  rank,
  name,
  score,
  current = false,
}: {
  rank: number;
  name: string;
  score: number;
  current?: boolean;
}) {
  return (
    <div
      className={cn("player-row text-[.94rem]", current && "-mx-2.5 rounded-xl border-violet/50 bg-violet/20 px-2.5")}
    >
      <strong className={cn("w-6", rank === 1 && "text-gold")} aria-label={"Rank " + rank}>
        #{rank}
      </strong>
      <Avatar small name={name} />
      <div className="player-name">
        {name}
        {current && <small className="text-sm font-bold text-muted"> (you)</small>}
      </div>
      <Points score={score} />
    </div>
  );
}
