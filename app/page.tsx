import { CreateRoomForm } from "@/features/home/CreateRoomForm";
import { JoinRoomForm } from "@/features/home/JoinRoomForm";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl items-center px-6 py-16">
      <div className="grid w-full gap-12 md:grid-cols-[1.2fr_0.8fr] md:items-center">
        <section className="space-y-5">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-indigo-700">WhoKnows</p>
          <h1 className="text-5xl font-semibold tracking-tight text-zinc-950">A fast quiz night for your group.</h1>
          <p className="max-w-xl text-lg text-zinc-600">
            Create a private room, invite friends with a short code and compete across synchronized questions.
          </p>
        </section>
        <section
          className="rounded-xl border border-black/10 bg-white p-6 shadow-sm"
          aria-labelledby="create-room-heading"
        >
          <h2 className="mb-5 text-xl font-semibold" id="create-room-heading">
            Start a private game
          </h2>
          <CreateRoomForm />
          <hr className="my-6 border-black/10" />
          <h2 className="mb-5 text-xl font-semibold" id="join-room-heading">
            Join with a code
          </h2>
          <JoinRoomForm />
        </section>
      </div>
    </main>
  );
}
