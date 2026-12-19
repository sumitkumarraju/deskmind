/* oxlint-disable react/only-export-components -- Remotion helpers, rendered headless; no fast refresh here. */
// Shared look for the launch film: brand tokens (from src/index.css, dark theme), kinetic type,
// liquid glass, the screenshot camera and its spotlight rings.
import type { CSSProperties, ReactNode } from 'react';
import { Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { loadFont as loadGeist } from '@remotion/google-fonts/Geist';
import { loadFont as loadGeistMono } from '@remotion/google-fonts/GeistMono';
import { loadFont as loadDeva } from '@remotion/google-fonts/NotoSansDevanagari';
import T from './timeline.json';

export const FPS = T.fps;
export const OVER = 14; // frames of overlap between scenes (the blend)

export const C = {
  bg: 'oklch(0.165 0.006 260)',
  surface: 'oklch(0.205 0.007 260)',
  ink: 'oklch(0.955 0.003 260)',
  muted: 'oklch(0.7 0.01 260)',
  line: 'oklch(0.29 0.008 260)',
  accent: 'oklch(0.74 0.16 46)',
  accentInk: 'oklch(0.18 0.03 40)',
};

const geist = loadGeist('normal', { weights: ['400', '500', '600'], subsets: ['latin'] });
const geistMono = loadGeistMono('normal', { weights: ['400', '500'], subsets: ['latin'] });
const deva = loadDeva('normal', { weights: ['400', '500', '600'], subsets: ['devanagari', 'latin'] });
export const SANS = `${geist.fontFamily}, ${deva.fontFamily}, system-ui, sans-serif`;
export const DEVA = `${deva.fontFamily}, ${geist.fontFamily}, sans-serif`;
export const MONO = `${geistMono.fontFamily}, ui-monospace, monospace`;

export const EASE = Easing.bezier(0.23, 1, 0.32, 1); // the landing's ease-out
export const INOUT = Easing.bezier(0.65, 0, 0.35, 1);

type SceneId = (typeof T.scenes)[number]['id'];
export const scene = (id: SceneId) => T.scenes.find((s) => s.id === id)!;
/** Seconds since the start of `id`, inside that scene's Sequence (which starts OVER frames early). */
export function useT() {
  const f = useCurrentFrame();
  return (f - OVER) / FPS;
}
/** Cue time (speech onset) relative to its scene start, in seconds. */
export function cue(id: keyof typeof T.cues, sceneId: SceneId, key: 'at' | 'end' = 'at') {
  return T.cues[id][key] - scene(sceneId).start;
}

/** 0..1 eased progress from t0 over dur seconds. */
export function ramp(t: number, t0: number, dur: number, ease = EASE) {
  return interpolate(t, [t0, t0 + dur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease });
}

export function useSpring(t0: number, config = { damping: 200, stiffness: 120, mass: 1 }) {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: f - OVER - Math.round(t0 * fps), fps, config });
}

/** Kinetic type: words rise out of a soft blur, one after another. */
export function Words({
  text, at, per = 0.09, size = 96, weight = 600, color = C.ink, accent = [], style, font = SANS, align = 'center', tracking = -0.04, lineHeight = 1.04, exitAt,
}: {
  text: string; at: number; per?: number; size?: number; weight?: number; color?: string; accent?: number[]; style?: CSSProperties; font?: string;
  align?: 'center' | 'left'; tracking?: number; lineHeight?: number; exitAt?: number;
}) {
  const t = useT();
  const words = text.split(' ');
  const out = exitAt === undefined ? 0 : ramp(t, exitAt, 0.45, INOUT);
  return (
    <div style={{ fontFamily: font, fontSize: size, fontWeight: weight, letterSpacing: `${tracking}em`, lineHeight, color, textAlign: align, ...style }}>
      {words.map((w, i) => {
        const p = ramp(t, at + i * per, 0.75);
        const isAccent = accent.includes(i);
        return (
          <span
            key={i}
            style={{
              display: 'inline-block',
              whiteSpace: 'pre',
              opacity: p * (1 - out),
              transform: `translateY(${(1 - p) * 0.45 + out * -0.25}em)`,
              filter: `blur(${(1 - p) * 14 + out * 10}px)`,
              ...(isAccent
                ? { background: `linear-gradient(100deg, ${C.accent}, oklch(0.84 0.12 70))`, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }
                : null),
            }}
          >
            {w}
            {i < words.length - 1 ? ' ' : ''}
          </span>
        );
      })}
    </div>
  );
}

