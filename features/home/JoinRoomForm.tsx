"use client";

import { FormEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/features/ui/Button";
import { TextField } from "@/features/ui/TextField";
import { createAttempt, type RoomFailure } from "@/lib/room/commands";
import { isCompleteCode, normalizeCode } from "@/lib/room/code";
import { joinRoom } from "@/lib/room/gateway";

export function JoinRoomForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [nickname, setNickname] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<RoomFailure | null>(null);
  const attempt = useRef(createAttempt());
  const inFlight = useRef(false);
  const ready = isCompleteCode(code) && nickname.trim().length >= 2;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !ready) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    const name = nickname.trim();
    const result = await joinRoom(attempt.current.idFor(`${code}:${name}`), code, name);
    inFlight.current = false;
    setPending(false);
    if (result.ok) {
      attempt.current.settle();
      router.push(`/room/${result.roomId}`);
      return;
    }
    if (result.kind !== "timeout" && result.kind !== "unknown" && result.kind !== "offline") attempt.current.settle();
    setError(result);
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <TextField
        autoComplete="off"
        error={error?.message}
        hint="Six digits from the host."
        id="join-code"
        inputMode="numeric"
        label="Room code"
        maxLength={12}
        onChange={(event) => setCode(normalizeCode(event.target.value))}
        onPaste={(event) => {
          event.preventDefault();
          setCode(normalizeCode(event.clipboardData.getData("text")));
        }}
        pattern="[0-9]{6}"
        placeholder="000000"
        required
        value={code}
      />
      <TextField autoComplete="nickname" id="join-nickname" label="Nickname" maxLength={24} minLength={2} onChange={(e) => setNickname(e.target.value)} placeholder="Choose a nickname" required value={nickname} />
      <Button className="w-full" disabled={pending || !ready} type="submit" variant="secondary">
        {pending ? "Joining…" : "Join a room"}
      </Button>
      {error?.retryAfter ? <p className="text-xs text-zinc-500">Try again in about {error.retryAfter}s.</p> : null}
    </form>
  );
}
