import { useMemo } from "react";

export interface Mark {
  id: number;
  /** "splat" melts on the page, "screen" slides down the glass, "word" floats up. */
  kind: "splat" | "screen" | "word";
  /** Page coordinates, or viewport coordinates for "screen". */
  x: number;
  y: number;
  size: number;
  text?: string;
}

/** An uneven blob with a few drops around it, different every time. */
function splatShape() {
  const lobes = 14;
  const points = Array.from({ length: lobes }, (_, i) => {
    const angle = ((i + (Math.random() - 0.5) * 0.7) / lobes) * Math.PI * 2;
    const reach = Math.random() < 0.3 ? 46 + Math.random() * 6 : 30 + Math.random() * 11;
    return [50 + Math.cos(angle) * reach, 50 + Math.sin(angle) * reach];
  });
  const middle = (a: number[], b: number[]) => `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`;
  const blob = points.map((point, i) => `Q${point[0].toFixed(1)} ${point[1].toFixed(1)} ${middle(point, points[(i + 1) % lobes])}`);
  const drops = Array.from({ length: 5 }, () => {
    const angle = Math.random() * Math.PI * 2;
    const reach = 50 + Math.random() * 12;
    return { x: 50 + Math.cos(angle) * reach, y: 50 + Math.sin(angle) * reach, r: 1.5 + Math.random() * 3 };
  });
  return { path: `M${middle(points[lobes - 1], points[0])} ${blob.join(" ")} Z`, drops };
}

function Splat({ mark, onDone }: { mark: Mark; onDone: (id: number) => void }) {
  const { path, drops } = useMemo(splatShape, []);
  const onScreen = mark.kind === "screen";
  return (
    <svg
      viewBox="0 0 100 100"
      onAnimationEnd={() => onDone(mark.id)}
      className={`${onScreen ? "fixed splat-screen" : "absolute splat-melt"} overflow-visible drop-shadow-[0_2px_3px_rgba(0,0,0,0.35)]`}
      style={{ left: mark.x - mark.size / 2, top: mark.y - mark.size / 2, width: mark.size, height: mark.size }}
    >
      <path d={path} fill="#eef4fd" />
      <path d={path} fill="#ffffff" transform="translate(12 9) scale(0.72)" />
      {drops.map((drop, i) => <circle key={i} cx={drop.x} cy={drop.y} r={drop.r} fill="#eef4fd" />)}
    </svg>
  );
}

/** Short-lived traces of snowballs. They sit in the page, so they scroll with it, and take no clicks. */
export default function Marks({ marks, onDone }: { marks: Mark[]; onDone: (id: number) => void }) {
  return (
    <div aria-hidden="true" data-winter className="pointer-events-none absolute left-0 top-0 z-30 h-0 w-0">
      {marks.map((mark) =>
        mark.kind === "word" ? (
          <span
            key={mark.id}
            onAnimationEnd={() => onDone(mark.id)}
            className="hit-word absolute whitespace-nowrap text-sm font-bold text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]"
            style={{ left: mark.x, top: mark.y }}
          >
            {mark.text}
          </span>
        ) : (
          <Splat key={mark.id} mark={mark} onDone={onDone} />
        )
      )}
    </div>
  );
}
