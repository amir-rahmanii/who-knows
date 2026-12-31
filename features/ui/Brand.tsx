import { cn } from "@/lib/ui";
export function Brand({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "flex items-center gap-1 font-display text-brand leading-[1.15] font-normal tracking-tight nav:gap-2",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="aspect-[48/44] w-7 bg-[url('/kit.svg')] bg-contain bg-center bg-no-repeat max-[361px]:hidden nav:w-[1.95em]"
      />
      WhoKnows
    </div>
  );
}
