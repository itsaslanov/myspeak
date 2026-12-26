import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

export interface SnowfallHandle {
  /** A puff of snow. */
  burst: (x: number, y: number, count?: number) => void;
  /** Throws a ball. It ends when `hits` says so, or against whatever is behind it. */
  throwBall: (ball: { x: number; y: number; vx: number; vy: number; radius: number; hits: (x: number, y: number) => boolean; onLand: (x: number, y: number) => void }) => void;
  /** A ball thrown at the viewer: it grows as it comes closer. */
  throwAtScreen: (from: { x: number; y: number }, to: { x: number; y: number }, onLand: () => void) => void;
}

const FRAME_MS = 1000 / 30;
const MAX_DELTA_MS = 50;
const MAX_PIXEL_RATIO = 2;
const MOBILE_WIDTH = 640;

interface Flake {
  /** Fraction of the canvas width, so a resize spreads flakes evenly. */
  x: number;
  y: number;
  radius: number;
  opacity: number;
  speed: number;
  sway: number;
  phase: number;
}

interface Speck {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  age: number;
  life: number;
}

const FLIGHT_S = 0.42;
const GRAVITY = 1000;
const INCOMING_S = 0.55;

interface Thrown {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  age: number;
  hits: (x: number, y: number) => boolean;
  onLand: (x: number, y: number) => void;
}

interface Incoming {
  from: { x: number; y: number };
  to: { x: number; y: number };
  age: number;
  onLand: () => void;
}

const between = (min: number, max: number) => min + Math.random() * (max - min);

function createFlake(height: number): Flake {
  // Nearer flakes are bigger, brighter and faster, which gives the snow depth.
  const near = Math.random();
  return {
    x: Math.random(),
    y: Math.random() * height,
    radius: 0.6 + near * 1.3,
    opacity: 0.25 + near * 0.4,
    speed: 13 + near * 22,
    sway: between(4, 11),
    phase: Math.random() * Math.PI * 2,
  };
}

