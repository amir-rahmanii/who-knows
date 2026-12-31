const paths = {
  plus: "M12 4v16M4 12h16",
  join: "M14 3h5q2 0 2 2v14q0 2-2 2h-5M2 12h13m-5-5 5 5-5 5",
  expand: "M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  shrink: "M9 4v5H4m16 0h-5V4m0 16v-5h5M4 15h5v5",
  close: "m6 6 12 12M18 6 6 18",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4 3q-1 .4-1 2m0 3v.1",
  players: "M15 21v-2a6 5 0 0 0-13 0v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0m4-3q6 3 0 6m2 5q4 1 4 6",
  bolt: "M14 2 4 14h7l-1 8 10-12h-7z",
  copy: "M9 9h12v12H9zM5 15H3V3h12v2",
  check: "m4 12 5 5L20 6",
  crown: "m2 6 5 4 5-7 5 7 5-4-3 12H5zM6 21h12",
  headphones: "M3 14v-2a9 9 0 0 1 18 0v2M3 13h4v8H5a2 2 0 0 1-2-2zM21 13h-4v8h2a2 2 0 0 0 2-2z",
  play: "M6 3v18l15-9z",
  clock: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2",
};
export function Icon({ name, size = 21 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      className="flex-none"
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
