import { AbsoluteFill, Audio, Sequence, staticFile } from 'remotion';
import { SCENES, Titles, total } from './scenes';
import { INOUT, ramp, useT } from './ui';

const TURN = 0.95; // seconds a scene change takes; both scenes are on screen during it

/** Warm paper with three slow patches of light. */
function Backdrop() {
  const t = useT();
  const glow = (x: number, y: number, r: number, c: string) => `radial-gradient(${r}% ${r * 1.3}% at ${x}% ${y}%, ${c}, transparent 70%)`;
  return (
    <AbsoluteFill
      style={{
        background: [
          glow(18 + 9 * Math.sin(t * 0.23), 16 + 8 * Math.cos(t * 0.19), 52, 'rgb(255 178 120 / 0.55)'),
          glow(86 + 8 * Math.cos(t * 0.17), 84 + 9 * Math.sin(t * 0.21), 56, 'rgb(244 128 72 / 0.42)'),
          glow(72 + 12 * Math.sin(t * 0.13), 14, 40, 'rgb(255 222 170 / 0.7)'),
          '#fbf1e7',
        ].join(','),
      }}
    />
  );
}

function Turn({ i, children }: { i: number; children: React.ReactNode }) {
  const t = useT();
  const { from, swing } = SCENES[i];
  const next = SCENES[i + 1];
  const p = i === 0 ? 1 : ramp(t, from, TURN, INOUT);
  const q = next ? ramp(t, next.from, TURN, INOUT) : 0;
  const enter = 1 - p;
  let tf = '';
  if (swing === 'left') tf += `translateX(${enter * 1750}px) rotateY(${enter * -38}deg) `;
  if (swing === 'up') tf += `translateY(${enter * 1150}px) rotateX(${enter * 34}deg) `;
  if (swing === 'zoom') tf += `scale(${1 - enter * 0.28}) `;
  if (next?.swing === 'left') tf += `translateX(${q * -1500}px) rotateY(${q * 38}deg) scale(${1 - q * 0.12})`;
  if (next?.swing === 'up') tf += `translateY(${q * -420}px) scale(${1 - q * 0.22})`;
  if (next?.swing === 'zoom') tf += `scale(${1 + q * 0.4})`;
  const alpha = (swing === 'zoom' ? p : Math.min(1, p * 4)) * (next && next.swing !== 'left' ? 1 - Math.min(1, q * 1.5) : 1);
  const soft = (swing === 'zoom' ? enter * 14 : 0) + (next && next.swing !== 'left' ? q * 14 : 0);
  return (
    <AbsoluteFill style={{ perspective: 2600 }}>
      <AbsoluteFill style={{ transform: tf || undefined, opacity: alpha, filter: soft > 0.05 ? `blur(${soft}px)` : undefined }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
}

export const Launch = () => {
  const t = useT();
  const out = ramp(t, total - 0.9, 0.8, INOUT);
  return (
    <AbsoluteFill style={{ background: '#1b120c' }}>
      <AbsoluteFill style={{ opacity: 1 - out }}>
        <Backdrop />
        {SCENES.map((s, i) => {
          const next = SCENES[i + 1];
          if (t < s.from || (next && t > next.from + TURN)) return null;
          return (
            <Turn key={s.id} i={i}>
              <s.C />
            </Turn>
          );
        })}
        <Titles />
      </AbsoluteFill>
      <Sequence from={0}>
        <Audio src={staticFile('mix.wav')} />
      </Sequence>
    </AbsoluteFill>
  );
};
