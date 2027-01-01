import type { ReactNode } from "react";
import { WALL } from "@/lib/tv/wallTheme";

export function WallHeader({ title, clock, middle, meta }: { title: string; clock: string; middle?: ReactNode; meta: ReactNode }) {
  return (
    <header className="flex h-[92px] shrink-0 items-center justify-between gap-6 px-[50px]" style={{ background: WALL.header }}>
      <div>
        <p className="text-[20px] font-semibold" style={{ color: WALL.brand }}>OASIS BAKLAWA</p>
        <h1 className="text-[38px] font-bold uppercase leading-tight" style={{ fontFamily: "inherit" }}>{title}</h1>
      </div>
      {middle}
      <div className="flex items-center gap-6">
        <div className="text-right text-[20px] font-medium leading-6" style={{ color: WALL.muted }}>{meta}</div>
        <p className="text-[40px] font-semibold tabular-nums">{clock}</p>
      </div>
    </header>
  );
}