function startSnowfall(canvas: HTMLCanvasElement): SnowfallHandle & { stop: () => void } {
  const ctx = canvas.getContext("2d");
  let flakes: Flake[] = [];
  let specks: Speck[] = [];
  let thrown: Thrown[] = [];
  let incoming: Incoming[] = [];
  let width = 0;
  let height = 0;
  let seconds = 0;
  let wind = 0;
  let lastFrame = 0;
  let frameId = 0;

  function resize() {
    if (!ctx) return;
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = width < MOBILE_WIDTH ? 28 : 64;
    if (flakes.length !== count) flakes = Array.from({ length: count }, () => createFlake(height));
  }

  function dot(x: number, y: number, radius: number, opacity: number) {
    ctx!.globalAlpha = opacity;
    ctx!.beginPath();
    ctx!.arc(x, y, radius, 0, Math.PI * 2);
    ctx!.fill();
  }

  function drawFlakes(delta: number) {
    // A slow breeze that changes its mind, instead of every flake falling alike.
    wind = 9 * Math.sin(seconds * 0.11) + 5 * Math.sin(seconds * 0.27 + 1);
    for (const flake of flakes) {
      flake.y += flake.speed * delta;
      flake.x += (wind * (flake.radius / 2) * delta) / Math.max(width, 1);
      if (flake.y > height + 3) {
        flake.y = -3;
        flake.x = Math.random();
      }
      if (flake.x > 1.02) flake.x = -0.02;
      else if (flake.x < -0.02) flake.x = 1.02;
      dot(flake.x * width + Math.sin(seconds * 0.7 + flake.phase) * flake.sway, flake.y, flake.radius, flake.opacity);
    }
  }

  function drawSpecks(delta: number) {
    specks = specks.filter((speck) => (speck.age += delta) < speck.life);
    for (const speck of specks) {
      speck.vy += 70 * delta;
      speck.x += speck.vx * delta;
      speck.y += speck.vy * delta;
      dot(speck.x, speck.y, speck.radius, 0.9 * (1 - speck.age / speck.life));
    }
  }

  function drawThrown(delta: number) {
    for (const ball of [...thrown]) {
      ball.age += delta;
      ball.vy += GRAVITY * delta;
      // Small steps, so a fast ball cannot jump over a bulb.
      const steps = Math.max(1, Math.ceil((Math.hypot(ball.vx, ball.vy) * delta) / 9));
      let hit = false;
      for (let i = 0; i < steps && !hit; i++) {
        ball.x += (ball.vx * delta) / steps;
        ball.y += (ball.vy * delta) / steps;
        hit = ball.hits(ball.x, ball.y);
      }
      const outside = ball.x < -40 || ball.x > width + 40 || ball.y > height + 40;
      if (hit || outside || ball.age > FLIGHT_S) {
        thrown = thrown.filter((other) => other !== ball);
        if (!outside) burst(ball.x, ball.y, 16);
        if (!hit && !outside) ball.onLand(ball.x, ball.y);
        continue;
      }
      specks.push({ x: ball.x + between(-4, 4), y: ball.y + between(-4, 4), vx: ball.vx * 0.12, vy: ball.vy * 0.12, radius: between(0.7, 1.9), age: 0, life: 0.45 });
      dot(ball.x, ball.y, ball.radius * (1 - (0.3 * ball.age) / FLIGHT_S), 1);
    }
  }

  function drawIncoming(delta: number) {
    for (const ball of [...incoming]) {
      ball.age += delta;
      const t = Math.min(1, ball.age / INCOMING_S);
      if (t === 1) {
        incoming = incoming.filter((other) => other !== ball);
        ball.onLand();
        continue;
      }
      const x = ball.from.x + (ball.to.x - ball.from.x) * t;
      const y = ball.from.y + (ball.to.y - ball.from.y) * t - Math.sin(Math.PI * t) * 70;
      dot(x, y, 5 + 24 * t * t, 1);
    }
  }

  function burst(x: number, y: number, count = 14) {
    for (let i = 0; i < count; i++) {
      const angle = between(-Math.PI, 0);
      const speed = between(15, 75);
      specks.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: between(0.8, 2.2),
        age: 0,
        life: between(0.5, 1),
      });
    }
  }

  function frame(now: number) {
    frameId = requestAnimationFrame(frame);
    const elapsed = now - lastFrame;
    // Calm snow runs at 30fps; a puff or a throw moves at full speed for its moment.
    if (elapsed < FRAME_MS - 2 && specks.length + thrown.length + incoming.length === 0) return;
    lastFrame = now;
    const deltaMs = Math.min(elapsed, MAX_DELTA_MS);
    seconds += deltaMs / 1000;
    ctx!.clearRect(0, 0, width, height);
    ctx!.fillStyle = "#ffffff";
    drawFlakes(deltaMs / 1000);
    drawSpecks(deltaMs / 1000);
    drawThrown(deltaMs / 1000);
    drawIncoming(deltaMs / 1000);
    ctx!.globalAlpha = 1;
  }

  function run() {
    cancelAnimationFrame(frameId);
    if (document.hidden || !ctx) return;
    lastFrame = performance.now();
    frameId = requestAnimationFrame(frame);
  }

  resize();
  run();
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", run);

  return {
    burst,
    throwBall: (ball) => void thrown.push({ ...ball, age: 0 }),
    throwAtScreen: (from, to, onLand) => void incoming.push({ from, to, onLand, age: 0 }),
    stop() {
      cancelAnimationFrame(frameId);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", run);
    },
  };
}

/** The falling snow, on one canvas that never takes clicks. Above the cards, below modals and menus (z-50). */
const Snowfall = forwardRef<SnowfallHandle>(function Snowfall(_props, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const snowfallRef = useRef<ReturnType<typeof startSnowfall> | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const snowfall = startSnowfall(canvasRef.current);
    snowfallRef.current = snowfall;
    return () => {
      snowfall.stop();
      snowfallRef.current = null;
    };
  }, []);

  useImperativeHandle(ref, () => ({
    burst: (...args) => snowfallRef.current?.burst(...args),
    throwBall: (...args) => snowfallRef.current?.throwBall(...args),
    throwAtScreen: (...args) => snowfallRef.current?.throwAtScreen(...args),
  }), []);

  return <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none fixed inset-0 z-30 h-full w-full" />;
});

export default Snowfall;
