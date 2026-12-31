import { buttonClasses } from "@/features/ui/Button";
import Link from "next/link";
import { StatePanel } from "@/features/ui/StatePanel";
export default function NotFound() {
  return (
    <main className="grid min-h-svh place-items-center p-4">
      <StatePanel
        title="Page not found"
        action={
          <Link className={buttonClasses()} href="/">
            Back home
          </Link>
        }
      >
        Check the link or join a room with a code.
      </StatePanel>
    </main>
  );
}
