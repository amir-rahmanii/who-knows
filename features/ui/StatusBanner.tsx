import type { ReactNode } from "react";
import { cn } from "@/lib/ui";
const tones = { neutral: "text-white", success: "text-success", warning: "text-gold", error: "text-danger" };
export function StatusBanner({
  children,
  tone = "neutral",
  live = "polite",
  className,
}: {
  children: ReactNode;
  tone?: keyof typeof tones;
  live?: "polite" | "assertive" | "off";
  className?: string;
}) {
  return (
    <div
      aria-live={live}
      className={cn(
        "rounded-control border border-current bg-panel px-4.5 py-3 text-sm motion-safe:animate-enter",
        tones[tone],
        className,
      )}
    >
      {children}
    </div>
  );
}
