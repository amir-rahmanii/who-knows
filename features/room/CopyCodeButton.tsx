"use client";
import { useEffect, useState } from "react";
import { StatusBanner } from "@/features/ui/StatusBanner";
import { Button } from "@/features/ui/Button";
import { Icon } from "@/features/ui/Icon";
export function CopyCodeButton({ code }: { code: string }) {
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 2500);
    return () => clearTimeout(timer);
  }, [notice]);
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setNotice("Room code copied");
    } catch {
      setNotice("Select the code to copy it manually.");
    }
  }
  return (
    <div className="relative mx-auto mt-4 mb-5 flex items-center justify-center gap-4 arena:mt-5.5 arena:mb-9 arena:justify-start">
      <code className="font-display text-code leading-none font-normal tracking-[.06em] text-gold text-shadow-code select-all">
        {code}
      </code>
      <Button className="p-2.5" variant="secondary" aria-label="Copy room code" onClick={copyCode}>
        <Icon name={notice === "Room code copied" ? "check" : "copy"} />
      </Button>
      <div role="status" className="pointer-events-none absolute bottom-full">
        {notice && (
          <StatusBanner className="shadow-panel" tone="success" live="off">
            {notice}
          </StatusBanner>
        )}
      </div>
    </div>
  );
}
