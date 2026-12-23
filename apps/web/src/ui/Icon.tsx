/** Hand-drawn line icons, written as elements: no icon package and nothing injected as markup. */
const PATHS = {
  select: <path d="M5 3l14 7.5-6 1.5-3 6z" />,
  hand: (
    <path d="M8 13V5.5a1.5 1.5 0 013 0V11m0-6.5a1.5 1.5 0 013 0V11m0-5a1.5 1.5 0 013 0v7c0 4.4-2.7 7-6.5 7-2.600 0-4-1.2-5.500-3.500L3.6 13.4a1.600 1.600 0 012.600-1.800L8 13.500" />
  ),
  rect: <rect x="4" y="6" width="16" height="12" rx="2" />,
  ellipse: <circle cx="12" cy="12" r="8" />,
  arrow: <path d="M5 19L19 5M10 5h9v9" />,
  line: <path d="M5 19L19 5" />,
  text: <path d="M5 7V5h14v2M12 5v14m-3 0h6" />,
  sticky: <path d="M5 5h14v9l-5 5H5zM14 19v-5h5" />,
  draw: <path d="M4 20l1-4L16 5a2.100 2.100 0 013 3L8 19zM14 7l3 3" />,
  undo: <path d="M9 7L4 12l5 5M4 12h10a6 6 0 016 6" />,
  redo: <path d="M15 7l5 5-5 5M20 12H10a6 6 0 00-6 6" />,
  duplicate: <path d="M9 9h11v11H9zM5 15H4V4h11v1" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />,
  group: <path d="M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4M8 8h6v6H8zM14 11h2v5h-5v-2" />,
  ungroup: <path d="M4 4h8v8H4zM12 12h8v8h-8z" />,
  front: <path d="M12 3l9 5-9 5-9-5zM3 14l9 5 9-5" />,
  back: <path d="M12 21l-9-5 9-5 9 5zM3 10l9-5 9 5" />,
  download: <path d="M12 4v11m-5-5l5 5 5-5M5 20h14" />,
  history: <path d="M4 12a8 8 0 108-8 8.500 8.500 0 00-6 2.600L4 9M4 4v5h5M12 8v4.500l3 2" />,
  share: (
    <path d="M16 8a3 3 0 100-6 3 3 0 000 6zM6 15a3 3 0 100-6 3 3 0 000 6zM16 22a3 3 0 100-6 3 3 0 000 6zM8.600 10.500l4.800-4M8.600 13.500l4.800 4" />
  ),
  chevronLeft: <path d="M15 5l-7 7 7 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  logout: <path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />,
  none: <path d="M5 19L19 5" />,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="8" fill="#4f46e5" />
      <path
        d="M8 21c4-9 7-11 8-6s4 4 8-4"
        fill="none"
        stroke="#fff"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
