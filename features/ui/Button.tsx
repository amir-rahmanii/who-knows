import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/ui";

type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-indigo-700 text-white hover:bg-indigo-800 focus-visible:ring-indigo-300",
  secondary:
    "border border-black/15 bg-white text-zinc-900 hover:border-indigo-500 hover:text-indigo-700 focus-visible:ring-indigo-200",
  quiet: "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 focus-visible:ring-zinc-300",
  danger: "bg-red-700 text-white hover:bg-red-800 focus-visible:ring-red-200",
};

export function Button({
  className = "",
  variant = "primary",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      className={cn(
        "min-h-11 rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-4 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
        variants[variant],
        className,
      )}
      {...props}
    />
  );
}
