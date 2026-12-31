"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/features/ui/Button";
import { ScoreRow } from "@/features/ui/ScoreRow";
import { countdownLabel, remainingMs } from "@/lib/room/clock";
import { ModePrompt } from "@/features/room/ModePrompt";
import type { LobbySnapshot, MatchView } from "@/lib/room/commands";

type Props = {
  snapshot: LobbySnapshot & { match: MatchView };
  serverNow: () => number;
  onAnswer: (optionId: string) => Promise<boolean>;
  onLeave: () => void;
};

export function GameView({ snapshot, serverNow, onAnswer, onLeave }: Props) {
  const m = snapshot.match;
  const deadline = Date.parse(m.phaseDeadlineAt);
  const [left, setLeft] = useState(() => remainingMs(deadline, serverNow()));
  const [pending, setPending] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    const tick = () => setLeft(remainingMs(deadline, serverNow()));
    tick();
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [deadline, serverNow]);

  const selected = m.mine?.optionId ?? pending;
  const locked = Boolean(m.mine) || m.phase !== "answering" || left <= 0;

  async function choose(optionId: string) {
    if (locked || submitting.current) return;
    submitting.current = true;
    setPending(optionId);
    setFailed(false);
    const ok = await onAnswer(optionId);
    submitting.current = false;
    if (!ok) {
      setPending(null);
      setFailed(true);
    }
  }

  const standings = (
    <ol className="space-y-2" aria-label="Standings">
      {m.standings.map((s) => (
        <li key={s.seatId}>
          <ScoreRow
            current={snapshot.players.find((p) => p.seatId === s.seatId)?.isSelf ?? false}
            name={s.nickname}
            rank={s.rank}
            score={s.score}
          />
        </li>
      ))}
    </ol>
  );

  if (m.phase === "finished" || m.phase === "void") {
    const winners = m.standings.filter((s) => s.rank === 1);
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
        <h1 className="text-3xl font-semibold tracking-tight">
          {m.phase === "void" ? "Game cancelled" : "Final results"}
        </h1>
        {m.phase === "void" ? (
          <p className="text-zinc-600">This match was cancelled and no points were awarded.</p>
        ) : (
          <p className="text-zinc-600">
            {winners.length > 1 ? "Shared win: " : "Winner: "}
            {winners.map((w) => w.nickname).join(", ")}
          </p>
        )}
        <section className="rounded-xl border border-black/10 bg-white p-5 shadow-sm">{standings}</section>
        <div>
          <Button onClick={onLeave} variant="secondary">
            Leave room
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
      <section
        aria-labelledby="round-heading"
        className="rounded-xl border border-black/10 bg-white p-4 shadow-sm sm:p-6"
      >
        <div className="flex items-center justify-between gap-3 border-b border-black/10 pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-zinc-500">
              Round {m.round} of {m.totalRounds}
            </p>
            <h1 className="mt-1 text-xl font-semibold" id="round-heading">
              {m.phase === "countdown"
                ? "Get ready"
                : m.phase === "reveal"
                  ? "Answer"
                  : m.prompt?.kind === "audio"
                    ? "OP Battle"
                    : m.prompt?.kind === "dialogue" || m.prompt?.kind === "voice"
                      ? "Who’s Talking?"
                      : m.prompt?.kind === "image"
                        ? "Image prompts"
                        : "Anime & Series Quiz"}
            </h1>
          </div>
          <div
            aria-label={`${countdownLabel(left)} seconds remaining`}
            className="rounded-lg bg-indigo-50 px-3 py-2 text-right"
          >
            <span className="block font-mono text-lg font-bold tabular-nums text-indigo-950">
              {countdownLabel(left)}s
            </span>
            <span className="text-xs text-indigo-700">
              {m.phase === "countdown" ? "starts in" : m.phase === "reveal" ? "next round" : "remaining"}
            </span>
          </div>
        </div>

        {m.prompt ? (
          <>
            <ModePrompt
              live={m.phase === "answering" && left > 0}
              prompt={m.prompt}
              roomId={snapshot.roomId}
              roundKey={`${m.id}:${m.round}`}
            />
            <div aria-label="Answer choices" className="grid gap-3 sm:grid-cols-2" role="group">
              {m.options?.map((o, i) => {
                const isKey = m.correctOptionId === o.id;
                const isMine = selected === o.id;
                const tone =
                  m.phase === "reveal"
                    ? isKey
                      ? "border-emerald-500 bg-emerald-50"
                      : isMine
                        ? "border-red-400 bg-red-50"
                        : ""
                    : isMine
                      ? "border-indigo-600 bg-indigo-50"
                      : "";
                return (
                  <Button
                    aria-pressed={isMine}
                    className={`min-h-14 justify-start text-left ${tone}`}
                    disabled={locked}
                    key={o.id}
                    onClick={() => void choose(o.id)}
                    variant="secondary"
                  >
                    <span aria-hidden="true" className="mr-2 font-mono text-xs text-zinc-500">
                      {String.fromCharCode(65 + i)}
                    </span>
                    {o.label}
                  </Button>
                );
              })}
            </div>
            <p aria-live="polite" className="mt-4 text-center text-sm text-zinc-600">
              {m.phase === "reveal"
                ? m.award
                  ? `${m.award.correct ? "Correct" : "No points"} · +${m.award.points}`
                  : "No answer · +0"
                : failed
                  ? "Could not send your answer. Pick again."
                  : m.mine
                    ? "Answer locked."
                    : pending
                      ? "Sending…"
                      : left <= 0
                        ? "Time is up."
                        : "Choose one answer. It locks after you submit."}
            </p>
          </>
        ) : (
          <p className="py-10 text-center text-zinc-600">
            {m.phase === "countdown"
              ? "The next question appears when the timer ends."
              : "This question is unavailable."}
          </p>
        )}
      </section>
      <section aria-labelledby="standings-heading" className="rounded-xl border border-black/10 bg-white p-5 shadow-sm">
        <h2 className="mb-3 font-semibold" id="standings-heading">
          Standings
        </h2>
        {standings}
      </section>
    </main>
  );
}
