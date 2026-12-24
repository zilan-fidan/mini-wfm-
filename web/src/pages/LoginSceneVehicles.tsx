import { useEffect, useId, useRef } from 'react';
import departingVan from '../assets/login-departing-van.webp';
import serviceVan from '../assets/login-service-van.webp';

/*
 * Giriş sahnesindeki araçlar. Yol çizgisini (görselin 1182x1330 piksel koordinatlarında) izler;
 * aracın burnu her an yolun teğetine döner. İki görsel var: yokuş yukarı giderken arkadan,
 * aşağı gelirken önden görünüm. Sola giderken aynalanır, kalan açı farkı hafif döndürmeyle kapanır.
 */

type SpriteKey = 'rear' | 'front';

// Görsellerin kendi burun yönü (ekran açısı, derece; y aşağı pozitif)
const SPRITES: Record<SpriteKey, { href: string; heading: number }> = {
  rear: { href: departingVan, heading: -30 },
  front: { href: serviceVan, heading: 22 },
};
const SPRITE_KEYS = Object.keys(SPRITES) as SpriteKey[];

// Görsel 300x200; tekerleklerin yere değdiği nokta (150, 180)
const IMG_W = 300;
const IMG_H = 200;
const ANCHOR_X = 150;
const ANCHOR_Y = 180;

type Route = {
  d: string;
  duration: number; // ms; pingpong'da tek yön süresi
  offset: number; // ms; başlangıç fazı
  mode: 'loop' | 'pingpong';
};

const ROUTES: Route[] = [
  {
    // Üst yol: soldan depoya, belirip kaybolarak
    d: 'M11 872 L23 871.1 L35 867.4 L47 861.3 L59 855 L71 849.1 L83 843.6 L95 838.4 L107 833.1 L119 828.1 L131 823.6 L143 819.1 L155 815 L167 811.1 L179 807.4 L191 804 L203 801 L215 798 L227 795.3 L239 792.7 L251 790.4 L263 788.1 L275 786 L287 784 L299 782.1 L311 780.4 L323 778.7 L335 777.3 L347 775.7 L359 774.3 L371 772.9 L383 771.6 L395 770.3 L407 768.7 L419 767.3 L431 765.6 L443 763.9 L455 761.9 L467 759.6 L479 757 L491 753.4 L500 748',
    duration: 7000,
    offset: 3000,
    mode: 'loop',
  },
  {
    // Alt yol: trafoya doğru gidip geri döner
    d: 'M603 1106.7 L615 1098.7 L627 1089.7 L639 1079.6 L651 1068.1 L663 1057.1 L675 1047.1 L687 1038 L699 1030.1 L711 1023.4 L723 1017.6 L735 1012.6 L747 1007.9 L759 1003.7 L771 1000 L783 996.4 L795 993 L807 990 L819 987 L831 984 L843 981 L855 978 L867 975 L879 972 L891 969 L903 966 L915 963 L927 960 L939 956.9 L951 953.3 L963 949.3 L975 944.7 L987 939 L999 933',
    duration: 10000,
    offset: 5000,
    mode: 'pingpong',
  },
];

const MAX_TILT = 22; // görsel en fazla bu kadar döndürülür; fazlası 3B görünümü bozar
const TILT_FACTOR = 0.8;
const TURN_FADE = 0.08; // pingpong dönüşünde görünüm geçişi (bacak oranı)

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const wrapDeg = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;

// Uzaktaki araç daha küçük: yol üzerindeki y'ye göre genişlik (sahne pikseli)
const widthAtDepth = (y: number) => 130 + 0.172 * (y - 782);

type Look = { sprite: SpriteKey; mirror: boolean; tilt: number };

function lookFor(angle: number): Look {
  const sprite: SpriteKey = Math.sin((angle * Math.PI) / 180) < 0 ? 'rear' : 'front';
  const mirror = Math.cos((angle * Math.PI) / 180) < 0;
  const base = mirror ? 180 - SPRITES[sprite].heading : SPRITES[sprite].heading;
  const tilt = clamp(wrapDeg(angle - base) * TILT_FACTOR, -MAX_TILT, MAX_TILT);
  return { sprite, mirror, tilt };
}

