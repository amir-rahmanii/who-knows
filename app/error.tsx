"use client";
import Link from "next/link";
import { Button, buttonClasses } from "@/features/ui/Button";
import { StatePanel } from "@/features/ui/StatePanel";

export default function GameError({ retry }: { retry: () => void }) {
  return (
    <main className="grid min-h-svh place-items-center p-4">
      <StatePanel
        title="Something went wrong"
        action={
          <div className="flex flex-wrap justify-center gap-4">
            <Button onClick={retry}>Try again</Button>
            <Link href="/" className={buttonClasses("quiet")}>
              Back home
            </Link>
          </div>
        }
      >
        Try loading the game again.
      </StatePanel>
    </main>
  );
}
