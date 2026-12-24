const PATHS = {
  ok: "M4 12l5 5L20 6",
  wait: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 7v5l3 2",
  alert: "M12 4v10M12 19v.5",
  blocked: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M6 6l12 12",
  pickup: "M12 4v11M7 10l5 5l5-5M5 20h14",
  cross: "M5 5l14 14M19 5L5 19",
  go: "M4 12h15M13 6l6 6l-6 6",
  sound: "M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6",
  mute: "M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6",
  back: "M15 5l-7 7l7 7",
  next: "M9 5l7 7l-7 7",
  pages: "M4 5h7v14H4zM13 5h7v14h-7z",
  list: "M5 6h14M5 12h14M5 18h9",
  box: "M4 8l8-4l8 4v8l-8 4l-8-4zM4 8l8 4l8-4M12 12v8",
} as const;
export type FloorIconName = keyof typeof PATHS;
const PATH_BY_NAME = new Map<string, string>(Object.entries(PATHS));

export function FloorIcon({ name, size = 18, weight = 3 }: { name: FloorIconName; size?: number; weight?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={weight}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d={PATH_BY_NAME.get(name)} />
    </svg>
  );
}
