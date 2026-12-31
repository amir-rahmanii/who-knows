import { cn } from "@/lib/ui";
const colors = ["bg-avatar-purple", "bg-avatar-yellow", "bg-avatar-blue", "bg-avatar-pink", "bg-avatar-green"];
export function Avatar({ name, small = false }: { name: string; small?: boolean }) {
  const hue = Array.from(name).reduce((sum, c) => sum + c.charCodeAt(0), 0) % colors.length;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid flex-none place-items-center rounded-full font-display font-normal text-panel shadow-avatar",
        small ? "size-8.5 text-base" : "size-10.5 text-xl",
        colors[hue],
      )}
    >
      {Array.from(name)[0]?.toUpperCase()}
    </span>
  );
}
