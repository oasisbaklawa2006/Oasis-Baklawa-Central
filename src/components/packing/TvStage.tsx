import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

const STAGE = { width: 1920, height: 1080 };
const fit = (width: number) => Math.min(width / STAGE.width, window.innerHeight / STAGE.height);

/** A fixed 1920x1080 stage scaled to the screen, because Android TVs report many different sizes for the same panel. */
export function TvStage({ children, className = "", style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(() => fit(window.innerWidth));
  useEffect(() => {
    // Inside the admin layout the sidebar takes part of the width, so the frame is measured and not the window.
    const update = () => { setScale(fit(frame.current?.clientWidth || window.innerWidth)); };
    update();
    const observer = new ResizeObserver(update);
    if (frame.current) observer.observe(frame.current);
    window.addEventListener("resize", update);
    return () => { observer.disconnect(); window.removeEventListener("resize", update); };
  }, []);
  return (
    <div ref={frame} className="flex h-screen w-full items-center justify-center overflow-hidden bg-black">
      <div className={`relative flex shrink-0 flex-col overflow-hidden ${className}`} style={{ ...STAGE, transform: `scale(${scale})`, fontFamily: "Inter, 'Segoe UI', sans-serif", ...style }}>{children}</div>
    </div>
  );
}
