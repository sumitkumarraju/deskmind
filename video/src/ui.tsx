/* oxlint-disable react/only-export-components -- Remotion helpers, rendered headless; no fast refresh here. */
// Shared look of the film: warm paper tones, kinetic type, a highlighter pen, a mouse pointer and the
// camera that moves over real app captures. All times are seconds on the film's global clock.
import type { CSSProperties, ReactNode } from 'react';
import { Easing, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { loadFont as loadGeist } from '@remotion/google-fonts/Geist';
import T from './timeline.json';

export const FPS = T.fps;
export const C = { ink: '#1d1713', muted: '#7a6a5f', paper: '#fbf4ec', accent: '#e8632a', marker: '#ffc56b' };
const geist = loadGeist('normal', { weights: ['400', '500', '600'], subsets: ['latin'] });
export const SANS = `${geist.fontFamily}, system-ui, sans-serif`;
export const OUT = Easing.bezier(0.16, 1, 0.3, 1);
export const INOUT = Easing.bezier(0.7, 0, 0.2, 1);
export const SOFT = Easing.bezier(0.45, 0, 0.15, 1);

type Line = keyof typeof T.cues;
export const at = (id: Line) => T.cues[id].at;
export const end = (id: Line) => T.cues[id].end;
/** When the narrator says this word (the nth time in that line). */
export function word(id: Line, w: string, nth = 0): number {
  const hits = T.cues[id].words.filter((x) => (x[0] as string).startsWith(w));
  if (!hits[nth]) throw new Error(`"${w}" is not in line ${id}`);
  return hits[nth][1] as number;
}

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
export const useT = () => useCurrentFrame() / FPS;
export const ramp = (t: number, from: number, dur: number, ease = OUT) => interpolate(t, [from, from + dur], [0, 1], { ...clamp, easing: ease });
export const mix = (a: number, b: number, p: number) => a + (b - a) * p;

/** Words rise out of a soft blur, one after another. `mark` gives word indexes the pen goes over. */
export function Words({ text, from, per = 0.07, size = 96, weight = 600, color = C.ink, mark, markAt, accent = [], style, tracking = -0.045 }: {
  text: string; from: number; per?: number; size?: number; weight?: number; color?: string; mark?: [number, number]; markAt?: number; accent?: number[]; style?: CSSProperties; tracking?: number;
}) {
  const t = useT();
  const words = text.split(' ');
  const span = (i: number) => {
    const p = ramp(t, from + i * per, 0.8);
    return (
      <span key={i} style={{ display: 'inline-block', whiteSpace: 'pre', opacity: p, transform: `translateY(${(1 - p) * 0.5}em) rotate(${(1 - p) * 2}deg)`, filter: `blur(${(1 - p) * 12}px)`, color: accent.includes(i) ? C.accent : undefined }}>
        {words[i]}
        {i < words.length - 1 ? ' ' : ''}
      </span>
    );
  };
  const [a, b] = mark ?? [words.length, words.length];
  const p = ramp(t, markAt ?? 0, 0.7, SOFT);
  return (
    <div style={{ fontFamily: SANS, fontSize: size, fontWeight: weight, letterSpacing: `${tracking}em`, lineHeight: 1.08, color, ...style }}>
      {words.slice(0, a).map((_, i) => span(i))}
      {mark && (
        <span style={{ position: 'relative', display: 'inline-block', whiteSpace: 'nowrap' }}>
          <Pen p={p} style={{ left: '-0.12em', right: '-0.12em', top: '0.1em', bottom: '-0.02em' }} />
          <span style={{ position: 'relative' }}>{words.slice(a, b).map((_, i) => span(a + i))}</span>
        </span>
      )}
      {words.slice(b).map((_, i) => span(b + i))}
    </div>
  );
}

/** One stroke of a highlighter pen, drawn from left to right. */
function Pen({ p, style, blend }: { p: number; style: CSSProperties; blend?: boolean }) {
  if (p <= 0) return null;
  return (
    <span
      style={{
        position: 'absolute', display: 'block', ...style,
        clipPath: `inset(-10% ${(1 - p) * 100}% -10% 0)`,
        background: `linear-gradient(94deg, #ffb347 0%, ${C.marker} 8%, #ffd08a 55%, ${C.marker} 92%, #ffae3d 100%)`,
        borderRadius: '0.35em 0.5em 0.3em 0.55em / 0.6em 0.4em 0.7em 0.45em',
        transform: 'skewX(-5deg) rotate(-0.35deg)',
        mixBlendMode: blend ? 'multiply' : undefined,
      }}
    />
  );
}

export type Box = number[]; // x1, y1, x2, y2 in CSS pixels of the 1440 x 900 page
export type Mark = { box: Box; from: number; dur?: number; until?: number };
export type Hover = { box: Box; from: number; until: number; radius?: number; lift?: number };
export type Cam = { t: number; x: number; y: number; z: number };
export type Point = { t: number; x: number; y: number; click?: boolean };
export type Screen = { t: number; src: string };

function along<K extends { t: number }>(keys: K[], t: number, pick: (k: K) => number[]): number[] {
  if (t <= keys[0].t) return pick(keys[0]);
  for (let i = 0; i < keys.length - 1; i++) {
    if (t <= keys[i + 1].t) {
      const p = SOFT((t - keys[i].t) / (keys[i + 1].t - keys[i].t));
      const a = pick(keys[i]), b = pick(keys[i + 1]);
      return a.map((v, j) => mix(v, b[j], p));
    }
  }
  return pick(keys[keys.length - 1]);
}

/**
 * A window with the real app in it. The camera (`cams`) says which page point sits in the middle of the
 * frame and how large; screens cross-fade at clicks; the pen marks text; things under the pointer lift.
 */
export function AppWindow({ screens, cams, marks = [], hovers = [], pointer = [], tilt = 0, children, center = [960, 540] }: {
  screens: Screen[]; cams: Cam[]; marks?: Mark[]; hovers?: Hover[]; pointer?: Point[]; tilt?: number; children?: ReactNode; center?: [number, number];
}) {
  const t = useT();
  const [x, y, z] = along(cams, t, (k) => [k.x, k.y, Math.log(k.z)]);
  const s = Math.exp(z);
  let now = 0;
  screens.forEach((q, i) => { if (t >= q.t) now = i; });
  const fade = now ? ramp(t, screens[now].t, 0.32, SOFT) : 1;
  const src = (i: number) => staticFile(`film/${screens[i].src}.png`);
  return (
    <div style={{ position: 'absolute', inset: 0, perspective: 2400 }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: 1440, height: 900, transformOrigin: '0 0', transform: `translate(${center[0] - x * s}px, ${center[1] - y * s}px) scale(${s}) rotateX(${tilt}deg)` }}>
        <div style={{ position: 'absolute', inset: 0, borderRadius: 18, overflow: 'hidden', background: '#eef1f2', boxShadow: '0 0 0 1px rgb(80 40 15 / 0.1), 0 50px 110px -30px rgb(110 50 15 / 0.45), 0 14px 34px -12px rgb(110 50 15 / 0.22)' }}>
          {now > 0 && fade < 1 && <Img src={src(now - 1)} style={{ position: 'absolute', width: 1440, height: 900 }} />}
          <Img src={src(now)} style={{ position: 'absolute', width: 1440, height: 900, opacity: fade }} />
          {hovers.map((h, i) => {
            // It keeps the screen it was lifted from, and goes with that screen when a click changes it.
            let own = 0;
            screens.forEach((q, j) => { if (h.from + 0.1 >= q.t) own = j; });
            const p = ramp(t, h.from, 0.35) * (1 - ramp(t, h.until, own === now ? 0.35 : 0.14, SOFT));
            if (p <= 0 || (own !== now && fade >= 0.6)) return null;
            const [x1, y1, x2, y2] = h.box;
            return (
              <div key={i} style={{ position: 'absolute', left: x1, top: y1, width: x2 - x1, height: y2 - y1, borderRadius: h.radius ?? 12, overflow: 'hidden', transform: `translateY(${-3 * p}px) scale(${1 + (h.lift ?? 0.05) * p})`, boxShadow: `0 ${16 * p}px ${34 * p}px -10px rgb(110 50 15 / ${0.45 * p}), 0 0 0 1px rgb(110 50 15 / ${0.08 * p})` }}>
                <Img src={src(own)} style={{ position: 'absolute', left: -x1, top: -y1, width: 1440, height: 900, maxWidth: 'none' }} />
              </div>
            );
          })}
          {marks.map((m, i) => {
            const p = ramp(t, m.from, m.dur ?? 0.6, SOFT);
            const gone = m.until === undefined ? 0 : ramp(t, m.until, 0.3, SOFT);
            const [x1, y1, x2, y2] = m.box;
            return <Pen key={i} blend p={p} style={{ left: x1 - 5, top: y1 - 1, width: x2 - x1 + 10, height: y2 - y1 + 2, opacity: 1 - gone }} />;
          })}
        </div>
        {pointer.length > 0 && <Pointer keys={pointer} t={t} s={s} />}
      </div>
      {children}
    </div>
  );
}

