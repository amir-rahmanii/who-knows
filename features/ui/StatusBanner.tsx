import type { ReactNode } from "react";

type StatusTone = "neutral" | "success" | "warning" | "error";
const tones: Record<StatusTone, string> = {
  neutral: "border-indigo-200 bg-indigo-50 text-indigo-950",
  success: "border-emerald-200 bg-emerald-50 text-emerald-950",
  warning: "border-amber-200 bg-amber-50 text-amber-950",
  error: "border-red-200 bg-red-50 text-red-950",
};

export function StatusBanner({
  children,
  tone = "neutral",
  live = "polite",
}: {
  children: ReactNode;
  tone?: StatusTone;
  live?: "polite" | "assertive" | "off";
}) {
  return (
    <div aria-live={live} className={`rounded-lg border px-4 py-3 text-sm ${tones[tone]}`}>
      {children}
    </div>
  );
}