/** Liquid glass: frosted fill, bright rim, and a specular sweep when it lands. */
export function Glass({ children, style, at = 0, radius = 28, sweep = true }: { children?: ReactNode; style?: CSSProperties; at?: number; radius?: number; sweep?: boolean }) {
  const t = useT();
  const s = ramp(t, at + 0.15, 1.1, INOUT);
  return (
    <div
      style={{
        position: 'relative',
        borderRadius: radius,
        background: 'linear-gradient(150deg, oklch(1 0 0 / 0.16), oklch(1 0 0 / 0.05) 45%, oklch(1 0 0 / 0.08))',
        backdropFilter: 'blur(28px) saturate(170%)',
        WebkitBackdropFilter: 'blur(28px) saturate(170%)',
        boxShadow:
          'inset 0 1px 0 oklch(1 0 0 / 0.45), inset 0 -1px 0 oklch(1 0 0 / 0.08), inset 0 0 0 1px oklch(1 0 0 / 0.14), 0 30px 80px -24px oklch(0 0 0 / 0.7)',
        overflow: 'hidden',
        ...style,
      }}
    >
      {sweep && (
        <div
          style={{
            position: 'absolute', inset: 0, pointerEvents: 'none',
            background: 'linear-gradient(105deg, transparent 35%, oklch(1 0 0 / 0.22) 50%, transparent 65%)',
            transform: `translateX(${interpolate(s, [0, 1], [-120, 120])}%)`,
            opacity: s > 0 && s < 1 ? 1 : 0,
          }}
        />
      )}
      {children}
    </div>
  );
}

export function Mark({ size = 120, draw = 1, drop = 1 }: { size?: number; draw?: number; drop?: number }) {
  const len = 44;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ overflow: 'visible' }}>
      <path
        d="M15 4.5H8.5A4.5 4.5 0 0 0 4 9v5a4.5 4.5 0 0 0 4.5 4.5H9v2.75l3.75-2.75H15"
        stroke={C.ink}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={len}
        strokeDashoffset={len * (1 - draw)}
      />
      <rect
        x="16" y="8.75" width="5.5" height="5.5" rx="1.6" fill={C.accent}
        style={{ transform: `translateY(${(1 - drop) * -14}px) scale(${0.4 + 0.6 * Math.min(1, drop)})`, transformOrigin: '18.75px 11.5px', opacity: Math.min(1, drop * 1.6) }}
      />
    </svg>
  );
}

// --- Screenshot camera -------------------------------------------------------------------------
export const IMG_W = 2880;
export const IMG_H = 1800;
export type Rect = [number, number, number, number]; // x1, y1, x2, y2 in image pixels
/** From the 2420-wide previews I measured on. */
export const d = (x1: number, y1: number, x2: number, y2: number): Rect => [x1, y1, x2, y2].map((v) => v * (IMG_W / 2420)) as Rect;
/** From CSS pixels (the page is 1440 wide, captured at 2x). */
export const c = (x1: number, y1: number, x2: number, y2: number): Rect => [x1 * 2, y1 * 2, x2 * 2, y2 * 2];

export type Key = { t: number; x: number; y: number; s: number };
function camAt(keys: Key[], t: number) {
  if (t <= keys[0].t) return keys[0];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (t <= b.t) {
      const p = INOUT((t - a.t) / (b.t - a.t));
      // zoom in log space so pushes feel even
      return { t, x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, s: Math.exp(Math.log(a.s) + (Math.log(b.s) - Math.log(a.s)) * p) };
    }
  }
  return keys[keys.length - 1];
}
export const center = (r: Rect) => ({ x: (r[0] + r[2]) / 2, y: (r[1] + r[3]) / 2 });

export type Ring = { r: Rect; from: number; to: number; spot?: boolean; radius?: number };

