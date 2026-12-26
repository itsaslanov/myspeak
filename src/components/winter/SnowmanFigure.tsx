import { memo } from "react";
import { SNOWBALLS } from "../../lib/winter";
import type { Snowman } from "../../lib/winter";
import { bulbColor } from "./bulbs";
import { VIEW, looksOf, stackBalls } from "./snowmanShape";

/** Where bulbs sit on a ball, in fractions of its radius: belly first, then base. */
const LIGHT_SPOTS = [
  { ball: 1, x: 0, y: 0.62 }, { ball: 1, x: -0.68, y: 0.38 }, { ball: 1, x: 0.68, y: 0.38 },
  { ball: 0, x: 0, y: 0.45 }, { ball: 0, x: -0.6, y: 0.34 }, { ball: 0, x: 0.6, y: 0.34 }, { ball: 0, x: -0.92, y: -0.06 },
];

interface SnowmanFigureProps {
  snowman: Snowman;
  /** 1 looks right, -1 looks left. */
  facing: 1 | -1;
  /** Standing next to its partner, hand in hand. */
  together: boolean;
  waving: boolean;
  /** A snowball just hit its face. */
  struck: boolean;
}

/** One snowman, drawn from the sizes its balls were rolled at. */
const SnowmanFigure = memo(function SnowmanFigure({ snowman, facing, together, waving, struck }: SnowmanFigureProps) {
  const balls = stackBalls(snowman.balls);
  const [base, body, head] = balls;
  const { headset, scarf, smile } = looksOf(snowman.id);
  const m = VIEW.middle;

  return (
    <svg viewBox={`0 0 ${VIEW.width} ${VIEW.height}`} aria-hidden="true" className="absolute inset-0 h-full w-full overflow-visible">
      <g style={{ transform: facing === -1 ? "scaleX(-1)" : undefined, transformBox: "view-box", transformOrigin: "50% 50%" }}>
        {balls.slice(0, SNOWBALLS - 1).map((ball, i) => (
          <circle key={i} className="snow-pop" cx={m} cy={ball.y} r={ball.r} fill="url(#snowball)" />
        ))}

        {head && (
          <>
            {/* Arms are part of the body: the front one waves, or holds the partner's hand. */}
            <g className="snow-pop" stroke="#7a5a43" strokeWidth={1 + body.r / 15} strokeLinecap="round" fill="none">
              <path d={`M${m - body.r * 0.9} ${body.y - 1} l${-body.r} ${-body.r * 0.55} m${body.r * 0.35} ${body.r * 0.2} l${-body.r * 0.2} ${-body.r * 0.45}`} />
              {together ? (
                <path d={`M${m + body.r * 0.9} ${body.y} L${m + 24} ${VIEW.ground - 30}`} />
              ) : (
                <g className={waving ? "snowman-wave" : undefined} style={{ transformBox: "view-box", transformOrigin: `${m + body.r * 0.9}px ${body.y - 1}px` }}>
                  <path d={`M${m + body.r * 0.9} ${body.y - 1} l${body.r} ${-body.r * 0.65} m${-body.r * 0.32} ${body.r * 0.2} l${body.r * 0.28} ${body.r * 0.28}`} />
                </g>
              )}
            </g>

            <g className="snow-pop">
              {/* Everything on the head is drawn for a radius of 11.5 and scaled to fit. */}
              <g transform={`translate(${m} ${head.y}) scale(${head.r / 11.5})${together ? " rotate(5)" : ""}`}>
                <circle r="11.5" fill="url(#snowball)" />
                <g className="snowman-blink" fill="#18181b" style={{ animationDelay: `${(snowman.id % 5) * -1.3}s` }}>
                  <circle cx="-1.5" cy="-2" r="1.5" />
                  <circle cx="6" cy="-2" r="1.5" />
                </g>
                <path d="M3 0.5 L11 2.4 L3 3.8 Z" fill="#fb923c" />
                {struck ? (
                  <circle cx="2.8" cy="6.4" r="1.9" fill="#3f3f46" />
                ) : <path
                  d={smile === 1 ? "M-1.5 5 Q2.5 9.4 6.5 5.4 Z" : "M-2 5 Q2.5 8.6 7 5.4"}
                  stroke="#3f3f46" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" fill={smile === 1 ? "#3f3f46" : "none"}
                />}
                <circle cx="-4.6" cy="2.8" r="1.9" fill="#fb7185" opacity={together ? 0.75 : 0.4} />
                <path d="M-9.6 -5 A11.6 11.6 0 0 1 10.6 -5" stroke={headset} strokeWidth="2.7" fill="none" strokeLinecap="round" transform="rotate(-8)" />
                <rect x="-11.8" y="-4.6" width="6" height="9.6" rx="2.8" fill={headset} />
                <path d="M-8.4 5 Q-6.6 10 -1.4 9.4" stroke={headset} strokeWidth="1.3" fill="none" strokeLinecap="round" />
                <circle cx="-0.8" cy="9.3" r="1.5" fill={headset} />
                {struck && (
                  <g className="snow-pop" fill="#ffffff" stroke="#c5d5ec" strokeWidth="0.5">
                    <path d="M-7 -7 Q-3 -11 1 -8 Q6 -11 8 -6 Q12 -3 8 0 Q7 4 3 2 Q-1 5 -4 1 Q-10 1 -7 -7 Z" />
                    <circle cx="10.5" cy="4.5" r="1.4" />
                    <circle cx="-9" cy="4" r="1.1" />
                  </g>
                )}
              </g>
              {scarf && (
                <g transform={`translate(${m} ${head.y + head.r * 0.9})`}>
                  <path d={`M${-head.r * 0.8} -1.4 Q0 ${head.r * 0.34} ${head.r * 0.8} -1.4`} stroke={scarf} strokeWidth={head.r * 0.34} strokeLinecap="round" fill="none" />
                  <path d={`M${-head.r * 0.45} 0.5 l-1.4 ${head.r * 0.85}`} stroke={scarf} strokeWidth={head.r * 0.32} strokeLinecap="round" />
                </g>
              )}
            </g>
          </>
        )}

        {snowman.lights.map((bulb, i) => {
          const spot = LIGHT_SPOTS[i];
          const ball = spot.ball === 0 ? base : body;
          const x = m + spot.x * ball.r;
          const y = ball.y + spot.y * ball.r;
          return (
            <g key={bulb} className="snow-pop">
              <g className="bulb-glow" style={{ animationDuration: "6s", animationDelay: `${(i / LIGHT_SPOTS.length) * 6 - 6}s` }}>
                <circle cx={x} cy={y} r="9" fill={bulbColor(bulb)} opacity="0.28" />
              </g>
              <ellipse cx={x} cy={y} rx="2.5" ry="3.4" fill={bulbColor(bulb)} />
              <circle cx={x - 0.8} cy={y - 1.2} r="0.8" fill="#ffffff" opacity="0.85" />
            </g>
          );
        })}
      </g>
      <path d={`M${m - base.r * 1.5} 100 Q${m - base.r} ${100 - base.r * 0.4} ${m - base.r * 0.4} ${100 - base.r * 0.22} Q${m + base.r * 0.2} ${100 - base.r * 0.5} ${m + base.r * 0.7} ${100 - base.r * 0.25} Q${m + base.r * 1.2} ${100 - base.r * 0.3} ${m + base.r * 1.5} 100 Z`} fill="url(#snowball)" />
    </svg>
  );
});

export default SnowmanFigure;
