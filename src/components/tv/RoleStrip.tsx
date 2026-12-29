import type { RoleLine } from "@/lib/tv/roleActions";

const THEME = {
  dark: { box: "#1B2429", role: "#FFE08A", detail: "#C5D1D6", text: "#FFFFFF", idle: "#8FA1A9" },
  light: { box: "#FFFFFF", role: "#7A5200", detail: "#4C443E", text: "#2D2420", idle: "#6F655E" },
};

/** The strip at the top of a wall: each person finds their own next action without reading the whole board. */
export function RoleStrip({ lines, light, className = "" }: { lines: RoleLine[]; light?: boolean; className?: string }) {
  const theme = light ? THEME.light : THEME.dark;
  return (
    <div className={`flex shrink-0 gap-3 ${className}`}>
      {lines.map((line) => (
        <section key={line.role} aria-label={line.role} className="h-[76px] min-w-0 flex-1 rounded-md px-4 py-1.5" style={{ background: theme.box }}>
          <div className="flex items-baseline justify-between gap-3 text-[17px] font-semibold leading-6">
            <h2 className="whitespace-nowrap uppercase" style={{ color: theme.role, fontFamily: "inherit" }}>{line.role}</h2>
            <span className="truncate font-medium" style={{ color: theme.detail }}>{line.detail}</span>
          </div>
          <div className="truncate text-[30px] font-semibold leading-[38px]" style={{ color: line.busy ? theme.text : theme.idle }}>{line.text}</div>
        </section>
      ))}
    </div>
  );
}