/** A real app capture on a floating window, moved by a camera, with glass spotlight rings. */
export function Shot({ src, keys, rings = [], cross, style, drift = 0.004, anchor = [960, 540] }: { src: string; keys: Key[]; rings?: Ring[]; cross?: { src: string; at: number }; style?: CSSProperties; drift?: number; anchor?: [number, number] }) {
  const t = useT();
  const cam = camAt(keys, t);
  const s = cam.s * (1 + drift * t); // slow continuous push so nothing is ever static
  const tx = anchor[0] - cam.x * s;
  const ty = anchor[1] - cam.y * s;
  const crossP = cross ? ramp(t, cross.at, 0.6, INOUT) : 0;
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', ...style }}>
      <div
        style={{
          position: 'absolute', left: 0, top: 0, width: IMG_W, height: IMG_H, transformOrigin: '0 0',
          transform: `translate(${tx}px, ${ty}px) scale(${s})`,
          borderRadius: 40, overflow: 'hidden',
          boxShadow: `0 0 0 ${2 / s}px oklch(1 0 0 / 0.1), 0 ${60 / s}px ${160 / s}px ${-30 / s}px oklch(0 0 0 / 0.85)`,
        }}
      >
        <Img src={staticFile(`shots/${src}.png`)} style={{ width: IMG_W, height: IMG_H, display: 'block' }} />
        {cross && <Img src={staticFile(`shots/${cross.src}.png`)} style={{ position: 'absolute', inset: 0, width: IMG_W, height: IMG_H, opacity: crossP }} />}
        {rings.map((g, i) => {
          const pin = ramp(t, g.from, 0.5);
          const pout = ramp(t, g.to, 0.4, INOUT);
          const p = pin * (1 - pout);
          if (p <= 0) return null;
          const pad = 14;
          const [x1, y1, x2, y2] = g.r;
          const grow = 1 + (1 - pin) * 0.06;
          return (
            <div
              key={i}
              style={{
                position: 'absolute', left: x1 - pad, top: y1 - pad, width: x2 - x1 + pad * 2, height: y2 - y1 + pad * 2,
                borderRadius: g.radius ?? 26,
                transform: `scale(${grow})`,
                opacity: p,
                border: `${2.5 / Math.min(1, s * 1.6)}px solid oklch(1 0 0 / 0.75)`,
                background: 'linear-gradient(150deg, oklch(1 0 0 / 0.10), oklch(1 0 0 / 0.02))',
                backdropFilter: 'brightness(1.18) saturate(1.25)',
                boxShadow: `0 0 0 1px oklch(0.74 0.16 46 / 0.6), 0 0 60px 8px oklch(0.74 0.16 46 / 0.35), inset 0 2px 0 oklch(1 0 0 / 0.5)${g.spot === false ? '' : `, 0 0 0 9999px oklch(0.1 0.005 260 / ${0.5 * p})`}`,
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  const hue: Record<string, number> = { P: 150, T: 150, M: 140, A: 110 };
  return (
    <span
      style={{
        display: 'inline-grid', placeItems: 'center', width: size, height: size, borderRadius: '50%',
        background: `oklch(0.36 0.06 ${hue[name[0]] ?? 150})`, color: C.ink, fontFamily: SANS, fontSize: size * 0.45, fontWeight: 500,
        boxShadow: `0 0 0 3px ${C.bg}`,
      }}
    >
      {name[0]}
    </span>
  );
}

/** A glass task card in the app's own vocabulary (title, owner, date chip, priority). */
export function TaskCard({ title, owner, due, priority, from, at, width = 520 }: { title: string; owner: string; due: string; priority?: string; from?: string; at: number; width?: number }) {
  const t = useT();
  const p = ramp(t, at, 0.8);
  return (
    <div style={{ opacity: p, transform: `translateY(${(1 - p) * 40}px) scale(${0.96 + 0.04 * p})`, filter: `blur(${(1 - p) * 10}px)` }}>
      <Glass at={at} radius={24} style={{ width, padding: '24px 28px' }}>
        <div style={{ fontFamily: SANS, fontSize: 30, fontWeight: 500, color: C.ink, letterSpacing: '-0.015em' }}>{title}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 16, fontFamily: SANS, fontSize: 22, color: C.muted }}>
          <Avatar name={owner} size={36} />
          <span style={{ color: C.ink }}>{owner}</span>
          <span style={{ padding: '5px 12px', borderRadius: 10, background: 'oklch(1 0 0 / 0.07)', border: '1px solid oklch(1 0 0 / 0.1)', color: C.ink }}>{due}</span>
          {priority && (
            <span style={{ padding: '5px 12px', borderRadius: 10, background: 'oklch(0.74 0.16 46 / 0.16)', color: C.accent, fontWeight: 500 }}>{priority}</span>
          )}
        </div>
        {from && <div style={{ marginTop: 10, fontFamily: SANS, fontSize: 19, color: C.muted }}>from “{from}”</div>}
      </Glass>
    </div>
  );
}

export function Pill({ children, at, style }: { children: ReactNode; at: number; style?: CSSProperties }) {
  const t = useT();
  const p = ramp(t, at, 0.7);
  return (
    <div style={{ opacity: p, transform: `translateY(${(1 - p) * 24}px) scale(${0.94 + 0.06 * p})`, filter: `blur(${(1 - p) * 8}px)`, ...style }}>
      <Glass at={at} radius={999} style={{ padding: '16px 28px', display: 'flex', alignItems: 'center', gap: 14, fontFamily: SANS, fontSize: 28, fontWeight: 500, color: C.ink, letterSpacing: '-0.01em' }}>
        {children}
      </Glass>
    </div>
  );
}

/** Darkens one side of the frame so type over footage stays legible. */
export function Scrim({ side, size = 55, strength = 0.85, at = -1 }: { side: 'left' | 'bottom' | 'top'; size?: number; strength?: number; at?: number }) {
  const t = useT();
  const p = ramp(t, at, 0.6);
  const dir = side === 'left' ? 'to right' : side === 'bottom' ? 'to top' : 'to bottom';
  return (
    <div
      style={{
        position: 'absolute', inset: 0, pointerEvents: 'none', opacity: p,
        background: `linear-gradient(${dir}, oklch(0.12 0.006 260 / ${strength}) 0%, oklch(0.12 0.006 260 / ${strength * 0.6}) ${size * 0.5}%, transparent ${size}%)`,
      }}
    />
  );
}
