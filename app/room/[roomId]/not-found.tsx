import { buttonClasses } from "@/features/ui/Button";
import Link from "next/link";
import { StatePanel } from "@/features/ui/StatePanel";
export default function RoomNotFound() {
  return (
    <main className="grid min-h-svh place-items-center p-4">
      <StatePanel
        title="Room not found"
        action={
          <Link className={buttonClasses()} href="/">
            Back home
          </Link>
        }
      >
        Check the room link or ask the host for a new code.
      </StatePanel>
    </main>
  );
}
