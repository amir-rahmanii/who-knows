"use client";

export function RoomShell({ roomId }: { roomId: string }) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-8 px-6 py-12">
      <header className="space-y-2">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-indigo-700">WhoKnows room</p>
        <h1 className="text-3xl font-semibold tracking-tight">Room lobby</h1>
        <p className="text-zinc-600">Room ID: <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-sm">{roomId}</code></p>
      </header>
      <section aria-labelledby="lobby-status" className="rounded-xl border border-black/10 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold" id="lobby-status">Waiting for the room service</h2>
        <p className="mt-2 text-sm text-zinc-600">
          This route seam is ready for the lobby snapshot. Multiplayer behavior will be added in the backend phase.
        </p>
      </section>
    </main>
  );
}
