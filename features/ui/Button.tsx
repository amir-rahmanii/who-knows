import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/ui";

const raised = "border-2 border-white/40 shadow-button";
const secondary = "border-white/20 bg-secondary inset-shadow-control";
const variants = {
  primary: cn(raised, "bg-golden text-ink [--edge:var(--color-gold-edge)]"),
  purple: cn(raised, "bg-purple text-shadow-action [--edge:var(--color-purple-edge)]"),
  secondary,
  nav: cn(secondary, "min-h-11 min-w-11 gap-1.5 px-3 text-[13px] font-emphasis nav:gap-2.5 nav:px-4 nav:text-sm"),
  quiet: "text-muted hover:bg-white/10",
  answer:
    "grid min-h-13 grid-cols-[auto_minmax(0,1fr)] justify-start bg-raised px-2.5 py-2.5 text-left leading-snug font-emphasis border-white/20 choices:min-h-18.5 choices:px-3.5 choices:text-[1.07rem] compact:min-h-11.5 compact:py-1.5",
};
type ButtonVariant = keyof typeof variants;
export function buttonClasses(variant: ButtonVariant = "primary", className?: string) {
  return cn(
    "relative flex min-h-12 min-w-11.5 cursor-pointer touch-manipulation items-center justify-center gap-2.5 rounded-control border border-transparent px-5 py-2.5 leading-[1.2] font-heavy transition duration-150 ease-game enabled:hover:border-white/70 enabled:hover:brightness-110 enabled:active:brightness-95 disabled:cursor-default motion-safe:enabled:hover:-translate-y-0.5 motion-safe:enabled:active:translate-y-0.75 motion-reduce:transition-none",
    variant !== "answer" && "disabled:opacity-60 disabled:saturate-60",
    variants[variant],
    className,
  );
}

export function Button({
  className,
  variant = "primary",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return <button type={type} className={buttonClasses(variant, className)} {...props} />;
}