export default function LoginSceneVehicles() {
  const shadowId = `login-van-shadow-${useId().replace(/[^\w-]/g, '')}`;
  const pathRefs = useRef<(SVGPathElement | null)[]>([]);
  const vehicleRefs = useRef<(SVGGElement | null)[]>([]);
  const spriteRefs = useRef<Record<string, SVGGElement | null>>({});

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lengths = pathRefs.current.map((p) => p?.getTotalLength() ?? 0);
    let frame = 0;

    const render = (now: number) => {
      ROUTES.forEach((route, i) => {
        const path = pathRefs.current[i];
        const vehicle = vehicleRefs.current[i];
        if (!path || !vehicle) return;
        const len = lengths[i];

        const cycle = route.mode === 'pingpong' ? route.duration * 2 : route.duration;
        const t = reduced ? 0.45 : (((now + route.offset) % cycle) + cycle) % cycle / route.duration;

        let u: number; // bacak içi ilerleme 0..1
        let forward = true;
        let s: number; // yol üzerinde 0..1
        let opacity = 1;
        if (route.mode === 'pingpong') {
          forward = t < 1;
          u = forward ? t : t - 1;
          const eased = (1 - Math.cos(Math.PI * u)) / 2; // uçlarda yavaşlar
          s = forward ? eased : 1 - eased;
        } else {
          u = t;
          s = t;
          opacity = reduced ? 1 : smoothstep(0, 0.12, t) * (1 - smoothstep(0.88, 1, t));
        }

        const at = s * len;
        const p = path.getPointAtLength(at);
        const a = path.getPointAtLength(clamp(at - 3, 0, len));
        const b = path.getPointAtLength(clamp(at + 3, 0, len));
        let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        if (!forward) angle += 180;

        // Dönüş anında önceki yönün görünümünden yenisine geçiş
        const looks: { look: Look; weight: number }[] = [{ look: lookFor(angle), weight: 1 }];
        if (route.mode === 'pingpong' && !reduced && u < TURN_FADE) {
          const w = smoothstep(0, TURN_FADE, u);
          looks[0].weight = w;
          looks.push({ look: lookFor(angle + 180), weight: 1 - w });
        }

        const k = widthAtDepth(p.y) / IMG_W;
        vehicle.style.opacity = String(opacity);
        for (const key of SPRITE_KEYS) {
          const el = spriteRefs.current[`${i}-${key}`];
          if (!el) continue;
          const match = looks
            .filter((l) => l.look.sprite === key)
            .sort((x, y) => y.weight - x.weight)[0];
          if (!match) {
            el.style.opacity = '0';
            continue;
          }
          const { mirror, tilt } = match.look;
          el.style.opacity = String(match.weight);
          el.setAttribute(
            'transform',
            `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${tilt.toFixed(2)}) scale(${(mirror ? -k : k).toFixed(4)} ${k.toFixed(4)})`,
          );
        }
      });
      if (!reduced) frame = requestAnimationFrame(render);
    };

    frame = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <svg className="login-scene__vehicles" viewBox="0 0 1182 1330" preserveAspectRatio="none">
      <defs>
        <filter id={shadowId} x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="7" stdDeviation="6" floodColor="#100f33" floodOpacity="0.66" />
        </filter>
      </defs>
      {ROUTES.map((route, i) => (
        <g key={route.d}>
          <path
            ref={(el) => {
              pathRefs.current[i] = el;
            }}
            d={route.d}
            fill="none"
            stroke="none"
          />
          <g
            ref={(el) => {
              vehicleRefs.current[i] = el;
            }}
            filter={`url(#${shadowId})`}
            style={{ opacity: 0 }}
          >
            {SPRITE_KEYS.map((key) => (
              <g
                key={key}
                ref={(el) => {
                  spriteRefs.current[`${i}-${key}`] = el;
                }}
                style={{ opacity: 0 }}
              >
                <image
                  href={SPRITES[key].href}
                  x={-ANCHOR_X}
                  y={-ANCHOR_Y}
                  width={IMG_W}
                  height={IMG_H}
                />
              </g>
            ))}
          </g>
        </g>
      ))}
    </svg>
  );
}
