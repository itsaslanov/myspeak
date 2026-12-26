import type { ReactNode, RefObject } from "react";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { flick, hitWord, loadSnowmen, saveSnowmen, snowmenReducer } from "../../lib/winter";
import type { Sample, Snowman } from "../../lib/winter";
import Marks from "./Marks";
import type { Mark } from "./Marks";
import Snowfall from "./Snowfall";
import type { SnowfallHandle } from "./Snowfall";
import { ballRadius } from "./snowmanShape";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
/** Rolling this far over snow takes a ball from a handful to its full size. */
const FULL_ROLL_PX = 190;
const HANDFUL = 0.1;
/** Let go faster than this (px per second) and the ball is thrown. Over the line it takes more. */
const THROW_SPEED = 600;
const THROW_SPEED_OVER_LINE = 1250;
/** Hits this close together count as a streak. */
const STREAK_MS = 5000;
const THREW_KEY = "myspeak:threw-snow";

/** What the snowmen's line offers to things being dragged over it. */
export interface GroundHandle {
  /** Puts a rolled ball down here. False when this is no place for it. */
  drop: (x: number, y: number, size: number) => boolean;
  accepts: (x: number, y: number) => boolean;
  /** Shows where a carried ball would land; null hides it. */
  preview: (point: { x: number; y: number } | null) => void;
  /** Id of the finished snowman here that can still take a light. */
  snowmanAt: (x: number, y: number) => number | null;
}

interface Winter {
  snowmen: Snowman[];
  groundRef: RefObject<GroundHandle | null>;
  startBall: (x: number, y: number) => void;
  /** Moves the ball in hand; over snow it rolls and grows. */
  moveBall: (x: number, y: number, overSnow: boolean) => void;
  dropBall: (cancelled?: boolean) => void;
  puff: (x: number, y: number, count?: number) => void;
  startSnowman: (size: number, x: number) => void;
  stackBall: (id: number, size: number) => void;
  addLight: (id: number, bulb: number) => void;
  clearSnowmen: () => void;
  holdingBulb: boolean;
  setHoldingBulb: (holding: boolean) => void;
  /** Goes up whenever the card snow should draw attention to itself. */
  nudges: number;
  nudgeSnow: () => void;
  /** The last bulb and snowman hit by a snowball; `n` tells repeated hits apart. */
  bulbHit: { bulb: number; n: number } | null;
  struck: { id: number; n: number } | null;
  /** The snowman winding up to throw one back. */
  throwing: number | null;
  hasThrown: boolean;
}

const WinterContext = createContext<Winter | null>(null);

/** Null outside the season: every winter piece then renders nothing. */
export const useWinter = () => useContext(WinterContext);

/** Clicks on these are for the page, not for the snow. */
const NOT_SNOW = "a, button, input, form, label, .glass-card, .fixed, [data-winter]";

