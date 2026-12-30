"use client";

import { useState } from "react";
import { Button } from "@/features/ui/Button";

export function CopyCodeButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  async function copyCode() {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="flex items-center gap-2">
      <code className="rounded bg-zinc-100 px-2.5 py-2 font-mono text-lg font-bold tracking-[0.18em] text-zinc-950">
        {code}
      </code>
      <Button aria-label={`Copy room code ${code}`} onClick={copyCode} variant="secondary">
        {copied ? "Copied" : "Copy"}
      </Button>
      <span aria-live="polite" className="sr-only">
        {copied ? "Room code copied" : ""}
      </span>
    </div>
  );
}
