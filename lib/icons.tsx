// Small inline icon set (24px grid, 1.75 stroke) so no icon dependency is needed.
import type { SVGProps } from "react";

const paths = {
  plus: "M12 5v14M5 12h14",
  camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  check: "M5 12.5l4.5 4.5L19 7.5",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  pencil: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  pause: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM10 9v6M14 9v6",
  circle: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  alert: "M12 4l9 16H3zM12 10v4M12 17h.01",
  x: "M6 6l12 12M18 6L6 18",
  chevron: "M9 6l6 6-6 6",
  back: "M15 6l-6 6 6 6",
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  history: "M4 12a8 8 0 1 0 2.3-5.6M4 5v4h4M12 8v4l3 2",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1.5-4 4.5-6 8-6s6.5 2 8 6",
  send: "M4 12l16-8-6 16-2.5-6.5z",
  upload: "M12 16V4M7 9l5-5 5 5M5 20h14",
  people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5M16 4.5a3.5 3.5 0 0 1 0 6.5M18 15c2 .7 3.2 2.3 3.8 5",
  pin: "M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  mic: "M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3zM5 11a7 7 0 0 0 14 0M12 18v3",
  inbox: "M4 13h4l2 3h4l2-3h4M4 13l2-8h12l2 8v6H4z",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  chat: "M4 5h16v11H9l-5 4z",
  flag: "M5 21V4M5 4h11l-2 4 2 4H5",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  // Phase icons (fixed set, picked by the owner for each site phase)
  foundation: "M3 20h18M5 20v-4h14v4M8 16v-4h8v4M10 12V8h4v4",
  structure: "M5 21V9M19 21V9M5 9l7-5 7 5M5 15h14M9 21v-6M15 21v-6",
  electrical: "M13 3L5 14h6l-1 7 8-11h-6z",
  plumbing: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z",
  roof: "M2 13l10-8 10 8M6 11v9h12v-9",
  wall: "M3 5h18v14H3zM3 10h18M3 15h18M9 5v5M15 10v5M9 15v4",
  floor: "M3 8l9-4 9 4-9 4zM3 12l9 4 9-4M3 16l9 4 9-4",
  paint: "M5 4h12v5H5zM17 6.5h3v4h-8v3M12 13.5v7",
  demolish: "M14 5l5 5M4 20l9-9M11 7l6-3 3 3-3 6z",
  build: "M4 18h16v2H4zM6 18a6 6 0 0 1 12 0M12 8v4",
  wifiOff: "M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 12.5a10 10 0 0 1 4.2-2.4M19 12.5a10 10 0 0 0-3-2M12 20h.01",
} as const;

export type IconName = keyof typeof paths;

const phaseIcons = new Set(["foundation","structure","electrical","plumbing","roof","wall","floor","paint","demolish","build"]);
export const phaseIcon = (name: string | null | undefined): IconName =>
  (name && phaseIcons.has(name) ? name : "build") as IconName;

export function Icon({ name, size = 20, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...rest}>
      <path d={paths[name]} />
    </svg>
  );
}

// App mark: navy rounded square, mint site frame, one tangerine record dot.
export function Mark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <rect width="48" height="48" rx="12" fill="#172B4D" />
      <path d="M13 31V17l11-6 11 6v14" fill="none" stroke="#72DEC2" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" />
      <path d="M13 31h22" stroke="#72DEC2" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="33.5" cy="34.5" r="4.5" fill="#FFAA70" stroke="#172B4D" strokeWidth="2" />
    </svg>
  );
}
