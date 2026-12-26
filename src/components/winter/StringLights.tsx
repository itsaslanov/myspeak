import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { bulbPositions, glowCycle, wirePath } from "../../lib/winter";
import { bulbColor } from "./bulbs";
import { useWidth } from "./useWidth";
import { useWinter } from "./WinterScene";

const RETURN_MS = 420;

interface Drag {
  bulb: number;
  startX: number;
  startY: number;
}

/**
 * Lights under the header. One soft glow travels along the string, bulb by
 * bulb. Any bulb can be dragged onto a finished snowman; dropped anywhere else, it
 * goes back to its place.
 */
export default function StringLights() {
  const winter = useWinter();
  const [ref, width] = useWidth<HTMLDivElement>();
  const bulbs = useMemo(() => (width ? bulbPositions(width) : []), [width]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [returning, setReturning] = useState<number | null>(null);
  const heldRef = useRef<HTMLElement | null>(null);

  // A snowball sets its bulb swinging, and the swing runs out along the wire.
  const hit = winter?.bulbHit;
  useEffect(() => {
    if (!hit) return;
    ref.current?.querySelectorAll<HTMLElement>("[data-bulb]").forEach((element) => {
      const distance = Math.abs(Number(element.dataset.bulb) - hit.bulb);
      const swing = 38 / (1 + distance * 0.9);
      if (swing < 4) return;
      element.firstElementChild?.animate(
        [0, swing, -swing * 0.7, swing * 0.45, -swing * 0.2, 0].map((angle) => ({ transform: `rotate(${angle}deg)` })),
        { duration: 1500, delay: distance * 70, easing: "ease-in-out" }
      );
    });
  }, [hit, ref]);
  const [glowing, setGlowing] = useState<number | null>(null);
  useEffect(() => {
    if (!hit) return;
    setGlowing(hit.bulb);
    const timer = window.setTimeout(() => setGlowing(null), 1500);
    return () => window.clearTimeout(timer);
  }, [hit]);

  if (!winter) return null;
  const cycle = glowCycle(bulbs.length);
  const worn = new Set(winter.snowmen.flatMap((man) => man.lights));

  function handleDown(e: React.PointerEvent<HTMLElement>, bulb: number) {
    if (e.button !== 0 || drag) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    heldRef.current = e.currentTarget;
    setReturning(null);
    setDrag({ bulb, startX: e.clientX, startY: e.clientY });
    winter!.setHoldingBulb(true);
  }

  function handleMove(e: React.PointerEvent<HTMLElement>) {
    if (!drag || !heldRef.current) return;
    heldRef.current.style.transform = `translate(${e.clientX - drag.startX}px, ${e.clientY - drag.startY}px) scale(1.35)`;
  }

  function handleUp(e: React.PointerEvent<HTMLElement>, cancelled = false) {
    if (!drag || !heldRef.current) return;
    const snowman = cancelled ? null : winter!.groundRef.current?.snowmanAt(e.clientX, e.clientY) ?? null;
    heldRef.current.style.transform = "";
    heldRef.current = null;
    winter!.setHoldingBulb(false);
    setDrag(null);
    if (snowman !== null) {
      winter!.addLight(snowman, drag.bulb);
      winter!.puff(e.clientX, e.clientY);
    } else {
      setReturning(drag.bulb);
      window.setTimeout(() => setReturning(null), RETURN_MS);
    }
  }

  return (
    <div ref={ref} data-winter aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-full mt-2.5 h-8 select-none ${drag || returning !== null ? "z-40" : "z-20"}`}>
      <svg width={width} height="16" className="absolute inset-0 overflow-visible" fill="none">
        <path d={wirePath(width || 1)} stroke="#39424f" strokeWidth="1.6" />
      </svg>
      {bulbs.map(({ x, y }, i) => {
        const held = drag?.bulb === i;
        const gone = worn.has(i);
        return (
          <span key={i} className="absolute" style={{ left: x, top: y }}>
            {/* The socket stays on the wire even when its bulb is away. */}
            <span className="absolute -left-[3px] -top-px h-[5px] w-[6px] rounded-[1.5px] bg-[#4a5463]" />
            {!gone && (
              <span
                data-bulb={i}
                onPointerDown={(e) => handleDown(e, i)}
                onPointerMove={handleMove}
                onPointerUp={handleUp}
                onPointerCancel={(e) => handleUp(e, true)}
                className={`pointer-events-auto absolute -left-4 -top-1 flex h-8 w-8 touch-none justify-center pt-2 ${held ? "z-10 cursor-grabbing" : "cursor-grab"}`}
                style={{ transition: returning === i ? `transform ${RETURN_MS}ms cubic-bezier(0.34, 1.4, 0.64, 1)` : undefined }}
              >
                <Bulb color={bulbColor(i)} cycle={cycle} delay={(i / bulbs.length) * cycle} lit={held || glowing === i} />
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}

/** A bulb whose light fades up and down once per cycle. `lit` keeps it on. */
function Bulb({ color, cycle, delay, lit }: { color: string; cycle: number; delay: number; lit: boolean }) {
  return (
    <span className="relative block h-[13px] w-[9px] origin-[50%_-3px]">
      <span className="absolute inset-0 rounded-[50%_50%_50%_50%/42%_42%_58%_58%] opacity-45" style={{ background: color }} />
      <span
        className={lit ? "absolute inset-0" : "bulb-glow absolute inset-0"}
        style={lit ? undefined : { animationDuration: `${cycle}s`, animationDelay: `${delay - cycle}s` }}
      >
        <span className="absolute left-1/2 top-1/2 h-11 w-11 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: `radial-gradient(circle, ${color}80, ${color}2e 40%, transparent 70%)` }} />
        <span className="absolute inset-0 rounded-[50%_50%_50%_50%/42%_42%_58%_58%]" style={{ background: `radial-gradient(circle at 38% 30%, #ffffffd9, ${color} 48%)` }} />
      </span>
    </span>
  );
}
