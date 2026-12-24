import { useEffect, useRef } from 'react';

/*
 * Giriş sahnesinde iş emri döngüsü (temsilidir, canlı veriye bağlı değildir):
 * sahada bir iş emri açılır → en yakın boştaki ekip atanır → rota çizilir → ekip yola çıkar →
 * iş yapılır → tamamlanır. Koordinatlar sahne görselinin 1182x1330 pikseli üzerindedir.
 */

type Point = [number, number];

// Görselde boş zemine denk gelen iş noktaları
const SITES: Point[] = [
  [150, 832], [300, 792], [700, 742], [760, 862], [640, 962], [880, 958],
  [660, 1072], [240, 1236], [530, 905], [1100, 1262], [420, 1250],
];

const TEAMS: { label: string; start: Point; delay: number }[] = [
  { label: 'Ekip A', start: [414, 742], delay: 600 },
  { label: 'Ekip B', start: [960, 872], delay: 3600 },
];

// Aşama süreleri (ms)
const NEW = 900; // iş emri belirdi, atama bekliyor
const ASSIGN = 650; // rota çiziliyor
const WORK = 2000;
const DONE = 1300;

type Phase = 'new' | 'assigned' | 'travel' | 'work' | 'done' | 'idle';

const PHASE_LABEL: Record<Phase, string> = {
  new: 'Yeni iş emri',
  assigned: 'Ekip atandı',
  travel: 'Ekip yolda',
  work: 'Çalışılıyor',
  done: 'Tamamlandı',
  idle: '',
};

