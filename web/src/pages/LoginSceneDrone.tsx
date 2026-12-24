import { useEffect, useId, useRef } from 'react';

/*
 * Hat denetim dronu: sağdan gelir, direklerin tepesinde durup hattı tarar,
 * her direkte "kontrol edildi" işareti bırakır ve uzaklaşır. Koordinatlar sahne görselinin
 * 1182x1330 pikseli üzerindedir.
 */

type Point = [number, number];

// Direklerin tepesi (görselden ölçüldü) ve drone'un taramada durduğu nokta
const POLES: { top: Point; hover: Point }[] = [
  { top: [1107, 513], hover: [1107, 484] },
  { top: [923, 560], hover: [923, 531] },
  { top: [813, 607], hover: [813, 578] },
];

type Leg = { to: Point; dur: number; scan?: number };

const START: Point = [1260, 430];
const PLAN: Leg[] = [
  { to: POLES[0].hover, dur: 2400 },
  { to: POLES[0].hover, dur: 1800, scan: 0 },
  { to: POLES[1].hover, dur: 2000 },
  { to: POLES[1].hover, dur: 1800, scan: 1 },
  { to: POLES[2].hover, dur: 1500 },
  { to: POLES[2].hover, dur: 1800, scan: 2 },
  { to: [880, 440], dur: 1800 },
  { to: [1280, 360], dur: 2600 },
  { to: START, dur: 2200 }, // görüş dışında bekleme
];
const TOTAL = PLAN.reduce((sum, leg) => sum + leg.dur, 0);

// Her direğin "kontrol edildi" işaretinin görünür olduğu zaman aralığı (döngü içinde)
const CHECK_WINDOWS = PLAN.reduce<{ at: number; windows: [number, number][] }>(
  (acc, leg) => {
    const end = acc.at + leg.dur;
    if (leg.scan !== undefined) acc.windows[leg.scan] = [end - leg.dur * 0.3, end + 1400];
    return { at: end, windows: acc.windows };
  },
  { at: 0, windows: [] },
).windows;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function positionAt(time: number) {
  let t = ((time % TOTAL) + TOTAL) % TOTAL;
  let from = START;
  for (const leg of PLAN) {
    if (t < leg.dur) {
      const k = ease(t / leg.dur);
      return {
        x: from[0] + (leg.to[0] - from[0]) * k,
        y: from[1] + (leg.to[1] - from[1]) * k,
        scan: leg.scan,
        scanProgress: t / leg.dur,
      };
    }
    t -= leg.dur;
    from = leg.to;
  }
  return { x: START[0], y: START[1], scan: undefined, scanProgress: 0 };
}

export default function LoginSceneDrone() {
  const beamId = `login-drone-beam-${useId().replace(/[^\w-]/g, '')}`;
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const drone = svg.querySelector<SVGGElement>('.login-drone__body');
    const beam = svg.querySelector<SVGGElement>('.login-drone__beam');
    const checks = [...svg.querySelectorAll<SVGGElement>('.login-drone__check')];
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const origin = performance.now();
    let frame = 0;

    const render = (now: number) => {
      // Hareketi azaltılmışsa ortadaki direkte tarama anında sabit kalır
      const time = reduced ? 2400 + 1800 + 2000 + 900 : now - origin;
      const p = positionAt(time);
      const prev = positionAt(time - 60);
      const vx = (p.x - prev.x) / 0.06; // px/sn
      const tilt = clamp(vx * 0.05, -14, 14); // gidiş yönüne eğilir
      const bob = reduced ? 0 : Math.sin(time / 420) * 2.5;

      drone?.setAttribute('transform', `translate(${p.x.toFixed(1)} ${(p.y + bob).toFixed(1)}) rotate(${tilt.toFixed(2)})`);

      const scanning = p.scan !== undefined;
      const beamOpacity = scanning ? Math.min(1, p.scanProgress * 5, (1 - p.scanProgress) * 5) : 0;
      if (beam) beam.style.opacity = beamOpacity.toFixed(3);

      // Taraması biten direkte kısa süre "kontrol edildi" işareti
      const cycle = ((time % TOTAL) + TOTAL) % TOTAL;
      checks.forEach((check, i) => {
        const [from, to] = CHECK_WINDOWS[i];
        check.classList.toggle('is-visible', cycle >= from && cycle < to);
      });

      if (!reduced) frame = requestAnimationFrame(render);
    };

    frame = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <svg ref={svgRef} className="login-scene__layer login-drone" viewBox="0 0 1182 1330" preserveAspectRatio="none">
      <defs>
        <linearGradient id={beamId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#7ffcf2" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#5ef2e6" stopOpacity="0" />
        </linearGradient>
      </defs>

      {POLES.map((pole, i) => (
        <g key={i} className="login-drone__check" transform={`translate(${pole.top[0]} ${pole.top[1]})`}>
          <circle className="login-drone__check-ring" r="11" />
          <circle className="login-drone__check-dot" r="8" />
          <path d="M-3.6 0.2 L-1 2.8 L3.8 -2.4" />
        </g>
      ))}

      <g className="login-drone__body" transform={`translate(${START[0]} ${START[1]})`}>
        <g className="login-drone__beam" style={{ opacity: 0 }}>
          <path className="login-drone__cone" d="M-4 9 L-24 46 L24 46 L4 9 Z" fill={`url(#${beamId})`} />
          <rect className="login-drone__scanline" x="-22" y="0" width="44" height="2" rx="1" />
        </g>
        <path className="login-drone__arm" d="M-24 -3 H24" />
        <path className="login-drone__arm" d="M-21 -3 V-7 M21 -3 V-7" />
        <ellipse className="login-drone__rotor" cx="-21" cy="-8" rx="11" ry="2.2" />
        <ellipse className="login-drone__rotor login-drone__rotor--late" cx="21" cy="-8" rx="11" ry="2.2" />
        <rect className="login-drone__hull" x="-11" y="-7" width="22" height="12" rx="5" />
        <circle className="login-drone__lens" cx="0" cy="7" r="3.2" />
        <circle className="login-drone__nav login-drone__nav--port" cx="-14" cy="1" r="1.7" />
        <circle className="login-drone__nav login-drone__nav--starboard" cx="14" cy="1" r="1.7" />
      </g>
    </svg>
  );
}
