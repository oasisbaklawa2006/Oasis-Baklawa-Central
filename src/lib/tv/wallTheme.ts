/** One look for every factory wall: charcoal shell, one panel colour, one status palette. */
export const WALL = {
  shell: "#0F1115",
  header: "#171C24",
  panel: "#171C24",
  line: "#2A3342",
  text: "#FFFFFF",
  muted: "#B9C2CF",
  brand: "#E3BC6A",
} as const;

/** `mark` is for dots, borders and text on charcoal; `fill` is for badges carrying white text. */
export const WALL_STATUS = {
  urgent: { label: "Late", mark: "#FF6470", fill: "#B72C37" },
  partial: { label: "Part ready", mark: "#F0A530", fill: "#8F5F0A" },
  ok: { label: "Ready", mark: "#2BC48A", fill: "#176B4A" },
  wait: { label: "Waiting", mark: "#7CC8FF", fill: "#2F6283" },
  idle: { label: "Idle", mark: "#B9C2CF", fill: "#3A4556" },
} as const;
