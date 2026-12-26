"use client";
// The loading splash, shown while the app boots or a route loads.
//
// Big sky (Dylan, 2026-12-25): the scene fills whatever box it's given. The
// club's 172 holds a gentle cruise in the middle while clouds cross the whole
// screen at three depths (one of them IN FRONT of the airplane, which is what
// sells the depth), speed streaks flick past and the hills slide by far
// below. Under the airplane a split-flap board clatters through the club's
// name, the tail number and what you shout out the window before you turn the
// key.
//
// Everything is inline SVG + CSS keyframes (see tailwind.config.ts): no image
// or font requests, so the splash paints on the very first frame and costs
// nothing to open. The board's words are rules in lib/splitFlap.ts.
import { useEffect, useState } from "react";
import { CLUB_NAME } from "@/lib/constants";
import { boardLines, centerLine, changedCells, FLAP_CHARS, scrambleSteps } from "@/lib/splitFlap";

// What the board cycles through. "Clear prop" leads because a load is usually
// over before the first flip, and it's the line the old splash always showed.
// Module-level, so the board's effect sees one stable array.
const MESSAGES = [
  centerLine("Clear prop"),
  ...boardLines(CLUB_NAME),
  centerLine("N8318B"),
];
const MESSAGE_MS = 2200; // how long a line stands before the next
const FLAP_MS = 70; // one throwaway letter

// Paint scheme, pulled from the airplane: white, with the orange sweep and
// the thin black line under it running up the tail.
const ORANGE = "#e9601c";
const ORANGE_DARK = "#c64912";
const BLACK = "#1b1b1e";
const BODY = "#ffffff";
const OUTLINE = "#64748b"; // slate-500 — holds the white airframe's shape on a pale sky
const GLASS = "#7dd3fc"; // sky-300 windows
const TIRE = "#334155";

// Clouds, far to near. Each has its own lane, size and speed so the sky never
// reads as a loop; a negative delay starts it part-way across, so the first
// frame already has clouds in it. `rest` is where it sits with motion reduced.
const CLOUDS = [
  { top: "12%", width: "3.75rem", dur: "17s", delay: "-4s", opacity: 0.7, rest: "12%", front: false },
  { top: "30%", width: "3rem", dur: "19s", delay: "-13s", opacity: 0.6, rest: "78%", front: false },
  { top: "50%", width: "7.5rem", dur: "9s", delay: "-3s", opacity: 0.9, rest: "62%", front: false },
  { top: "60%", width: "12rem", dur: "4.6s", delay: "-1s", opacity: 1, rest: "-4%", front: true },
];

// Speed streaks: short, fast, and only there to say "moving".
const STREAKS = [
  { top: "34%", width: "2.9rem", dur: "1.1s", delay: "0s" },
  { top: "58%", width: "1.9rem", dur: "0.9s", delay: "-0.5s" },
  { top: "45%", width: "1.4rem", dur: "1.4s", delay: "-0.8s" },
];

