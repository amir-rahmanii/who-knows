"use client";
import { useState } from "react";
import { CreateRoomForm } from "@/features/home/CreateRoomForm";
import { JoinRoomForm } from "@/features/home/JoinRoomForm";
import { Modal, Navigation } from "@/features/ui/Navigation";
import { Button } from "@/features/ui/Button";
import { Icon } from "@/features/ui/Icon";

const action =
  "min-h-action gap-3 rounded-action text-action tracking-tight tall:min-h-[clamp(52px,7svh,70px)] short:min-h-11 short:p-2 short:text-[17px] [&_svg]:stroke-3";
export default function Home() {
  const [mode, setMode] = useState<"Create" | "Join" | null>(null);
  return (
    <main className="relative isolate flex min-h-svh flex-col overflow-hidden bg-night">
      <div
        className="absolute inset-0 -z-10 bg-scene bg-cover bg-position-[54%_37%] square-screen:bg-position-[63%_center] tall:h-[58svh] tall:min-h-[325px] tall:bg-tall tall:bg-position-[79%_50%] ultrawide:bg-size-[100%_100%,auto_115%] ultrawide:bg-right ultrawide:bg-no-repeat ultrawide:mask-[linear-gradient(90deg,transparent_calc(100%-204vh),black_calc(100%-162vh))] *:absolute *:text-xl motion-safe:*:animate-shine"
        aria-hidden="true"
      >
        <span className="top-[24%] left-[44%]">✦</span>
        <span className="top-[46%] left-[7%] [animation-delay:-2s]">✦</span>
        <span className="top-[32%] left-[86%] [animation-delay:-1s]">✦</span>
      </div>
      <Navigation help />
      <div className="my-auto ml-[max(6vw,calc(28vw-min(21vw,31svh,325px)))] w-[min(42vw,62svh,650px)] pt-4 pb-[7vh] text-center motion-safe:animate-page square-screen:ml-[3vw] tall:mx-auto tall:mt-[max(215px,calc(43svh-76px))] tall:w-[min(91%,46svh,480px)] tall:pt-0 tall:pb-8 short:ml-[6vw] short:w-[42vw] short:pt-0 short:pb-4">
        <h1
          aria-label="WhoKnows?"
          className="relative -rotate-6 -skew-x-7 text-logo leading-[0.83] tracking-[-0.055em] [-webkit-text-stroke:0.08em_var(--color-logo-ink)] [paint-order:stroke_fill] drop-shadow-logo tall:text-[min(20vw,10svh,105px)] short:text-[11vh]"
        >
          <span className="block text-shadow-logo-top">WHO</span>
          <span className="block text-gold text-shadow-logo-bottom">KNOWS?</span>
          <svg
            className="absolute inset-x-0 -top-[9%] w-full overflow-visible"
            aria-hidden="true"
            viewBox="0 0 500 210"
          >
            <path className="fill-gold" d="M382 60l43-29 8 19zm-12-13 18-42 19 10zm16 27 41-4-1 14z" />
            <path fill="white" d="m75 34 6 19 15 6-15 5-6 20-6-20-15-5 15-6zm26-28 3 11 10 4-10 3-3 11-4-11-9-3 9-4z" />
          </svg>
        </h1>
        <p className="mt-[7%] mb-[6%] text-tagline font-emphasis tracking-tight text-shadow-scene tall:text-[clamp(16px,4.6vw,22px)] short:mt-[5%] short:mb-[3%] short:text-base">
          The anime &amp; TV series quiz
        </p>
        <div className="mx-auto grid w-[74%] max-w-[400px] gap-[clamp(18px,2.7vh,25px)] square-screen:w-[90%] tall:w-[90%] short:w-[92%] short:gap-3.5">
          <Button className={action} onClick={() => setMode("Create")}>
            <Icon name="plus" size={26} />
            Create room
          </Button>
          <Button className={action} variant="purple" onClick={() => setMode("Join")}>
            <Icon name="join" size={25} />
            Join room
          </Button>
        </div>
        <div className="mt-[clamp(26px,4vh,40px)] flex items-center justify-center gap-4.5 font-emphasis text-shadow-scene tall:gap-3 tall:text-sm short:mt-5 short:gap-2 short:text-[13px] [&_span]:flex [&_span]:items-center [&_span]:gap-2 [&_svg]:text-gold [&_svg]:drop-shadow-sm">
          <span>
            <Icon name="players" />
            2–8 players
          </span>
          <i className="size-1.25 rounded-full bg-white/60" />
          <span>
            <Icon name="bolt" />
            10 rounds
          </span>
        </div>
      </div>
      {mode && (
        <Modal title={mode + " room"} close={() => setMode(null)}>
          {mode === "Create" ? (
            <CreateRoomForm onEnter={() => setMode(null)} />
          ) : (
            <JoinRoomForm onEnter={() => setMode(null)} />
          )}
        </Modal>
      )}
    </main>
  );
}
