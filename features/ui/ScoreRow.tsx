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
      className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 ${current ? "bg-indigo-50 text-indigo-950" : "bg-zinc-50 text-zinc-900"}`}
    >
      <span aria-label={`Rank ${rank}`} className="w-7 text-sm font-bold text-zinc-500">
        {rank}
      </span>
      <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
      <span className="font-mono text-sm tabular-nums">{score.toLocaleString()} pts</span>
    </div>
  );
}
