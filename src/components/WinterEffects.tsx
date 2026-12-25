import { useEffect, useRef } from "react";
import { bulbPositions, snowCap, wireSags, wireY } from "../lib/winter";
import type { Point } from "../lib/winter";

const LIGHTS_SELECTOR = "[data-string-lights]";
const LEDGE_SELECTOR = "[data-snow-ledge]";
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

const FRAME_MS = 1000 / 30;
const MAX_DELTA_MS = 50;
const MEASURE_MS = 250;
const MAX_PIXEL_RATIO = 2;
/** Tailwind's `sm`: below it the rooms are a single column. */
const MOBILE_WIDTH = 640;

const WIRE_GAP = 10;
const WIRE_COLOR = "#39424f";
const CAP_COLOR = "#4a5463";
const BULB_COLORS = ["#ff4d4d", "#ffb52e", "#3ddc84", "#4d9dff"];
const BULB = { width: 5, height: 8, capWidth: 3.4, capHeight: 2.6 };
const GLOW_SIZE = 30;
const LEDGE_FADE_MS = 500;

interface Flake {
  /** Fraction of the canvas width, so a resize spreads flakes evenly. */
  x: number;
  y: number;
  radius: number;
  opacity: number;
  speed: number;
  phase: number;
}

interface Lights {
  x: number;
  y: number;
  width: number;
  bulbs: Point[];
}

interface Ledge {
  key: string;
  x: number;
  y: number;
  path: Path2D;
  settledAt: number;
}

const between = (min: number, max: number) => min + Math.random() * (max - min);

function createFlake(height: number): Flake {
  return {
    x: Math.random(),
    y: Math.random() * height,
    radius: between(0.6, 1.7),
    opacity: between(0.25, 0.65),
    speed: between(14, 36),
    phase: Math.random() * Math.PI * 2,
  };
}

/** One soft glow per bulb colour, drawn once and stamped from then on. */
function createGlow(color: string, pixelRatio: number): HTMLCanvasElement {
  const glow = document.createElement("canvas");
  const size = GLOW_SIZE * pixelRatio;
  glow.width = size;
  glow.height = size;
  const ctx = glow.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, `${color}73`);
    gradient.addColorStop(0.4, `${color}2e`);
    gradient.addColorStop(1, `${color}00`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  return glow;
}

/** Continues `path` smoothly through `points`. */
function smoothThrough(path: Path2D, points: Point[]) {
  for (let i = 1; i < points.length - 1; i++) {
    const next = points[i + 1];
    path.quadraticCurveTo(points[i].x, points[i].y, (points[i].x + next.x) / 2, (points[i].y + next.y) / 2);
  }
  const last = points[points.length - 1];
  path.lineTo(last.x, last.y);
}

function createLedgePath(seed: string, width: number, radius: number): Path2D {
  const { ridge, dip } = snowCap(seed, width, radius);
  const path = new Path2D();
  path.moveTo(ridge[0].x, ridge[0].y);
  smoothThrough(path, ridge);
  smoothThrough(path, dip.reverse());
  path.closePath();
  return path;
}