function Pointer({ keys, t, s }: { keys: Point[]; t: number; s: number }) {
  const [x, y] = along(keys, t, (k) => [k.x, k.y]);
  const show = ramp(t, keys[0].t, 0.4);
  const clicks = keys.filter((k) => k.click).map((k) => k.t);
  const press = Math.max(0, ...clicks.map((c) => interpolate(t, [c - 0.1, c, c + 0.18], [0, 1, 0], clamp)));
  const size = 44 / s;
  return (
    <>
      {clicks.map((c) => {
        const p = ramp(t, c, 0.6);
        if (p <= 0 || p >= 1) return null;
        const k = keys.find((q) => q.t === c)!;
        const d = (120 * p) / s;
        return <div key={c} style={{ position: 'absolute', left: k.x - d / 2, top: k.y - d / 2, width: d, height: d, borderRadius: '50%', background: `rgb(232 99 42 / ${0.35 * (1 - p)})` }} />;
      })}
      <svg viewBox="0 0 24 24" width={size} height={size} style={{ position: 'absolute', left: x - size * 0.2, top: y - size * 0.12, opacity: show, transform: `scale(${1 - 0.16 * press})`, transformOrigin: '20% 12%', filter: 'drop-shadow(0 2px 3px rgb(40 20 5 / 0.35))' }}>
        <path d="M5 2.8v16.4l4.3-4 2.7 6.2 2.9-1.3-2.7-6h5.9z" fill="#1a1512" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    </>
  );
}