export default function WinterScene({ active, children }: { active: boolean; children: ReactNode }) {
  const [snowmen, dispatch] = useReducer(snowmenReducer, undefined, loadSnowmen);
  const [holdingBulb, setHoldingBulb] = useState(false);
  const [carrying, setCarrying] = useState(false);
  const [nudges, setNudges] = useState(0);
  const [bulbHit, setBulbHit] = useState<Winter["bulbHit"]>(null);
  const [struck, setStruck] = useState<Winter["struck"]>(null);
  const [throwing, setThrowing] = useState<number | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [hasThrown, setHasThrown] = useState(() => {
    try { return localStorage.getItem(THREW_KEY) === "1"; } catch { return true; }
  });
  const samplesRef = useRef<Sample[]>([]);
  const snowmenRef = useRef(snowmen);
  const streakRef = useRef({ count: 0, time: 0 });
  const nextMarkRef = useRef(1);
  const timersRef = useRef<number[]>([]);
  const [calm, setCalm] = useState(() => window.matchMedia(REDUCED_MOTION).matches);
  const groundRef = useRef<GroundHandle | null>(null);
  const snowfallRef = useRef<SnowfallHandle>(null);
  const ballElementRef = useRef<HTMLDivElement>(null);
  const ballRef = useRef<{ x: number; y: number; size: number; turn: number } | null>(null);

  useEffect(() => {
    const query = window.matchMedia(REDUCED_MOTION);
    const update = () => setCalm(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    snowmenRef.current = snowmen;
    if (active) saveSnowmen(snowmen);
  }, [active, snowmen]);

  const puff = useCallback((x: number, y: number, count?: number) => snowfallRef.current?.burst(x, y, count), []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, []);

  const addMark = useCallback((mark: Omit<Mark, "id">) => {
    // A handful at most, however fast somebody throws.
    setMarks((prev) => [...prev.slice(-11), { ...mark, id: nextMarkRef.current++ }]);
  }, []);
  const removeMark = useCallback((id: number) => setMarks((prev) => prev.filter((mark) => mark.id !== id)), []);

  const scoreHit = useCallback((x: number, y: number) => {
    const now = performance.now();
    const streak = streakRef.current;
    streak.count = now - streak.time < STREAK_MS ? streak.count + 1 : 1;
    streak.time = now;
    addMark({ kind: "word", x: x + window.scrollX, y: y + window.scrollY, size: 0, text: hitWord(streak.count) });
  }, [addMark]);

  /** Hit snowmen get one back at you; in a couple, the partner does it. */
  const throwBack = useCallback((id: number, target: { x: number; y: number }) => {
    if (timersRef.current.length > 0) return;
    const victim = snowmenRef.current.find((man) => man.id === id);
    if (!victim || victim.balls.length < 3) return;
    const thrower = victim.partner ?? id;
    const later = (run: () => void, ms: number) => timersRef.current.push(window.setTimeout(run, ms));
    later(() => setThrowing(thrower), 550);
    later(() => {
      const box = document.querySelector(`[data-snowman="${thrower}"]`)?.getBoundingClientRect();
      if (!box) return;
      const to = {
        x: Math.min(Math.max(target.x, 70), window.innerWidth - 70),
        y: Math.min(Math.max(target.y, 110), window.innerHeight - 110),
      };
      snowfallRef.current?.throwAtScreen({ x: box.left + box.width / 2, y: box.top + 14 }, to, () =>
        addMark({ kind: "screen", ...to, size: 104 })
      );
    }, 800);
    later(() => {
      setThrowing(null);
      timersRef.current.length = 0;
    }, 1300);
  }, [addMark]);

  const throwBall = useCallback((ball: { x: number; y: number; size: number }, speed: { x: number; y: number }) => {
    const radius = ballRadius(ball.size);
    const start = { x: ball.x, y: ball.y };
    const targets = Array.from(document.querySelectorAll<HTMLElement>("[data-bulb], [data-snowman]"), (element) => ({
      element,
      box: element.getBoundingClientRect(),
    }));
    snowfallRef.current?.throwBall({
      x: ball.x, y: ball.y, vx: speed.x, vy: speed.y, radius,
      hits(x, y) {
        const reach = Math.min(radius, 9);
        const target = targets.find(({ box }) =>
          x > box.left - reach && x < box.right + reach && y > box.top - reach && y < box.bottom + reach &&
          // Not the snowman the ball was thrown from.
          !(start.x > box.left - radius && start.x < box.right + radius && start.y > box.top - radius && start.y < box.bottom + radius)
        );
        if (!target) return false;
        const { bulb, snowman } = target.element.dataset;
        if (snowman !== undefined) {
          setStruck((prev) => ({ id: Number(snowman), n: (prev?.n ?? 0) + 1 }));
          throwBack(Number(snowman), start);
        } else {
          setBulbHit((prev) => ({ bulb: Number(bulb), n: (prev?.n ?? 0) + 1 }));
        }
        // Above a snowman, below a bulb: never on top of what was hit.
        const { box } = target;
        scoreHit(box.left + box.width / 2, snowman !== undefined ? box.top - 20 : box.bottom + 2);
        return true;
      },
      onLand: (x, y) => addMark({ kind: "splat", x: x + window.scrollX, y: y + window.scrollY, size: 26 + radius * 2.2 }),
    });
    setHasThrown(true);
    try { localStorage.setItem(THREW_KEY, "1"); } catch {}
  }, [addMark, scoreHit, throwBack]);

  /** The ball follows the finger directly, without going through React. */
  const paintBall = useCallback(() => {
    const ball = ballRef.current;
    const element = ballElementRef.current;
    if (!ball || !element) return;
    const size = ballRadius(ball.size) * 2;
    element.style.width = element.style.height = `${size}px`;
    element.style.transform = `translate(${ball.x - size / 2}px, ${ball.y - size / 2}px)`;
    (element.firstElementChild as HTMLElement).style.transform = `rotate(${ball.turn}deg)`;
  }, []);

  useLayoutEffect(() => {
    if (carrying) paintBall();
  }, [carrying, paintBall]);

  const startBall = useCallback((x: number, y: number) => {
    ballRef.current = { x, y, size: HANDFUL, turn: 0 };
    samplesRef.current = [];
    setCarrying(true);
  }, []);

  const moveBall = useCallback((x: number, y: number, overSnow: boolean) => {
    const ball = ballRef.current;
    if (!ball) return;
    if (overSnow) ball.size = Math.min(1, ball.size + Math.hypot(x - ball.x, y - ball.y) / FULL_ROLL_PX);
    // Turns as far as a ball of this size really would.
    ball.turn += ((x - ball.x) / ballRadius(ball.size)) * (180 / Math.PI);
    ball.x = x;
    ball.y = y;
    samplesRef.current = [...samplesRef.current.slice(-19), { x, y, time: performance.now() }];
    paintBall();
    groundRef.current?.preview({ x, y });
  }, [paintBall]);

  const dropBall = useCallback((cancelled = false) => {
    const ball = ballRef.current;
    if (!ball) return;
    ballRef.current = null;
    setCarrying(false);
    groundRef.current?.preview(null);

    const speed = flick(samplesRef.current, performance.now());
    const needed = groundRef.current?.accepts(ball.x, ball.y) ? THROW_SPEED_OVER_LINE : THROW_SPEED;
    if (!cancelled && snowfallRef.current && speed.speed > needed) {
      throwBall(ball, speed);
      return;
    }
    const landed = !cancelled && groundRef.current?.drop(ball.x, ball.y, ball.size);
    puff(ball.x, ball.y + ballRadius(ball.size) * 0.6, landed ? 8 : 10 + Math.round(ball.size * 20));
  }, [puff, throwBall]);

  // Touching the falling snow just scatters it.
  useEffect(() => {
    if (!active) return;
    function handleClick(e: MouseEvent) {
      const target = e.target as Element | null;
      if (e.button === 0 && target?.closest("main") && !target.closest(NOT_SNOW)) puff(e.clientX, e.clientY);
    }
    document.addEventListener("click", handleClick);
    return () => document.removeEventListener("click", handleClick);
  }, [active, puff]);

  const winter = useMemo<Winter>(
    () => ({
      snowmen,
      groundRef,
      startBall,
      moveBall,
      dropBall,
      puff,
      startSnowman: (size, x) => dispatch({ type: "start", size, x }),
      stackBall: (id, size) => dispatch({ type: "stack", id, size }),
      addLight: (id, bulb) => dispatch({ type: "light", id, bulb }),
      clearSnowmen: () => dispatch({ type: "clear" }),
      holdingBulb,
      setHoldingBulb,
      nudges,
      nudgeSnow: () => setNudges((n) => n + 1),
      bulbHit,
      struck,
      throwing,
      hasThrown,
    }),
    [snowmen, startBall, moveBall, dropBall, puff, holdingBulb, nudges, bulbHit, struck, throwing, hasThrown]
  );

  return (
    <WinterContext.Provider value={active ? winter : null}>
      {active && !calm && <Snowfall ref={snowfallRef} />}
      {children}
      {active && marks.length > 0 && <Marks marks={marks} onDone={removeMark} />}
      {active && carrying && (
        <div ref={ballElementRef} aria-hidden="true" className="pointer-events-none fixed left-0 top-0 z-40 drop-shadow-[0_6px_8px_rgba(0,0,0,0.45)]">
          <div className="snowball-texture h-full w-full rounded-full" />
        </div>
      )}
    </WinterContext.Provider>
  );
}
