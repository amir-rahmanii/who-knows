"use client";
import { PlayerList } from "@/features/ui/PlayerList";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/features/ui/Button";
import { Icon } from "@/features/ui/Icon";
import { ScoreRow } from "@/features/ui/ScoreRow";
import { countdownLabel, remainingMs } from "@/lib/room/clock";
import { cn } from "@/lib/ui";
import { ModePrompt, textPrompt } from "./ModePrompt";
import type { LobbySnapshot, MatchView } from "@/lib/room/commands";
import { getSupabase } from "@/lib/supabase/client";
import { preloadClip } from "@/lib/media/clip-preloader";
import { markAudioReady, markAudioState } from "@/lib/room/gateway";
import { AudioPreparation } from "./AudioPreparation";
import { RoundTransition } from "./RoundTransition";

const answers = {
  right: { button: "border-success bg-success/15 inset-ring-1 inset-ring-success", badge: "bg-success text-night" },
  wrong: { button: "border-danger bg-danger/15 inset-ring-1 inset-ring-danger", badge: "bg-danger text-night" },
  picked: { button: "border-gold bg-gold/15 inset-ring-1 inset-ring-gold", badge: "bg-gold text-night" },
  idle: { button: "", badge: "bg-night/65 text-white/90" },
};
type Props = {
  snapshot: LobbySnapshot & { match: MatchView };
  serverNow: () => number;
  onAnswer: (optionId: string) => Promise<boolean>;
  onLeave: () => void;
};

export function GameView(props: Props) {
  const { snapshot, onLeave } = props;
  const m = snapshot.match;
  const me = snapshot.players.find((p) => p.isSelf);
  const standings = (
    <PlayerList aria-label="Standings">
      {m.standings.map((s) => (
        <li key={s.seatId}>
          <ScoreRow current={me?.seatId === s.seatId} name={s.nickname} rank={s.rank} score={s.score} />
        </li>
      ))}
    </PlayerList>
  );
  if (m.phase === "finished" || m.phase === "void") {
    const winners = m.standings.filter((s) => s.rank === 1);
    return (
      <main className="room-layout max-w-[560px] justify-items-center text-center wrap-anywhere">
        {m.phase === "void" ? (
          <>
            <h1>Game cancelled</h1>
            <p>This match was cancelled and no points were awarded.</p>
          </>
        ) : (
          <>
            <div className="flex -rotate-8 items-center gap-6 text-3xl text-gold motion-safe:animate-pop before:content-['✦'] after:content-['✦'] motion-safe:before:animate-shine motion-safe:after:animate-shine">
              <Icon name="crown" size={76} />
            </div>
            <h1>Final results</h1>
            <p className="text-[1.35rem] font-heavy text-gold">
              {winners.length > 1 ? "Shared win" : "Winner"} · {winners.map((s) => s.nickname).join(", ")}
            </p>
          </>
        )}
        <div className="game-panel w-full p-5 text-left">{standings}</div>
        <Button className="w-full max-w-[330px]" onClick={onLeave}>
          Leave room
        </Button>
      </main>
    );
  }
  return (
    <main className="room-layout arena:grid-cols-[minmax(0,1fr)_325px] compact:pt-1.5">
      <Round key={m.id + ":" + m.round} {...props} />
      <section className="game-panel p-5">
        <h2 className="mb-4 flex items-center gap-2.5 text-xl [&_svg]:text-gold">
          <Icon name="crown" />
          Standings
        </h2>
        {standings}
      </section>
    </main>
  );
}

