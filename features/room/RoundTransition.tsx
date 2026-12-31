"use client";

import { Icon } from "@/features/ui/Icon";
import { cn } from "@/lib/ui";

export function RoundTransition({ round, totalRounds }: { round: number; totalRounds: number }) {
  return (
    <div className="relative grid min-h-[360px] place-items-center overflow-hidden py-8 text-center compact:min-h-[320px] compact:py-4">
      <div className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden="true">
        <div className="size-[min(74vw,300px)] rounded-full border border-gold/15 motion-safe:animate-[spin_18s_linear_infinite]" />
        <div className="absolute size-[min(52vw,210px)] rounded-full border border-orchid/20 motion-safe:animate-[spin_12s_linear_infinite_reverse]" />
        <span className="absolute size-2 rounded-full bg-gold shadow-[0_0_24px_8px_#ffdf4966] motion-safe:animate-shine" />
      </div>
      <div className="relative grid justify-items-center gap-4 motion-safe:animate-enter">
        <div className="flex items-center gap-2 text-xs font-heavy tracking-[0.18em] text-lilac uppercase">
          <Icon name="bolt" size={15} />
          <span>Round transition</span>
        </div>
        <div className="flex items-end gap-3">
          <strong className="font-display text-[clamp(7rem,21vw,11rem)] leading-[.72] font-normal text-gold text-shadow-count">
            {round}
          </strong>
          <span className="pb-1 text-left text-sm font-heavy text-muted">
            of
            <br />
            {totalRounds}
          </span>
        </div>
        <div>
          <h2 className="text-[clamp(1.45rem,4vw,2rem)]">The room is moving on</h2>
          <p className={cn("mt-2 text-sm text-muted", "motion-safe:animate-enter")}>
            A new clue is coming up. Get your headphones ready.
          </p>
        </div>
        <div className="mt-1 flex items-center gap-2 text-xs font-bold text-gold">
          <span className="size-1.5 rounded-full bg-current" />
          <span>Next question incoming</span>
          <span className="size-1.5 rounded-full bg-current" />
        </div>
      </div>
    </div>
  );
}
