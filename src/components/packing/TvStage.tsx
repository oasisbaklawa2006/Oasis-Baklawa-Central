import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

const STAGE = { width: 1920, height: 1080 };

/** A fixed 1920x1080 stage scaled to the screen, because Android TVs report many different sizes for the same panel. */
export function TvStage({ children, className = "", style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  const read = () => Math.min(window.innerWidth / STAGE.width, window.innerHeight / STAGE.height);
  const [scale, setScale] = useState(read);
  useEffect(() => {
    const update = () => { setScale(read()); };
    window.addEventListener("resize", update);
    return () => { window.removeEventListener("resize", update); };
  }, []);
  return (
    <div className="flex h-screen w-screen items-center justify-center overflow-hidden bg-black">
      <div className={`relative flex shrink-0 flex-col overflow-hidden ${className}`} style={{ ...STAGE, transform: `scale(${scale})`, fontFamily: "Inter, 'Segoe UI', sans-serif", ...style }}>{children}</div>
    </div>
  );
}
