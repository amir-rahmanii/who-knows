import type { ReactNode } from "react";

export function StatePanel({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section
      aria-labelledby="state-panel-title"
      className="rounded-xl border border-black/10 bg-white p-6 text-center shadow-sm"
    >
      <h2 className="text-lg font-semibold" id="state-panel-title">
        {title}
      </h2>
      <div className="mt-2 text-sm text-zinc-600">{children}</div>
      {action && <div className="mt-5">{action}</div>}
    </section>
  );
}
