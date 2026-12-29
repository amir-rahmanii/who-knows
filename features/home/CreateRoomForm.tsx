"use client";

import { FormEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/features/ui/Button";
import { TextField } from "@/features/ui/TextField";
import { createAttempt, type RoomFailure } from "@/lib/room/commands";
import { createRoom } from "@/lib/room/gateway";

export function CreateRoomForm() {
  const router = useRouter();
  const [nickname, setNickname] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<RoomFailure | null>(null);
  const attempt = useRef(createAttempt());
  const inFlight = useRef(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = nickname.trim();
    if (inFlight.current || name.length < 2) return; // double click sends one logical request
    inFlight.current = true;
    setPending(true);
    setError(null);
    const result = await createRoom(attempt.current.idFor(name), name);
    inFlight.current = false;
    setPending(false);
    if (result.ok) {
      attempt.current.settle();
      router.push(`/room/${result.roomId}`);
      return;
    }
    // Timeout or unknown outcome keeps the ID so a retry returns the original room. Definite failures get a fresh one.
    if (result.kind !== "timeout" && result.kind !== "unknown" && result.kind !== "offline") attempt.current.settle();
    setError(result);
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <TextField
        autoComplete="nickname"
        error={error?.message}
        hint="Use 2–24 characters. Registration is not required."
        id="nickname"
        label="Nickname"
        maxLength={24}
        minLength={2}
        onChange={(event) => setNickname(event.target.value)}
        placeholder="Choose a nickname"
        required
        value={nickname}
      />
      <Button className="w-full" disabled={pending || nickname.trim().length < 2} type="submit">
        {pending ? "Creating…" : error?.kind === "timeout" ? "Retry" : "Create a private room"}
      </Button>
      {error?.retryAfter ? <p className="text-xs text-zinc-500">Try again in about {error.retryAfter}s.</p> : null}
    </form>
  );
}