type Job = {
  from: Point;
  to: Point;
  site: number;
  start: number;
  travel: number;
  idle: number;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Uçuş yayı gibi yukarı kavisli rota
function routePath(from: Point, to: Point) {
  const [x1, y1] = from;
  const [x2, y2] = to;
  const lift = Math.min(140, dist(from, to) * 0.28);
  return `M${x1} ${y1} Q${(x1 + x2) / 2} ${(y1 + y2) / 2 - lift} ${x2} ${y2}`;
}

type TeamRefs = {
  team: SVGGElement | null;
  job: SVGGElement | null;
  label: SVGTextElement | null;
  progress: SVGCircleElement | null;
  route: SVGPathElement | null;
  routeBase: SVGPathElement | null;
  trail: SVGPathElement | null;
};

export default function LoginSceneDispatch() {
  const refs = useRef<TeamRefs[]>(
    TEAMS.map(() => ({ team: null, job: null, label: null, progress: null, route: null, routeBase: null, trail: null })),
  );

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const positions: Point[] = TEAMS.map((t) => t.start);
    const busy = new Set<number>();
    const jobs: (Job | null)[] = TEAMS.map(() => null);
    const phases: Phase[] = TEAMS.map(() => 'idle');
    const last: Point[] = TEAMS.map((t) => t.start); // ekibin son çizildiği nokta

    const startJob = (i: number, now: number) => {
      const from = positions[i];
      // Boştaki en yakın birkaç noktadan biri: "en yakın ekip" ataması gibi
      const free = SITES.map((p, k) => ({ p, k }))
        .filter(({ p, k }) => !busy.has(k) && dist(p, from) > 90)
        .sort((a, b) => dist(a.p, from) - dist(b.p, from))
        .slice(0, 4);
      const pick = free[Math.floor(Math.random() * free.length)];
      busy.add(pick.k);
      const travel = clamp((dist(from, pick.p) / 240) * 1000, 1300, 3000);
      jobs[i] = { from, to: pick.p, site: pick.k, start: now, travel, idle: 700 + Math.random() * 900 };

      const r = refs.current[i];
      const d = routePath(from, pick.p);
      r.route?.setAttribute('d', d);
      r.routeBase?.setAttribute('d', d);
      r.trail?.setAttribute('d', d);
      r.job?.setAttribute('transform', `translate(${pick.p[0]} ${pick.p[1]})`);
    };

    const setPhase = (i: number, phase: Phase) => {
      if (phases[i] === phase) return;
      phases[i] = phase;
      const r = refs.current[i];
      r.job?.setAttribute('data-phase', phase);
      if (r.label) r.label.textContent = PHASE_LABEL[phase];
    };

    const render = (now: number) => {
      TEAMS.forEach((team, i) => {
        const r = refs.current[i];
        let job = jobs[i];
        if (!job) {
          if (now < team.delay && !reduced) {
            r.team?.setAttribute('transform', `translate(${team.start[0]} ${team.start[1]})`);
            return;
          }
          startJob(i, now);
          job = jobs[i]!;
          // Hareketi azaltılmışsa sahne iş başında, sabit kalır
          if (reduced) job.start = now - (NEW + ASSIGN + job.travel + WORK * 0.6);
        }

        const t = now - job.start;
        const tTravel = NEW + ASSIGN;
        const tWork = tTravel + job.travel;
        const tDone = tWork + WORK;
        const tIdle = tDone + DONE;

        if (t >= tIdle + job.idle) {
          positions[i] = last[i];
          busy.delete(job.site);
          jobs[i] = null;
          setPhase(i, 'idle');
          return;
        }

        const phase: Phase =
          t < NEW ? 'new' : t < tTravel ? 'assigned' : t < tWork ? 'travel' : t < tDone ? 'work' : t < tIdle ? 'done' : 'idle';
        setPhase(i, phase);

        // İş emri işaretinin görünürlüğü
        const jobOpacity = t < 300 ? t / 300 : t > tIdle - 400 ? clamp((tIdle - t) / 400, 0, 1) : 1;
        if (r.job) r.job.style.opacity = String(jobOpacity);

        // Rota: atamada çizilir, tamamlanınca söner
        const draw = clamp((t - NEW) / ASSIGN, 0, 1);
        const routeOpacity = t < tDone ? 1 : clamp(1 - (t - tDone) / 500, 0, 1);
        if (r.routeBase) {
          r.routeBase.style.strokeDashoffset = String(100 - ease(draw) * 100);
          r.routeBase.style.opacity = String(routeOpacity * 0.55);
        }
        if (r.route) r.route.style.opacity = String(draw >= 1 ? routeOpacity : 0);

        // Ekip rotada ilerler, iş emri işaretini örtmemek için hemen önünde durur; geçtiği yol parlar
        const len = r.route?.getTotalLength() ?? 0;
        const stop = len > 80 ? (len - 50) / len : 1;
        const travelled = ease(clamp((t - tTravel) / job.travel, 0, 1)) * stop;
        if (r.trail) {
          r.trail.style.strokeDasharray = `${travelled * 100} 100`;
          r.trail.style.opacity = String(routeOpacity);
        }
        const p = r.route && len ? r.route.getPointAtLength(travelled * len) : { x: job.from[0], y: job.from[1] };
        last[i] = [p.x, p.y];
        r.team?.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);

        if (r.progress) {
          const work = phase === 'work' ? clamp((t - tWork) / WORK, 0, 1) : phase === 'done' ? 1 : 0;
          r.progress.style.strokeDashoffset = String(100 - work * 100);
        }
      });
      if (!reduced) frame = requestAnimationFrame(render);
    };

    let frame = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <svg className="login-scene__layer login-dispatch" viewBox="0 0 1182 1330" preserveAspectRatio="none">
      {TEAMS.map((team, i) => {
        const r = refs.current[i];
        return (
          <g key={team.label}>
            <path ref={(el) => void (r.routeBase = el)} className="login-dispatch__route-base" pathLength={100} />
            <path ref={(el) => void (r.route = el)} className="login-dispatch__route" />
            <path ref={(el) => void (r.trail = el)} className="login-dispatch__trail" pathLength={100} />

            <g ref={(el) => void (r.job = el)} className="login-dispatch__job" data-phase="idle" style={{ opacity: 0 }}>
              <circle className="login-dispatch__ripple" r="16" />
              <circle className="login-dispatch__ripple login-dispatch__ripple--late" r="16" />
              <circle className="login-dispatch__burst" r="16" />
              <circle className="login-dispatch__track" r="20" />
              <circle
                ref={(el) => void (r.progress = el)}
                className="login-dispatch__progress"
                r="20"
                pathLength={100}
                transform="rotate(-90)"
              />
              <circle className="login-dispatch__core" r="13" />
              <path className="login-dispatch__icon login-dispatch__icon--alert" d="M0 -7 V2 M0 6.5 V6.6" />
              <path className="login-dispatch__icon login-dispatch__icon--work" d="M1.5 -7.5 L-4.5 1 H0 L-1.5 7.5 L4.5 -1 H0 Z" />
              <path className="login-dispatch__icon login-dispatch__icon--done" d="M-6 0.5 L-1.8 4.6 L6 -4" />
              <g className="login-dispatch__chip" transform="translate(0 42)">
                <rect x="-56" y="-13" width="112" height="26" rx="13" />
                <text ref={(el) => void (r.label = el)} y="5" textAnchor="middle" />
              </g>
            </g>

            <g ref={(el) => void (r.team = el)} className="login-dispatch__team">
              <circle className="login-dispatch__team-halo" r="15" />
              <circle className="login-dispatch__team-dot" r="14" />
              <circle className="login-dispatch__team-glyph" cx="0" cy="-3.6" r="3.6" />
              <path className="login-dispatch__team-glyph" d="M-6.4 7.4 a6.4 6.2 0 0 1 12.8 0 z" />
              <g className="login-dispatch__team-tag" transform="translate(0 -26)">
                <rect x="-26" y="-9" width="52" height="18" rx="9" />
                <text y="4.5" textAnchor="middle">
                  {team.label}
                </text>
              </g>
            </g>
          </g>
        );
      })}
    </svg>
  );
}
