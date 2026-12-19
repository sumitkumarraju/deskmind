import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame } from 'remotion';
import T from './timeline.json';
import { C, FPS, INOUT, OVER } from './ui';
import { SCENES } from './scenes';

// Background per scene: [L, C, H] of two drifting glows over the near-black base. Hues walk the
// brand accent through cooler companions so each scene change is also a colour change.
type G = [number, number, number, number]; // L, C, H, alpha
const PAL: Record<string, [G, G]> = {
  intro: [[0.5, 0.12, 46, 0.0], [0.4, 0.08, 265, 0.0]],
  speak: [[0.45, 0.12, 265, 0.55], [0.55, 0.14, 46, 0.25]],
  hindi: [[0.6, 0.15, 62, 0.45], [0.45, 0.12, 20, 0.3]],
  langs: [[0.5, 0.1, 190, 0.4], [0.6, 0.15, 46, 0.3]],
  live: [[0.55, 0.15, 46, 0.35], [0.4, 0.08, 250, 0.35]],
  device: [[0.5, 0.11, 160, 0.4], [0.45, 0.08, 220, 0.3]],
  memory: [[0.62, 0.14, 70, 0.4], [0.45, 0.1, 30, 0.3]],
  blockers: [[0.5, 0.16, 25, 0.4], [0.45, 0.1, 330, 0.25]],
  drift: [[0.5, 0.14, 300, 0.42], [0.5, 0.1, 250, 0.3]],
  gaps: [[0.5, 0.12, 235, 0.42], [0.55, 0.12, 46, 0.22]],
  team: [[0.55, 0.11, 205, 0.4], [0.6, 0.14, 46, 0.3]],
  end: [[0.62, 0.16, 46, 0.5], [0.45, 0.1, 280, 0.3]],
};

function mixHue(a: number, b: number, p: number) {
  const d = ((b - a + 540) % 360) - 180;
  return a + d * p;
}

function Background() {
  const f = useCurrentFrame();
  const t = f / FPS;
  // find current scene and blend into the next over the overlap window
  let i = T.scenes.findIndex((s) => t < s.end);
  if (i < 0) i = T.scenes.length - 1;
  const cur = T.scenes[i];
  const next = T.scenes[Math.min(i + 1, T.scenes.length - 1)];
  const win = 0.9;
  const p = INOUT(Math.min(1, Math.max(0, (t - (cur.end - win / 2)) / win)));
  const [a1, a2] = PAL[cur.id];
  const [b1, b2] = PAL[next.id];
  const g = (a: G, b: G): G => [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p, mixHue(a[2], b[2], p), a[3] + (b[3] - a[3]) * p];
  let g1 = g(a1, b1);
  const g2 = g(a2, b2);
  // the reveal blooms the accent at the sound drop
  const drop = T.cues.intro.end + 0.35;
  const bloom = interpolate(t, [drop - 0.05, drop + 0.25, drop + 2.4], [0, 0.85, 0.35], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  if (cur.id === 'intro') g1 = [g1[0], g1[1], g1[2], Math.max(g1[3], bloom)];
  const endFade = interpolate(t, [T.total / FPS - 2.2, T.total / FPS - 0.3], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const x1 = 30 + 12 * Math.sin(t * 0.21), y1 = 28 + 10 * Math.cos(t * 0.17);
  const x2 = 72 + 10 * Math.cos(t * 0.19), y2 = 74 + 8 * Math.sin(t * 0.23);
  const col = (q: G) => `oklch(${q[0]} ${q[1]} ${q[2]} / ${q[3] * endFade})`;
  return (
    <AbsoluteFill style={{ background: 'oklch(0.13 0.006 260)' }}>
      <AbsoluteFill
        style={{
          background: `radial-gradient(60% 70% at ${x1}% ${y1}%, ${col(g1)}, transparent 70%), radial-gradient(55% 65% at ${x2}% ${y2}%, ${col(g2)}, transparent 70%)`,
        }}
      />
      {/* vignette */}
      <AbsoluteFill style={{ background: 'radial-gradient(120% 90% at 50% 50%, transparent 55%, oklch(0.08 0.005 260 / 0.7))' }} />
    </AbsoluteFill>
  );
}

/** Fine static grain: dithers the gradients so they do not band after compression. */
function Grain() {
  return (
    <AbsoluteFill style={{ mixBlendMode: 'overlay', opacity: 0.07, pointerEvents: 'none' }}>
      <svg width="1920" height="1080">
        <filter id="g">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={3} stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#g)" />
      </svg>
    </AbsoluteFill>
  );
}

/** Framer-style blend: the outgoing scene lifts, blurs and dissolves while the next settles in. */
function Blend({ dur, first, last, children }: { dur: number; first: boolean; last: boolean; children: React.ReactNode }) {
  const f = useCurrentFrame();
  const total = dur + OVER * 2;
  const pin = first ? 1 : INOUT(Math.min(1, f / (OVER * 2)));
  const pout = last ? 0 : INOUT(Math.min(1, Math.max(0, (f - (total - OVER * 2)) / (OVER * 2))));
  return (
    <AbsoluteFill
      style={{
        opacity: pin * (1 - pout),
        transform: `scale(${(0.97 + 0.03 * pin) * (1 + 0.04 * pout)}) translateY(${(1 - pin) * 18 - pout * 18}px)`,
        filter: `blur(${(1 - pin) * 18 + pout * 18}px)`,
      }}
    >
      {children}
    </AbsoluteFill>
  );
}

export const Launch = () => (
  <AbsoluteFill style={{ background: C.bg }}>
    <Background />
    {T.scenes.map((s, i) => {
      const Scene = SCENES[s.id as keyof typeof SCENES];
      return (
        <Sequence key={s.id} from={s.from - OVER} durationInFrames={s.dur + OVER * 2} name={s.id}>
          <Blend dur={s.dur} first={i === 0} last={i === T.scenes.length - 1}>
            <Scene />
          </Blend>
        </Sequence>
      );
    })}
    <Grain />
    <Audio src={staticFile('mix.wav')} />
  </AbsoluteFill>
);
