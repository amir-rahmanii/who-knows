import { Brand } from "./Brand";
import type { ReactNode } from "react";
export function StatePanel({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section
      className="game-panel m-auto grid w-full max-w-[500px] gap-5 text-center motion-safe:animate-enter"
      aria-labelledby="state-panel-title"
    >
      <Brand className="justify-center text-gold" />
      <h1 id="state-panel-title">{title}</h1>
      <div className="text-muted">{children}</div>
      {action}
    </section>
  );
}
export function LoadingRoom() {
  return (
    <StatePanel title="Loading room…">
      <div role="status" className="h-2.5 rounded-full bg-shimmer bg-size-[250%_100%] motion-safe:animate-load" />
    </StatePanel>
  );
}
