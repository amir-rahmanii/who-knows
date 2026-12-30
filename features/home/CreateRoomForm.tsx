"use client";

import { useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useRouter } from "next/navigation";
import { Button } from "@/features/ui/Button";
import { TextField } from "@/features/ui/TextField";
import { createAttempt, type RoomFailure } from "@/lib/room/commands";
import { createRoom } from "@/lib/room/gateway";
import { nicknameFormSchema, type NicknameForm } from "@/lib/home/forms";

export function CreateRoomForm() {
  const router = useRouter();
  const [error, setError] = useState<RoomFailure | null>(null);
  const attempt = useRef(createAttempt());
  const inFlight = useRef(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    watch,
  } = useForm<NicknameForm>({ resolver: zodResolver(nicknameFormSchema), defaultValues: { nickname: "" } });
  const nickname = watch("nickname");

  const submit = handleSubmit(async ({ nickname: rawName }) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    const name = rawName.trim();
    const result = await createRoom(attempt.current.idFor(name), name);
    inFlight.current = false;
    if (result.ok) {
      attempt.current.settle();
      router.push(`/room/${result.roomId}`);
      return;
    }
    if (!["timeout", "unknown", "offline"].includes(result.kind)) attempt.current.settle();
    setError(result);
  });

  return (
    <form className="space-y-5" onSubmit={(event) => void submit(event)}>
      <TextField
        autoComplete="nickname"
        error={errors.nickname?.message ?? error?.message}
        label="Nickname"
        hint="Use 2–24 characters. Registration is not required."
        id="nickname"
        maxLength={24}
        placeholder="Choose a nickname"
        {...register("nickname")}
      />
      <Button className="w-full" disabled={isSubmitting || nickname.trim().length < 2} type="submit">
        {isSubmitting ? "Creating…" : error?.kind === "timeout" ? "Retry" : "Create a private room"}
      </Button>
      {error?.retryAfter ? <p className="text-xs text-zinc-500">Try again in about {error.retryAfter}s.</p> : null}
    </form>
  );
}