/** Starts the effect on `canvas`; returns a function that removes every trace of it. */
function startWinter(canvas: HTMLCanvasElement): () => void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};

  const reducedMotion = window.matchMedia(REDUCED_MOTION);
  const knownLedges = new WeakMap<Element, Ledge>();
  let glows: HTMLCanvasElement[] = [];
  let snowGradient: CanvasGradient | null = null;
  let flakes: Flake[] = [];
  let lights: Lights[] = [];
  let ledges: Ledge[] = [];
  let width = 0;
  let height = 0;
  let pixelRatio = 0;
  let seconds = 0;
  let lastFrame = 0;
  let lastMeasure = 0;
  let needsMeasure = true;
  let frameId = 0;
  let staticTimer = 0;
  let staticLayout = "";

  function resizeCanvas() {
    const nextRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const nextWidth = canvas.clientWidth;
    const nextHeight = canvas.clientHeight;
    if (nextWidth === width && nextHeight === height && nextRatio === pixelRatio) return;

    if (nextRatio !== pixelRatio) glows = BULB_COLORS.map((color) => createGlow(color, nextRatio));
    width = nextWidth;
    height = nextHeight;
    pixelRatio = nextRatio;
    // Setting the size also resets the context, so restore the scale after it.
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    ctx!.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    snowGradient = ctx!.createLinearGradient(0, -8, 0, 5);
    snowGradient.addColorStop(0, "#ffffff");
    snowGradient.addColorStop(1, "#b9cbe6");

    const count = width < MOBILE_WIDTH ? 25 : 60;
    if (flakes.length !== count) flakes = Array.from({ length: count }, () => createFlake(height));
  }

  /** Reads where the marked elements are now. */
  function measure(now: number) {
    needsMeasure = false;
    lastMeasure = now;
    resizeCanvas();
    const origin = canvas.getBoundingClientRect();

    lights = Array.from(document.querySelectorAll(LIGHTS_SELECTOR), (element, i) => {
      const box = element.getBoundingClientRect();
      const bulbs = lights[i]?.width === box.width ? lights[i].bulbs : bulbPositions(box.width);
      return { x: box.left - origin.left, y: box.bottom - origin.top + WIRE_GAP, width: box.width, bulbs };
    });

    const marked = Array.from(document.querySelectorAll(LEDGE_SELECTOR));
    ledges = [];
    for (const element of width < MOBILE_WIDTH ? marked.slice(0, 1) : marked) {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      // Cards slide and fade in: snow lands once they have settled.
      if (box.width === 0 || Number(style.opacity) < 1) continue;

      const seed = element.getAttribute("data-snow-ledge") || "snow";
      const key = `${seed}|${box.width}|${style.borderTopLeftRadius}`;
      let ledge = knownLedges.get(element);
      if (ledge?.key !== key) {
        const path = createLedgePath(seed, box.width, parseFloat(style.borderTopLeftRadius) || 0);
        ledge = { key, x: 0, y: 0, path, settledAt: ledge?.settledAt ?? now };
        knownLedges.set(element, ledge);
      }
      ledge.x = box.left - origin.left;
      ledge.y = box.top - origin.top;
      ledges.push(ledge);
    }
  }

  function drawLights({ x, y, width: wireWidth, bulbs }: Lights, still: boolean) {
    if (y < -40 || y > height + 40) return;
    const { count, sagWidth } = wireSags(wireWidth);
    ctx!.beginPath();
    ctx!.moveTo(x, y);
    for (let i = 0; i < count; i++) {
      const left = x + i * sagWidth;
      // A quadratic curve reaches half its control point's depth.
      ctx!.quadraticCurveTo(left + sagWidth / 2, y + wireY(sagWidth / 2, sagWidth) * 2, left + sagWidth, y);
    }
    ctx!.strokeStyle = WIRE_COLOR;
    ctx!.lineWidth = 1.4;
    ctx!.stroke();

    bulbs.forEach((bulb, i) => {
      const bulbX = x + bulb.x;
      const top = y + bulb.y;
      const centerY = top + BULB.capHeight + BULB.height / 2;
      // Slightly different speeds and phases, so no two neighbours twinkle together.
      const twinkle = still ? 0.8 : 0.5 + 0.5 * Math.sin(seconds * (1 + (i % 5) * 0.13) + i * 2.4);

      ctx!.globalAlpha = 0.35 + 0.65 * twinkle;
      ctx!.drawImage(glows[i % glows.length], bulbX - GLOW_SIZE / 2, centerY - GLOW_SIZE / 2, GLOW_SIZE, GLOW_SIZE);

      ctx!.globalAlpha = 0.6 + 0.4 * twinkle;
      ctx!.fillStyle = BULB_COLORS[i % BULB_COLORS.length];
      ctx!.beginPath();
      ctx!.ellipse(bulbX, centerY, BULB.width / 2, BULB.height / 2, 0, 0, Math.PI * 2);
      ctx!.fill();

      ctx!.globalAlpha = 1;
      ctx!.fillStyle = CAP_COLOR;
      ctx!.fillRect(bulbX - BULB.capWidth / 2, top, BULB.capWidth, BULB.capHeight);
    });
  }

  function drawLedge(ledge: Ledge, now: number, still: boolean) {
    if (ledge.y < -40 || ledge.y > height + 40) return;
    ctx!.save();
    ctx!.globalAlpha = still ? 1 : Math.min(1, (now - ledge.settledAt) / LEDGE_FADE_MS);
    ctx!.translate(ledge.x, ledge.y);
    ctx!.fillStyle = snowGradient!;
    ctx!.fill(ledge.path);
    ctx!.restore();
  }

  function drawFlakes(delta: number) {
    ctx!.fillStyle = "#ffffff";
    for (const flake of flakes) {
      flake.y += flake.speed * delta;
      if (flake.y > height + 2) {
        flake.y = -2;
        flake.x = Math.random();
      }
      const drift = Math.sin(seconds * 0.6 + flake.phase) * 6;
      ctx!.globalAlpha = flake.opacity;
      ctx!.beginPath();
      ctx!.arc(flake.x * width + drift, flake.y, flake.radius, 0, Math.PI * 2);
      ctx!.fill();
    }
    ctx!.globalAlpha = 1;
  }

  function paint(now: number, still: boolean) {
    ctx!.clearRect(0, 0, width, height);
    lights.forEach((item) => drawLights(item, still));
    ledges.forEach((ledge) => drawLedge(ledge, now, still));
  }

  function frame(now: number) {
    frameId = requestAnimationFrame(frame);
    const elapsed = now - lastFrame;
    // 30fps, with 2ms of slack for uneven frame times. Scrolling repaints right
    // away instead, or the lights would trail behind the page.
    if (elapsed < FRAME_MS - 2 && !needsMeasure) return;

    lastFrame = now;
    const delta = Math.min(elapsed, MAX_DELTA_MS) / 1000;
    seconds += delta;
    if (needsMeasure || now - lastMeasure >= MEASURE_MS) measure(now);
    paint(now, false);
    drawFlakes(delta);
  }

  /** Reduced motion: lights and snow caps only, repainted only if the layout moved. */
  function paintStatic() {
    const now = performance.now();
    measure(now);
    const layout = JSON.stringify([
      width, height, pixelRatio,
      lights.map(({ x, y, width: w }) => [x, y, w]),
      ledges.map(({ key, x, y }) => [key, x, y]),
    ]);
    if (layout === staticLayout) return;
    staticLayout = layout;
    paint(now, true);
  }

  function stop() {
    cancelAnimationFrame(frameId);
    window.clearInterval(staticTimer);
  }

  function start() {
    stop();
    if (document.hidden) return;
    needsMeasure = true;
    staticLayout = "";
    if (reducedMotion.matches) {
      paintStatic();
      // Rooms load after the page does; this only checks whether anything moved.
      staticTimer = window.setInterval(paintStatic, MEASURE_MS);
    } else {
      lastFrame = performance.now();
      frameId = requestAnimationFrame(frame);
    }
  }

  function handleMove() {
    if (reducedMotion.matches) paintStatic();
    else needsMeasure = true;
  }

  window.addEventListener("scroll", handleMove, { passive: true });
  window.addEventListener("resize", handleMove);
  document.addEventListener("visibilitychange", start);
  reducedMotion.addEventListener("change", start);
  start();

  return () => {
    stop();
    window.removeEventListener("scroll", handleMove);
    window.removeEventListener("resize", handleMove);
    document.removeEventListener("visibilitychange", start);
    reducedMotion.removeEventListener("change", start);
  };
}

/**
 * Snow and string lights over the lobby, on one canvas that never takes
 * clicks. Elements opt in: `data-string-lights` hangs lights below an element,
 * `data-snow-ledge` puts snow on its top edge (the value seeds the shape).
 * Sits above the cards and below modals and dropdowns, which use z-50.
 */
export default function WinterEffects() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => (canvasRef.current ? startWinter(canvasRef.current) : undefined), []);

  return <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none fixed inset-0 z-30 h-full w-full" />;
}
