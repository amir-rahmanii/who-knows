"use client";

import { useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { useRouter } from "next/navigation";
import { Button } from "@/features/ui/Button";
import { TextField } from "@/features/ui/TextField";
import { createAttempt, type RoomFailure } from "@/lib/room/commands";
import { normalizeCode } from "@/lib/room/code";
import { joinRoom } from "@/lib/room/gateway";
import { joinRoomFormSchema, type JoinRoomForm } from "@/lib/home/forms";

export function JoinRoomForm({ onEnter }: { onEnter: () => void }) {
  const router = useRouter();
  const [error, setError] = useState<RoomFailure | null>(null);
  const attempt = useRef(createAttempt());
  const inFlight = useRef(false);
  const {
    register,
    handleSubmit,
    setValue,
    control,
    formState: { errors, isSubmitting },
  } = useForm<JoinRoomForm>({ resolver: zodResolver(joinRoomFormSchema), defaultValues: { code: "", nickname: "" } });
  const code = useWatch({ control, name: "code" });
  const nickname = useWatch({ control, name: "nickname" });
  async function submit({ code, nickname: rawName }: JoinRoomForm) {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    const name = rawName.trim();
    const result = await joinRoom(attempt.current.idFor(`${code}:${name}`), code, name);
    inFlight.current = false;
    if (result.ok) {
      attempt.current.settle();
      onEnter();
      router.push(`/room/${result.roomId}`);
      return;
    }
    if (!["timeout", "unknown", "offline"].includes(result.kind)) attempt.current.settle();
    setError(result);
  }
  return (
    <form className="space-y-5" onSubmit={(event) => void handleSubmit(submit)(event)}>
      <TextField
        autoComplete="off"
        error={errors.code?.message ?? error?.message}
        label="Room code"
        hint="Six digits from the host."
        id="join-code"
        className="tracking-[0.3em] font-black"
        inputMode="numeric"
        maxLength={6}
        value={code}
        onChange={(event) =>
          setValue("code", normalizeCode(event.target.value), { shouldValidate: true, shouldDirty: true })
        }
        onPaste={(event) => {
          event.preventDefault();
          setValue("code", normalizeCode(event.clipboardData.getData("text")), {
            shouldValidate: true,
            shouldDirty: true,
          });
        }}
        pattern="[0-9]{6}"
        placeholder="000000"
      />
      <TextField
        autoComplete="nickname"
        error={errors.nickname?.message}
        id="join-nickname"
        label="Nickname"
        maxLength={24}
        placeholder="Choose a nickname"
        {...register("nickname")}
      />
      <Button
        className="w-full"
        disabled={isSubmitting || code.length !== 6 || nickname.trim().length < 2}
        type="submit"
        variant="purple"
      >
        {isSubmitting ? "Joining…" : "Join room"}
      </Button>
      {error?.retryAfter ? <p className="text-xs text-muted">Try again in about {error.retryAfter}s.</p> : null}
    </form>
  );
}