function Round({ snapshot, serverNow, onAnswer }: Props) {
  const m = snapshot.match;
  const deadline = Date.parse(m.phaseDeadlineAt);
  const duration = deadline - Date.parse(m.phaseStartedAt);
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const id = setInterval(() => setNow(serverNow()), 100);
    return () => clearInterval(id);
  }, [serverNow]);
  const left = remainingMs(deadline, now);
  const countdown = m.phase === "countdown";
  const reveal = m.phase === "reveal";
  const live = m.phase === "answering" && left > 0;
  const transition = countdown && now - Date.parse(m.phaseStartedAt) < 1200;
  const [preloadAttempt, setPreloadAttempt] = useState(0);
  useEffect(() => {
    if (m.phase !== "countdown" || transition) return;
    let cancelled = false;
    const path = `/api/rooms/${snapshot.roomId}/clip`;
    void getSupabase()
      .auth.getSession()
      .then(({ data }) => {
        if (cancelled || !data.session) return;
        const current = `${m.id}:${m.round}`;
        const download = markAudioState(snapshot.roomId, m.round, "downloading").then(() =>
          preloadClip(path, current, data.session.access_token),
        );
        void download
          .then(() => (m.phase === "countdown" ? markAudioReady(snapshot.roomId, m.round) : null))
          .catch(() => (m.phase === "countdown" ? markAudioState(snapshot.roomId, m.round, "failed") : null));
      });
    return () => {
      cancelled = true;
    };
  }, [m.id, m.round, m.phase, snapshot.roomId, preloadAttempt, transition]);
  const [pending, setPending] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [failed, setFailed] = useState(false);
  const submitting = useRef(false);
  const selected = m.mine?.optionId ?? pending;
  const locked = !live || !!selected;
  async function choose(id: string) {
    if (locked || submitting.current || serverNow() >= deadline) return;
    submitting.current = true;
    setPending(id);
    setFailed(false);
    const ok = await onAnswer(id);
    submitting.current = false;
    if (ok) setAccepted(true);
    else {
      setPending(null);
      setFailed(true);
    }
  }
  const seconds = Math.ceil(left / 1000);
  const label = countdown
    ? "Get ready"
    : reveal
      ? m.round === m.totalRounds
        ? "Final results in"
        : "Next round in"
      : m.prompt?.kind === "audio"
        ? m.prompt.themeType === "ending"
          ? "Ending theme"
          : m.prompt.themeType === "opening"
            ? "Opening theme"
            : "Theme battle"
        : m.prompt?.kind === "image"
          ? "Picture round"
          : m.prompt?.kind === "voice" || m.prompt?.kind === "dialogue"
            ? "Voice challenge"
            : "Anime & TV";
  return (
    <section className="game-panel compact:p-3" aria-labelledby="round-heading">
      <div className="flex items-center justify-between gap-2.5">
        <div>
          <p className="mb-1 text-xs font-heavy tracking-[0.14em] text-lilac uppercase">
            Round {m.round} / {m.totalRounds}
          </p>
          <h1 className="text-round" id="round-heading">
            {label}
          </h1>
        </div>
        <div
          className={cn(
            "flex items-center gap-2 rounded-control bg-night/60 px-2.5 py-2 font-heavy tabular-nums choices:px-3.5 choices:text-lg",
            live && left <= 4000 && "text-danger",
          )}
          role="timer"
        >
          <Icon name="clock" />
          {countdownLabel(left)}s
        </div>
      </div>
      <svg aria-hidden="true" className="mt-4 h-1.75 w-full overflow-hidden rounded-full bg-night compact:mt-2">
        <rect
          width={(duration > 0 ? Math.min(1, left / duration) * 100 : 0) + "%"}
          height="100%"
          className={cn(
            "motion-safe:transition-[width] motion-safe:duration-100 motion-safe:ease-linear",
            live && left <= 4000 ? "fill-danger" : "fill-gold",
          )}
        />
      </svg>
      {countdown ? (
        transition ? (
          <RoundTransition round={m.round} totalRounds={m.totalRounds} />
        ) : m.audio ? (
          <AudioPreparation
            onRetry={() => setPreloadAttempt((attempt) => attempt + 1)}
            path={`/api/rooms/${snapshot.roomId}/clip`}
            players={snapshot.players}
            round={m.round}
            roundKey={`${m.id}:${m.round}`}
            countdownSeconds={seconds}
          />
        ) : (
          <div className="flex min-h-[360px] flex-col items-center justify-center gap-6">
            <strong
              className="font-display text-countdown leading-none font-normal text-gold text-shadow-count motion-safe:animate-pop"
              key={seconds}
            >
              {seconds || "Go!"}
            </strong>
            <p>Get ready to pick your answer</p>
          </div>
        )
      ) : m.prompt ? (
        <div className="wrap-anywhere motion-safe:animate-enter">
          <ModePrompt live={live} prompt={m.prompt} roomId={snapshot.roomId} roundKey={m.id + ":" + m.round} />
          <div
            aria-label="Answer choices"
            className="grid gap-2 choices:grid-cols-2 choices:gap-3.5 compact:gap-1.5"
            role="group"
          >
            {m.options?.map((o, i) => {
              const correct = reveal && o.id === m.correctOptionId;
              const mine = o.id === selected;
              const tone = correct ? "right" : mine ? (reveal ? "wrong" : "picked") : "idle";
              return (
                <Button
                  aria-pressed={mine}
                  className={answers[tone].button}
                  disabled={locked}
                  key={o.id}
                  onClick={() => void choose(o.id)}
                  variant="answer"
                >
                  <span
                    className={cn(
                      "grid size-8 place-items-center rounded-xl text-sm font-black motion-safe:[&_svg]:animate-pop",
                      answers[tone].badge,
                    )}
                    aria-hidden="true"
                  >
                    {correct || mine ? (
                      <Icon name={tone === "wrong" ? "close" : "check"} />
                    ) : (
                      String.fromCharCode(65 + i)
                    )}
                  </span>
                  <span>{o.label}</span>
                  {correct && <span className="sr-only">Correct answer</span>}
                </Button>
              );
            })}
          </div>
          <p
            role="status"
            className={cn(
              "mt-3 text-center text-sm font-emphasis choices:mt-4.5 choices:text-base",
              (reveal || failed) && "motion-safe:animate-pop",
              reveal
                ? m.award?.correct
                  ? "text-success"
                  : "text-danger"
                : failed
                  ? "text-danger"
                  : selected
                    ? "text-gold"
                    : "text-muted",
            )}
          >
            {reveal
              ? m.award?.correct
                ? "Correct! +" + m.award.points + " pts"
                : m.mine
                  ? "Incorrect · +0 pts"
                  : "No answer · +0 pts"
              : m.mine || accepted
                ? "Answer locked"
                : !live
                  ? "Time’s up"
                  : failed
                    ? "Couldn’t send your answer. Pick again."
                    : pending
                      ? "Sending…"
                      : "Choose carefully. Your first tap locks in."}
          </p>
        </div>
      ) : (
        <p className={textPrompt}>This question is unavailable.</p>
      )}
    </section>
  );
}
