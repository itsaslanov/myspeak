import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { carve, regrow, snowCapPath } from "../../lib/winter";
import type { Carved } from "../../lib/winter";
import { useWidth } from "./useWidth";
import { useWinter } from "./WinterScene";

/** `.glass-card` corner radius, and its 1px border that the snow sits on. */
const CARD_RADIUS = 20;
/** Where a ball counts as rolling through the snow. Little above it: the snowmen's line is close. */
const ROLL_ABOVE = 9;
const ROLL_BELOW = 20;
const REGROW_MS = 150;

/**
 * Snow resting on a card's top edge. It is part of the card, so it moves with
 * it when the page scrolls. Press and drag to roll a snowball out of it: the
 * snow thins where the ball went and slowly settles back.
 */
export default function SnowCap({ seed, className = "" }: { seed: string; className?: string }) {
  const winter = useWinter();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [carved, setCarved] = useState<Carved>([]);
  const rollingRef = useRef(false);
  const path = useMemo(() => (width ? snowCapPath(seed, width, CARD_RADIUS, carved) : ""), [seed, width, carved]);
  const gradientId = `snow-${seed.replace(/\W/g, "")}`;
  const isCarved = carved.length > 0;

  useEffect(() => {
    if (!isCarved) return;
    const timer = window.setInterval(() => {
      if (!rollingRef.current) setCarved((prev) => regrow(prev, 0.02));
    }, REGROW_MS);
    return () => window.clearInterval(timer);
  }, [isCarved]);

  function roll(e: React.PointerEvent) {
    const box = ref.current!.getBoundingClientRect();
    const overSnow =
      e.clientY > box.top - ROLL_ABOVE && e.clientY < box.top + ROLL_BELOW && e.clientX > box.left - 6 && e.clientX < box.right + 6;
    if (overSnow) setCarved((prev) => carve(prev, (e.clientX - box.left) / box.width));
    return overSnow;
  }

  function handleDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    rollingRef.current = true;
    winter!.startBall(e.clientX, e.clientY);
    roll(e);
  }

  function handleUp(cancelled: boolean) {
    if (!rollingRef.current) return;
    rollingRef.current = false;
    winter!.dropBall(cancelled);
  }

  return (
    <div ref={ref} data-winter aria-hidden="true" className={`pointer-events-none absolute -inset-x-px -top-px h-0 ${className}`}>
      {winter && path && (
        <svg key={winter.nudges} width={width} height="1" className={`block overflow-visible ${winter.nudges ? "snow-nudge" : ""}`}>
          <defs>
            <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1="0" y1="-8" x2="0" y2="5">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="1" stopColor="#b9cbe6" />
            </linearGradient>
          </defs>
          <path d={path} fill={`url(#${gradientId})`} />
        </svg>
      )}
      {/* A taller invisible strip, so a finger can grab the snow. It stays above the card's
          content, and is HTML because browsers ignore touch-action on shapes inside an SVG. */}
      {winter && (
        <div
          className="pointer-events-auto absolute inset-x-2.5 -top-[13px] h-[25px] cursor-grab touch-none active:cursor-grabbing"
          onPointerDown={handleDown}
          onPointerMove={(e) => rollingRef.current && winter.moveBall(e.clientX, e.clientY, roll(e))}
          onPointerUp={() => handleUp(false)}
          onPointerCancel={() => handleUp(true)}
        />
      )}
    </div>
  );
}
