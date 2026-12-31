"use client";
import { useLayoutEffect, useEffect, useRef, useState, type ReactNode } from "react";
import { Brand } from "./Brand";
import { Button } from "./Button";
import { Icon } from "./Icon";

export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement;
    dialog.showModal();
    dialog.querySelector("input")?.focus();
    return () => {
      dialog.close();
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="m-auto max-h-[92dvh] w-[min(440px,92vw)] rounded-panel bg-transparent text-inherit backdrop:bg-overlay backdrop:backdrop-blur-sm motion-safe:open:animate-enter"
      aria-labelledby="modal-heading"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section className="game-panel pb-8">
        <div className="mb-5 flex items-center justify-between gap-2.5">
          <h2 id="modal-heading">{title}</h2>
          <Button className="p-2.5" variant="quiet" aria-label="Close" onClick={close}>
            <Icon name="close" />
          </Button>
        </div>
        {children}
      </section>
    </dialog>
  );
}

export function Navigation({ children, help = false }: { children?: ReactNode; help?: boolean }) {
  const [guide, setGuide] = useState(false);
  const [full, setFull] = useState(false);
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const update = () => {
      setAvailable(document.fullscreenEnabled);
      setFull(!!document.fullscreenElement);
    };
    update();
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  return (
    <header className="relative z-10 mx-auto flex w-full items-center justify-between gap-1.5 px-[4%] py-[clamp(15px,3vw,32px)] short:px-[3%] short:py-2 max-[481px]:has-[output]:mb-2.5 compact:has-[output]:py-1.5">
      <Brand />
      <div className="flex items-center gap-1.5 nav:gap-2.5">
        {children}
        {help && (
          <Button variant="nav" onClick={() => setGuide(true)}>
            <Icon name="help" />
            How to play
          </Button>
        )}
        {available && (
          <Button
            variant="nav"
            className="px-2.5 nav:px-2.5"
            aria-label={full ? "Exit fullscreen" : "Enter fullscreen"}
            onClick={() =>
              void (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() =>
                setAvailable(false),
              )
            }
          >
            <Icon name={full ? "shrink" : "expand"} />
          </Button>
        )}
      </div>
      {guide && (
        <Modal close={() => setGuide(false)} title="How to play">
          <ol className="mb-6 space-y-4 pl-7 text-[0.94rem] text-muted list-decimal marker:font-black marker:text-gold [&_strong]:block [&_strong]:text-[1.06rem] [&_strong]:font-black [&_strong]:text-white">
            <li>
              <strong>Gather your crew</strong>Create a room and share the six-digit code with friends. You need 2–8
              players.
            </li>
            <li>
              <strong>Get ready</strong>Turn up your sound and tap “I’m ready”. The host starts once everyone is ready.
            </li>
            <li>
              <strong>Race the clock</strong>Pick one answer in 15 seconds. Your first choice locks in. Listen closely
              to music clues.
            </li>
            <li>
              <strong>Take the crown</strong>Faster correct answers earn more points. The highest score after 10 rounds
              wins. Ties share the crown.
            </li>
          </ol>
          <Button className="w-full" onClick={() => setGuide(false)}>
            Got it
          </Button>
        </Modal>
      )}
    </header>
  );
}
