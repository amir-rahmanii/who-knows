import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from "react";

// Move surviving rows to their new positions after a departure or score change.
export function PlayerList(props: ComponentPropsWithoutRef<"ol">) {
  const ref = useRef<HTMLOListElement>(null);
  const previous = useRef(new Map<Element, number>());
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const next = new Map<Element, number>();
    for (const row of list.children) {
      const y = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
      next.set(row, y);
      const old = previous.current.get(row);
      if (old !== undefined && Math.abs(old - y) > 1) {
        row.animate([{ translate: `0 ${old - y}px` }, { translate: "0 0" }], { duration: 280, easing: "ease-out" });
      }
    }
    previous.current = next;
  });
  return <ol ref={ref} {...props} />;
}
