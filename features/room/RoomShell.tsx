"use client";

import { Button } from "@/features/ui/Button";
import { CopyCodeButton } from "@/features/room/CopyCodeButton";
import { ScoreRow } from "@/features/ui/ScoreRow";
import { StatePanel } from "@/features/ui/StatePanel";
import { StatusBanner } from "@/features/ui/StatusBanner";

const options = ["Fullmetal Alchemist: Brotherhood", "Mob Psycho 100", "Cowboy Bebop", "Samurai Champloo"];

export function RoomShell({ roomId }: { roomId: string }) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-wrap items-start justify-between gap-5">
        <div className="space-y-2">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-indigo-700">WhoKnows room</p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Room lobby</h1>
          <div className="space-y-2"><p className="text-zinc-600">Room ID: <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-sm">{roomId}</code></p><div><p className="mb-1 text-xs font-semibold uppercase tracking-[0.14em] text-zinc-500">Room code · prototype</p><CopyCodeButton code="004207" /></div></div>
        </div>
        <StatusBanner>Waiting for the room service</StatusBanner>
      </header>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(18rem,0.65fr)]">
        <section aria-labelledby="round-preview" className="rounded-xl border border-black/10 bg-white p-4 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-3 border-b border-black/10 pb-4">
            <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-zinc-500">Round 1 of 10</p><h2 className="mt-1 text-xl font-semibold" id="round-preview">Anime &amp; Series Quiz</h2></div>
            <div aria-label="15 seconds remaining" className="rounded-lg bg-indigo-50 px-3 py-2 text-right"><span className="block font-mono text-lg font-bold tabular-nums text-indigo-950">15.0s</span><span className="text-xs text-indigo-700">remaining</span></div>
          </div>
          <div className="py-8 text-center sm:py-12"><p className="text-sm text-zinc-500">Question prompt</p><p className="mt-2 text-2xl font-semibold tracking-tight">Which series is this character from?</p></div>
          <div aria-label="Answer choices" className="grid gap-3 sm:grid-cols-2">
            {options.map((option, index) => <Button className="justify-start text-left" key={option} variant="secondary"><span aria-hidden="true" className="mr-2 font-mono text-xs text-zinc-500">{String.fromCharCode(65 + index)}</span>{option}</Button>)}
          </div>
          <p className="mt-4 text-center text-xs text-zinc-500">Choose one answer. Your selection will lock after submission.</p>
        </section>
        <aside className="space-y-6" aria-label="Room information">
          <section aria-labelledby="players-heading" className="rounded-xl border border-black/10 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><h2 className="font-semibold" id="players-heading">Players</h2><span className="text-sm text-zinc-500">3 / 8</span></div><div className="mt-4 space-y-2"><ScoreRow current name="You · Host" rank={1} score={0} /><ScoreRow name="Mina" rank={2} score={0} /><ScoreRow name="Alex" rank={3} score={0} /></div></section>
          <StatePanel title="Disconnected state"><p>You can retry without losing this room context.</p><Button className="mt-4" variant="secondary">Retry connection</Button></StatePanel>
        </aside>
      </div>
    </main>
  );
}