export default function LoadingScreen() {
  return (
    // `absolute inset-0`, not `fixed`: this fills whatever box its parent
    // gives it, and LoadingProvider's is the CONTENT COLUMN — below the top
    // bar and right of the rail — rather than the whole window. It is also a
    // size CONTAINER, which is what lets the clouds' keyframe say "one screen
    // width" (100cqw) whatever that box happens to be.
    <div
      role="status"
      aria-label="Loading"
      className="absolute inset-0 flex flex-col items-center justify-center gap-6 overflow-hidden
        [container-type:inline-size]
        bg-[linear-gradient(#c9e2f5,#f9fafb_78%)] dark:bg-[linear-gradient(#0c1832,#111827_78%)]"
    >
      {CLOUDS.map((cloud, i) => (
        <Cloud key={i} {...cloud} />
      ))}

      {STREAKS.map((streak, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="absolute left-0 h-0.5 rounded-full bg-white opacity-80 animate-cloud-pass
            motion-reduce:hidden dark:bg-slate-600"
          style={{
            top: streak.top,
            width: streak.width,
            animationDuration: streak.dur,
            animationDelay: streak.delay,
          }}
        />
      ))}

      {/* The hills, far below. Drawn twice across a strip twice the screen's
          width, so sliding it half-way loops without a seam. */}
      <svg
        viewBox="0 0 800 40"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute bottom-0 left-0 h-[18%] w-[200%] animate-hills fill-gray-200 dark:fill-slate-800"
      >
        <path d="M0 40 V22 C60 6 110 4 170 14 C230 24 260 0 330 6 C380 10 390 20 400 22 C460 6 510 4 570 14 C630 24 660 0 730 6 C780 10 790 20 800 22 V40 Z" />
      </svg>

      <Skyhawk />
      <SplitFlapBoard />

      <span className="sr-only">Loading…</span>
    </div>
  );
}

// N8318B in profile, nose right — a 1958 Cessna 172, which is NOT the 172
// everyone pictures. Drawn to the real airplane's proportions (about one unit
// to the inch, 26½ ft long on its wheels), and the tells of that year are the
// point:
//   - the FASTBACK: no rear window, the roof running straight down from the
//     wing's trailing edge to the tail;
//   - the STRAIGHT TAIL: an upright fin with a squared top and a near-vertical
//     rudder (the swept fin arrived in 1960);
//   - the wing sitting ON the cabin roof, seen end-on as its aerofoil section,
//     with one lift strut down to the belly;
//   - a deep, blunt cowl in front of a sharply raked windshield;
//   - tricycle gear on spring-steel mains, in the wheel fairings 18B wears.
// It stays put and bobs while the world moves past it, which is what flying
// actually feels like.
function Skyhawk() {
  return (
    <svg
      viewBox="0 8 312 118"
      aria-hidden="true"
      className="relative z-[2] h-auto w-[min(78%,28rem)] animate-fly"
    >
      <defs>
        {/* The painted skin: fuselage plus fin. The stripes are clipped to it
            so they can be drawn as two simple sweeps. */}
        <clipPath id="skyhawk-skin">
          <path d={FUSELAGE} />
          <path d={FIN} />
        </clipPath>
      </defs>

      {/* Draw order: the fin goes down FIRST so the tailcone paints over its
          root and it grows out of the fuselage instead of sitting on it. */}
      <path d={FIN} fill={BODY} stroke={OUTLINE} strokeWidth="2.2" strokeLinejoin="round" />
      <path d={FUSELAGE} fill={BODY} stroke={OUTLINE} strokeWidth="2.2" strokeLinejoin="round" />

      {/* Livery: the orange sweep level along the cabin, then up the tail,
          with the black line trailing under it — the club roundel's two bands. */}
      <g clipPath="url(#skyhawk-skin)" fill="none" strokeLinecap="round">
        <path d="M292 81 L150 81 C104 81 72 72 26 24" stroke={ORANGE} strokeWidth="7" />
        <path d="M292 88.5 L150 88.5 C108 88.5 80 81 40 42" stroke={BLACK} strokeWidth="2.4" />
      </g>
      {/* Outlines again over the stripes' clipped ends, and the rudder hinge. */}
      <path d={FIN} fill="none" stroke={OUTLINE} strokeWidth="2.2" strokeLinejoin="round" />
      <path d={FUSELAGE} fill="none" stroke={OUTLINE} strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M37 23 L39 70" stroke={OUTLINE} strokeWidth="1.2" opacity="0.6" />
      {/* Cowl line at the firewall. */}
      <path d="M251 66 L251 96" stroke={OUTLINE} strokeWidth="1.2" opacity="0.5" />

      {/* Horizontal stabiliser, overhanging the tail post the way the
          elevator does. Over the tailcone, since it's outboard of it. */}
      <path
        d="M6 69.5 L56 66.5 Q61 68.5 56 71 L6 73.5 Z"
        fill={BODY}
        stroke={OUTLINE}
        strokeWidth="2"
        strokeLinejoin="round"
      />

      {/* Cabin glass, all tucked under the wing: the raked windshield, the
          door window, and the one rear side window — no back window on a '58. */}
      <path d="M248 65 L225 54.5 L217 54.5 L228 67 Z" fill={GLASS} opacity="0.9" />
      <path d="M213 55.5 L193 55.5 L193 69 L224 69 Z" fill={GLASS} opacity="0.85" />
      <path d="M189 55.5 L172 55.5 Q167 56 169 61 L174 68 L189 68 Z" fill={GLASS} opacity="0.7" />

      {/* The wing, end-on: a rounded leading edge, a sharp trailing edge,
          flat underneath. Cheated a little longer than the true chord, which
          at this size reads as a roof hatch rather than a wing. */}
      <path
        d="M160 51.5 Q198 43.5 222 44.5 Q233 45.5 233 50 Q233 54 223 54 L166 54 Q160 53.5 160 51.5 Z"
        fill={BODY}
        stroke={OUTLINE}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {/* Lift strut, wing to belly. Along with the wing overhead it's the
          whole Cessna tell. */}
      <path d="M201 54 L208 96" stroke={OUTLINE} strokeWidth="3" strokeLinecap="round" />

      {/* Main gear: the spring-steel leg, the tyre, and its fairing over the
          top — pointed aft, tyre showing underneath. */}
      <path d="M197 97 L189 106" stroke={OUTLINE} strokeWidth="4" strokeLinecap="round" />
      <circle cx="187" cy="111" r="7.5" fill={TIRE} />
      <path
        d="M170 108.5 Q177 100 190 101 Q199 102 199 109 Q199 113.5 192 113.5 L180 113.5 Q173 112.5 170 108.5 Z"
        fill={BODY}
        stroke={OUTLINE}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Nose gear, under the firewall. */}
      <path d="M262 95 L264 106" stroke={OUTLINE} strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="264" cy="112.5" r="6" fill={TIRE} />
      <path
        d="M251 110.5 Q256 103.5 266 104.5 Q273 105.5 273 110.5 Q273 114.5 267 114.5 L258 114.5 Q253 113.5 251 110.5 Z"
        fill={BODY}
        stroke={OUTLINE}
        strokeWidth="2"
        strokeLinejoin="round"
      />

      {/* Propeller, sized to the real 76" blade. The faint ellipse is the disc
          it sweeps; the blade on top rotates about the Y axis, which is what a
          prop looks like edge-on: it flattens to a line and swells back out,
          reading as a blur rather than a pinwheel. */}
      <ellipse cx="296" cy="80" rx="4" ry="33" fill={TIRE} opacity="0.12" />
      <g className="animate-prop" style={{ transformBox: "fill-box", transformOrigin: "center" }}>
        <path
          d="M293 47 Q298 62 298 80 Q298 98 293 113 Q303 98 303 80 Q303 62 293 47 Z"
          fill={TIRE}
          opacity="0.8"
        />
      </g>
      <path
        d="M291 73.5 Q302 75.5 305 80 Q302 84.5 291 86.5 Z"
        fill={ORANGE}
        stroke={ORANGE_DARK}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// Tail post → fastback roof → cabin roof → windshield → cowl → chin → flat
// belly → the tailcone sweeping up to the tail post again.
const FUSELAGE =
  "M24 70 L166 52 L224 52 L250 65.5 L283 67.5 Q292 68.5 292 77 L292 85 Q292 93.5 283 94.5 L250 97.5 L178 98.5 L24 80.5 Z";
// The straight tail: leading edge raked aft, squared top, upright rudder. Its
// root sits inside the tailcone so the join is hidden.
const FIN = "M82 64 L52 26 Q49 22 44 22 L27 22 Q20 22 20 28.5 L22 74 Z";

function Cloud({
  top,
  width,
  dur,
  delay,
  opacity,
  rest,
  front,
}: (typeof CLOUDS)[number]) {
  return (
    // Three circles on a flat base, the way every child draws them. White in
    // the day sky, slate at night.
    <svg
      viewBox="18 0 84 48"
      aria-hidden="true"
      className={`absolute left-0 h-auto animate-cloud-pass fill-white motion-reduce:left-[var(--rest)]
        dark:fill-slate-600 ${front ? "z-[3]" : ""}`}
      style={{
        top,
        width,
        opacity,
        animationDuration: dur,
        animationDelay: delay,
        ["--rest" as string]: rest,
      }}
    >
      <circle cx="36" cy="30" r="18" />
      <circle cx="60" cy="22" r="22" />
      <circle cx="86" cy="32" r="16" />
      <rect x="30" y="32" width="62" height="16" rx="8" />
    </svg>
  );
}

// A departure board in miniature. The first line is rendered as plain text
// (so the server and the first paint agree, and a short load never sees a
// half-flipped board); after that each cell that differs clatters through a
// few throwaway letters and settles, left to right.
function SplitFlapBoard() {
  // `n` counts a cell's flips; it's part of the key, so each new letter
  // remounts the cell and replays the flap.
  const [cells, setCells] = useState(() => [...MESSAGES[0]].map((ch) => ({ ch, n: 0 })));

  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (fn: () => void, ms: number) => {
      const t = setTimeout(() => {
        timers.delete(t);
        fn();
      }, ms);
      timers.add(t);
    };
    const put = (cell: number, ch: string) =>
      setCells((prev) => prev.map((c, i) => (i === cell ? { ch, n: c.n + 1 } : c)));

    let index = 0;
    const interval = setInterval(() => {
      const from = MESSAGES[index];
      index = (index + 1) % MESSAGES.length;
      const to = MESSAGES[index];
      for (const cell of changedCells(from, to)) {
        const steps = reduced ? 0 : scrambleSteps(cell);
        for (let s = 0; s < steps; s++) {
          later(() => put(cell, FLAP_CHARS[Math.floor(Math.random() * FLAP_CHARS.length)]), s * FLAP_MS);
        }
        later(() => put(cell, to[cell]), steps * FLAP_MS);
      }
    }, MESSAGE_MS);

    return () => {
      clearInterval(interval);
      timers.forEach(clearTimeout);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="relative z-[4] flex gap-1 rounded-xl bg-[#0e0e10] p-2.5 shadow-lg [perspective:400px]"
    >
      {cells.map((cell, i) => (
        <span
          key={`${i}-${cell.n}`}
          className={`relative h-9 w-6 rounded bg-[#232327] text-center font-mono text-xl font-bold
            leading-9 text-[#f4efe2] after:absolute after:inset-x-0 after:top-1/2 after:h-px
            after:bg-[#0e0e10] ${cell.n > 0 ? "animate-flap" : ""}`}
        >
          {cell.ch}
        </span>
      ))}
    </div>
  );
}
