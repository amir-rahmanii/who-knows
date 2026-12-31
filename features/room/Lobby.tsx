import { PlayerList } from "@/features/ui/PlayerList";
import { cn } from "@/lib/ui";
import { Avatar } from "@/features/ui/Avatar";
import { Icon } from "@/features/ui/Icon";
import { Button } from "@/features/ui/Button";
import { StatusBanner } from "@/features/ui/StatusBanner";
import { CopyCodeButton } from "./CopyCodeButton";
import { lobbyView, maxPlayers, minPlayers, type LobbySnapshot } from "@/lib/room/commands";

type Props = {
  snapshot: LobbySnapshot;
  absent: ReadonlySet<string>;
  busy: boolean;
  startError: string | null;
  start: () => void;
  toggleReady: () => void;
};
export function Lobby({ absent, snapshot, busy, startError, start, toggleReady }: Props) {
  const view = lobbyView(snapshot);
  const total = snapshot.players.length;
  const settings = snapshot.settings;
  return (
    <main className="room-layout max-w-[980px] arena:grid-cols-[.9fr_1.1fr] arena:gap-[6%] arena:pt-[9vh]">
      <section className="text-center arena:pt-5.5 arena:text-left">
        <h1 className="mb-2">Waiting room</h1>
        <p className="text-muted">Share this code with your friends</p>
        <CopyCodeButton code={snapshot.code} />
        <div className="border-t border-line pt-4.5">
          <h2 className="text-[1.15rem]">Anime &amp; TV Series Quiz</h2>
          <div className="mt-2 flex flex-wrap justify-center text-sm text-muted arena:justify-start [&>span+span]:before:px-2 [&>span+span]:before:content-['·']">
            <span>{settings.rounds} rounds</span>
            <span>{settings.secondsPerQuestion}s per question</span>
            <span>{settings.choicesPerQuestion} choices</span>
          </div>
        </div>
      </section>
      <section className="game-panel grid gap-5 [&_small]:text-sm [&_small]:font-sans [&_small]:font-bold [&_small]:text-muted">
        <div className="flex items-center justify-between gap-2.5">
          <h2>
            Players{" "}
            <small>
              {total}/{maxPlayers}
            </small>
          </h2>
          <span className="text-muted" role="status">
            {view.readyCount} ready
          </span>
        </div>
        <PlayerList aria-live="polite">
          {snapshot.players.map((p) => (
            <li className="player-row" key={p.seatId}>
              <Avatar name={p.nickname} />
              <div className="player-name">
                {p.nickname}
                {p.isSelf && <small> (you)</small>}
                {p.seatId === snapshot.hostSeatId && (
                  <span className="mt-1 flex items-center gap-1 text-sm font-extrabold text-gold">
                    <Icon name="crown" size={14} />
                    Host
                  </span>
                )}
              </div>
              <span
                className={cn(
                  "flex items-center gap-1 text-xs font-extrabold choices:text-sm",
                  !p.connected || absent.has(p.seatId) ? "text-gold" : p.ready ? "text-success" : "text-muted",
                )}
              >
                {!p.connected || absent.has(p.seatId) ? (
                  "Reconnecting…"
                ) : p.ready ? (
                  <>
                    <Icon name="check" size={17} /> Ready
                  </>
                ) : (
                  "Not ready"
                )}
              </span>
            </li>
          ))}
        </PlayerList>
        {total < minPlayers && (
          <p className="rounded-control border-2 border-dashed border-line p-4 text-center text-muted">
            Waiting for another player…
          </p>
        )}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(126px,100%),1fr))] gap-4">
          <Button
            className="gap-1.5 px-2"
            disabled={busy}
            onClick={toggleReady}
            variant={view.self?.ready ? "secondary" : "primary"}
          >
            {view.self?.ready ? "Not ready" : "I’m ready"}
          </Button>
          {view.showStart && (
            <Button className="gap-1.5 px-2" disabled={!view.canStart || busy} onClick={start} variant="purple">
              <Icon name="play" size={17} />
              Start game
            </Button>
          )}
        </div>
        {startError && (
          <StatusBanner tone="warning" live="assertive">
            {startError}
          </StatusBanner>
        )}
        <p className="text-muted text-center text-sm">
          {view.showStart
            ? view.canStart
              ? "Everyone’s ready. Start when you like!"
              : "You need at least two players, all ready to play."
            : view.self?.ready
              ? "Waiting for the host to start…"
              : "Turn up your sound and get ready."}
        </p>
      </section>
    </main>
  );
}
