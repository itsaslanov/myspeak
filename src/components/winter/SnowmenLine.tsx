import type React from "react";
import { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Eraser } from "lucide-react";
import { SNOWBALLS, arrange, canWearLight, hasRoom, isFinished } from "../../lib/winter";
import type { Snowman } from "../../lib/winter";
import SnowmanFigure from "./SnowmanFigure";
import { SNOWMAN_WIDTH, stackHeight } from "./snowmanShape";
import { useWidth } from "./useWidth";
import { useWinter } from "./WinterScene";

/** How near a snowman something has to be let go to count as "on" it. */
const REACH = 26;
/** How far above and below the line a ball can be put down. */
const DROP_ABOVE = 100;
const DROP_BELOW = 14;
/** Time for a couple to hop to each other, after the last snowball has settled. */
const WALK_DELAY_MS = 500;
const WALK_MS = 1700;

/** How far a hint reaches from the middle of its snowman. */
const HINT_REACH = 86;

type Landing = { on: number } | { at: number } | null;

/**
 * The "Open rooms" line as a stage for snowmen. Snowballs rolled off the
 * cards are dropped here: on the line to start one, on an unfinished one to
 * stack. Finished snowmen pair up, walk to each other and hold hands.
 */
export default function SnowmenLine() {
  const winter = useWinter();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [landing, setLanding] = useState<Landing>(null);
  const [walking, setWalking] = useState<number[]>([]);
  const [waving, setWaving] = useState<number | null>(null);
  const [full, setFull] = useState(false);
  const waveTimerRef = useRef<number | undefined>(undefined);
  const snowmen = useMemo(() => winter?.snowmen ?? [], [winter?.snowmen]);
  const places = useMemo(() => arrange(snowmen, width), [snowmen, width]);

  // A new couple sets off; until they arrive they are not yet hand in hand.
  const pairs = snowmen.filter((man) => man.partner !== undefined).map((man) => man.id).join();
  const knownPairsRef = useRef(pairs);
  useEffect(() => {
    const known = new Set(knownPairsRef.current.split(","));
    knownPairsRef.current = pairs;
    const fresh = pairs.split(",").filter((id) => id && !known.has(id)).map(Number);
    if (fresh.length === 0) return;
    setWalking(fresh);
    const timer = window.setTimeout(() => setWalking([]), WALK_DELAY_MS + WALK_MS);
    return () => window.clearTimeout(timer);
  }, [pairs]);

  useEffect(() => () => window.clearTimeout(waveTimerRef.current), []);

  // Hit by a snowball: rock back and forth, face full of snow for a moment.
  const struck = winter?.struck;
  const [snowyFace, setSnowyFace] = useState<number | null>(null);
  useEffect(() => {
    if (!struck) return;
    ref.current?.querySelector(`[data-snowman="${struck.id}"]`)?.previousElementSibling?.animate(
      [0, -13, 9, -6, 3, 0].map((angle) => ({ transform: `rotate(${angle}deg)`, transformOrigin: "50% 100%" })),
      { duration: 750, easing: "ease-out" }
    );
    setSnowyFace(struck.id);
    const timer = window.setTimeout(() => setSnowyFace(null), 2200);
    return () => window.clearTimeout(timer);
  }, [struck, ref]);

  function findLanding(clientX: number, clientY: number): Landing {
    const box = ref.current?.getBoundingClientRect();
    if (!box || clientY < box.bottom - DROP_ABOVE || clientY > box.bottom + DROP_BELOW) return null;
    const x = clientX - box.left;
    if (x < -REACH || x > box.width + REACH) return null;
    const near = snowmen
      .filter((man) => !isFinished(man) && Math.abs(places.get(man.id)! - x) < REACH + 6)
      .sort((a, b) => Math.abs(places.get(a.id)! - x) - Math.abs(places.get(b.id)! - x))[0];
    if (near) return { on: near.id };
    return hasRoom(snowmen, width) ? { at: Math.min(Math.max(x, 0), box.width) } : null;
  }

  useImperativeHandle(winter?.groundRef, () => ({
    preview: (point) => setLanding(point && findLanding(point.x, point.y)),
    accepts: (x, y) => findLanding(x, y) !== null,
    drop(x, y, size) {
      const target = findLanding(x, y);
      if (!target) {
        const box = ref.current?.getBoundingClientRect();
        setFull(Boolean(box && y > box.bottom - DROP_ABOVE && y < box.bottom + DROP_BELOW && !hasRoom(snowmen, width)));
        return false;
      }
      setFull(false);
      if ("on" in target) winter!.stackBall(target.on, size);
      else winter!.startSnowman(size, target.at / width);
      return true;
    },
    snowmanAt(x, y) {
      const box = ref.current?.getBoundingClientRect();
      if (!box || y < box.bottom - DROP_ABOVE || y > box.bottom + DROP_BELOW) return null;
      const distance = (man: Snowman) => Math.abs(places.get(man.id)! - (x - box.left));
      const [near] = snowmen.filter((man) => canWearLight(man) && distance(man) < REACH).sort((a, b) => distance(a) - distance(b));
      return near?.id ?? null;
    },
  }));

  if (!winter) return null;

  const unfinished = snowmen.find((man) => !isFinished(man));

  function wave(id: number) {
    setWaving(id);
    window.clearTimeout(waveTimerRef.current);
    waveTimerRef.current = window.setTimeout(() => setWaving(null), 3000);
  }

  /** The keyboard cannot roll a ball, so Enter makes one of a random size. */
  function handleAdd(e: React.MouseEvent) {
    if (e.detail !== 0) {
      winter!.nudgeSnow();
      return;
    }
    const size = 0.35 + Math.random() * 0.65;
    if (unfinished) winter!.stackBall(unfinished.id, size);
    else if (hasRoom(snowmen, width)) winter!.startSnowman(size, snowmen.length === 0 ? 0.5 : Math.random());
    else setFull(true);
  }

  function handleSnowman(e: React.MouseEvent, man: Snowman) {
    if (e.detail === 0 && canWearLight(man)) {
      const worn = new Set(snowmen.flatMap((other) => other.lights));
      let bulb = 0;
      while (worn.has(bulb)) bulb += 1;
      if (document.querySelectorAll("[data-bulb]").length > 0) winter!.addLight(man.id, bulb);
    }
    wave(man.id);
  }

  /** One quiet hint at a time, beside whatever comes next, if there is space for it. */
  const hint = ((): { id: number; text: string; side: "left" | "right" } | null => {
    const couple = snowmen.length === 2 && walking.length === 0 && !winter!.hasThrown;
    const rightmost = couple ? [...snowmen].sort((a, b) => places.get(b.id)! - places.get(a.id)!)[0] : undefined;
    const man = unfinished ?? (snowmen.length === 1 ? snowmen[0] : rightmost);
    if (!man || width === 0) return null;
    const x = places.get(man.id)!;
    const isFree = (from: number, to: number) => from >= 0 && to <= width && !snowmen.some((other) => other !== man && places.get(other.id)! > from - 24 && places.get(other.id)! < to + 24);
    const side = isFree(x + 28, x + HINT_REACH) ? "right" : isFree(x - HINT_REACH, x - 28) ? "left" : null;
    if (!side) return null;
    const text = unfinished ? (man.balls.length === 1 ? "Now the body" : "Now the head") : couple ? "Flick snow at them!" : man.lights.length === 0 ? "Drag a light here" : "Make a friend?";
    return { id: man.id, text, side };
  })();

  return (
    <div ref={ref} data-winter className="group pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[84px]">
      <svg width="0" height="0" aria-hidden="true" className="absolute">
        <defs>
          <radialGradient id="snowball" cx="38%" cy="28%" r="78%">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.55" stopColor="#e6eefb" />
            <stop offset="1" stopColor="#a9bedd" />
          </radialGradient>
        </defs>
      </svg>

      {/* Where to begin. Clicking it points at the snow; from the keyboard it adds a ball. */}
      <button
        type="button"
        onClick={handleAdd}
        aria-label={unfinished ? `Add snowball ${unfinished.balls.length + 1} of ${SNOWBALLS}` : "Start a snowman"}
        className={
          snowmen.length === 0
            ? `pointer-events-auto absolute bottom-0 left-1/2 flex h-12 w-44 -translate-x-1/2 flex-col items-center justify-end text-[11px] font-medium leading-tight transition-colors focus:outline-none focus-visible:text-zinc-100 ${landing ? "text-blue-300" : "text-zinc-400 hover:text-zinc-200"}`
            : "sr-only"
        }
      >
        <span className="mb-1.5">Roll snow off a card, drop it here</span>
        <span className={`h-3 w-10 rounded-[50%] border border-dashed ${landing ? "border-blue-300/70" : "border-white/25"}`} />
      </button>

      {landing && "at" in landing && snowmen.length > 0 && (
        <span aria-hidden="true" className="absolute -bottom-1.5 h-3 w-10 -translate-x-1/2 rounded-[50%] border border-dashed border-blue-300/70" style={{ left: landing.at }} />
      )}

      {width > 0 && snowmen.map((man) => {
        const x = places.get(man.id)!;
        const partnerX = man.partner === undefined ? undefined : places.get(man.partner);
        const isWalking = walking.includes(man.id);
        const facing = partnerX !== undefined ? (partnerX > x ? 1 : -1) : man.id % 2 ? 1 : -1;
        const target = (landing && "on" in landing && landing.on === man.id) || (winter.holdingBulb && canWearLight(man));
        const height = stackHeight(man.balls);
        return (
          <div
            key={man.id}
            className="snowman absolute bottom-0"
            style={{ left: x - SNOWMAN_WIDTH / 2, width: SNOWMAN_WIDTH, height: 84, transitionDelay: isWalking ? `${WALK_DELAY_MS}ms` : undefined, transitionDuration: isWalking ? `${WALK_MS}ms` : undefined }}
          >
            <span aria-hidden="true" className={`absolute inset-x-1 bottom-1 rounded-full bg-accent/30 blur-lg transition-opacity duration-200 ${target ? "opacity-100" : "opacity-0"}`} style={{ height }} />
            <div className={isWalking ? "snowman-hop absolute inset-0" : "absolute inset-0"} style={isWalking ? { animationDelay: `${WALK_DELAY_MS + (man.id % 2) * 110}ms` } : undefined}>
              <SnowmanFigure snowman={man} facing={facing} together={partnerX !== undefined && !isWalking && winter.throwing !== man.id} waving={waving === man.id || winter.throwing === man.id} struck={snowyFace === man.id} />
            </div>
            <button
              type="button"
              data-snowman={man.id}
              onClick={(e) => handleSnowman(e, man)}
              tabIndex={isFinished(man) ? 0 : -1}
              aria-label={`Snowman${man.partner !== undefined ? " with a partner" : ""}, ${man.lights.length} of 7 lights`}
              className="pointer-events-auto absolute bottom-0 left-1/2 w-9 -translate-x-1/2 cursor-pointer rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              style={{ height }}
            />
            {hint?.id === man.id && (
              <span
                aria-hidden="true"
                className={`absolute bottom-3 w-[3.6rem] text-[11px] font-medium leading-tight ${target ? "text-blue-300" : "text-zinc-400"} ${hint.side === "left" ? "right-[88%] text-right" : "left-[88%]"}`}
              >
                {hint.text}
              </span>
            )}
          </div>
        );
      })}

      {width > 0 && snowmen.map((man) => {
        const partner = snowmen.find((other) => other.id === man.partner);
        if (!partner || man.id > partner.id || walking.includes(man.id)) return null;
        const heads = Math.min(stackHeight(man.balls), stackHeight(partner.balls));
        return (
          <svg key={`heart-${man.id}`} viewBox="0 0 24 24" aria-hidden="true" className="snow-heart absolute h-3 w-3" style={{ left: (places.get(man.id)! + places.get(partner.id)!) / 2 - 6, bottom: Math.max(heads - 12, 24) }}>
            <path fill="#fb7185" d="M12 21s-7.6-4.9-10-9.6C.4 8 2 4 5.9 4c2.4 0 4.3 1.3 6.1 3.7C13.8 5.3 15.7 4 18.1 4 22 4 23.6 8 22 11.4 19.6 16.1 12 21 12 21z" />
          </svg>
        );
      })}

      {full && <span role="status" className="absolute -top-1 right-0 text-[11px] font-medium text-amber-300/90">The line is full. Clear it to build more.</span>}

      {snowmen.length > 0 && (
        <button
          type="button"
          onClick={() => { winter.clearSnowmen(); setFull(false); }}
          aria-label="Clear all snowmen"
          title="Clear all snowmen"
          className={`absolute bottom-1 right-0 flex h-7 w-7 translate-x-1 items-center justify-center rounded-full text-zinc-500 transition hover:text-zinc-200 focus:outline-none focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-accent/60 ${waving !== null || full ? "pointer-events-auto opacity-100" : "opacity-0 group-hover:pointer-events-auto group-hover:opacity-100"}`}
        >
          <Eraser size={13} />
        </button>
      )}
    </div>
  );
}