/** The short line at the bottom of the frame that names the step. */
export function Title({ text, from, until, accent }: { text: string; from: number; until: number; accent?: number[] }) {
  const t = useT();
  const p = ramp(t, from, 0.7);
  const q = ramp(t, until, 0.4, SOFT);
  if (p <= 0 || q >= 1) return null;
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 58, display: 'flex', justifyContent: 'center', opacity: p * (1 - q), transform: `translateY(${(1 - p) * 40 + q * 20}px)` }}>
      <div style={{ padding: '20px 40px 22px', borderRadius: 999, background: 'linear-gradient(180deg, rgb(255 255 255 / 0.86), rgb(255 246 238 / 0.74))', backdropFilter: 'blur(26px) saturate(160%)', boxShadow: 'inset 0 1.5px 0 #fff, inset 0 0 0 1px rgb(255 255 255 / 0.7), 0 24px 60px -18px rgb(110 50 15 / 0.5)' }}>
        <Words text={text} from={from + 0.05} size={50} per={0.05} tracking={-0.035} accent={accent} />
      </div>
    </div>
  );
}

export function LogoTile({ size, p = 1 }: { size: number; p?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" style={{ overflow: 'visible' }}>
      <rect width="32" height="32" rx="7.5" fill="#1b1714" />
      <g transform="translate(4.4 4.2) scale(.95)">
        <path d="M15 4.5H8.5A4.5 4.5 0 0 0 4 9v5a4.5 4.5 0 0 0 4.5 4.5H9v2.75l3.75-2.75H15" stroke="#f3eee9" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="44" strokeDashoffset={44 * (1 - Math.min(1, p * 1.4))} />
        <rect x="16" y={8.75 - 9 * (1 - ramp(p, 0.45, 0.55))} width="5.5" height="5.5" rx="1.6" fill="#f0752f" opacity={ramp(p, 0.4, 0.2)} />
      </g>
    </svg>
  );
}
