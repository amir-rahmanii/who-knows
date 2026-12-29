"use client";

import { FormEvent, useState } from "react";

export function CreateRoomForm() {
  const [nickname, setNickname] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <label className="block text-sm font-medium" htmlFor="nickname">
        Nickname
      </label>
      <input
        className="w-full rounded-md border border-black/15 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-200"
        id="nickname"
        maxLength={24}
        minLength={2}
        onChange={(event) => setNickname(event.target.value)}
        placeholder="Choose a nickname"
        required
        value={nickname}
      />
      <button
        className="w-full rounded-md bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50"
        disabled={nickname.trim().length < 2}
        type="submit"
      >
        Create a private room
      </button>
      <p className="text-xs text-zinc-500">
        Foundation shell only. Room creation will connect to the server command in a later phase.
      </p>
    </form>
  );
}
