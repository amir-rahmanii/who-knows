"use client";

import { FormEvent, useState } from "react";
import { Button } from "@/features/ui/Button";
import { TextField } from "@/features/ui/TextField";

export function CreateRoomForm() {
  const [nickname, setNickname] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <TextField
        autoComplete="nickname"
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
      <Button className="w-full" disabled={nickname.trim().length < 2} type="submit">
        Create a private room
      </Button>
      <p className="text-xs text-zinc-500">
        Foundation shell only. Room creation will connect to the server command in a later phase.
      </p>
    </form>
  );
}
