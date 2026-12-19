/* oxlint-disable react/only-export-components -- Remotion scenes, rendered headless; no fast refresh here. */
import { AbsoluteFill, interpolate, staticFile } from 'remotion';
import T from './timeline.json';
import {
  Avatar, C, DEVA, Glass, INOUT, MONO, Mark, Pill, SANS, Scrim, Shot, TaskCard, Words, c, center, cue, d, ramp, useSpring, useT,
} from './ui';

const staticBoard = staticFile('shots/board-critical.png');
const DROP = T.cues.intro.end + 0.35; // global seconds; intro starts at 0

const Center = ({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) => (
  <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', ...style }}>{children}</AbsoluteFill>
);

// 1 ─ "Introducing Deskmind." Quiet open, then the drop reveals the mark.
function Intro() {
  const t = useT();
  const a = cue('intro', 'intro');
  const mark = useSpring(DROP, { damping: 14, stiffness: 120, mass: 0.9 });
  const draw = ramp(t, DROP - 0.05, 0.9);
  const sq = useSpring(DROP + 0.35, { damping: 9, stiffness: 140, mass: 0.7 });
  const word = ramp(t, DROP + 0.25, 1.0);
  const intro = 1 - ramp(t, DROP - 0.25, 0.35);
  const flash = interpolate(t, [DROP - 0.02, DROP + 0.06, DROP + 0.6], [0, 0.55, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill>
      <Center style={{ opacity: intro }}>
        <div style={{ fontFamily: SANS, fontSize: 40, fontWeight: 400, letterSpacing: '0.32em', color: C.muted, textTransform: 'uppercase', paddingLeft: '0.32em' }}>
          {'Introducing'.split('').map((ch, i) => {
            const p = ramp(t, a - 0.1 + i * 0.045, 0.6);
            return (
              <span key={i} style={{ display: 'inline-block', opacity: p, filter: `blur(${(1 - p) * 8}px)` }}>
                {ch}
              </span>
            );
          })}
        </div>
      </Center>
      <Center>
        <div style={{ display: 'flex', alignItems: 'center', gap: 44, transform: `scale(${0.9 + 0.1 * mark})`, opacity: Math.min(1, mark * 2) }}>
          <Mark size={190} draw={draw} drop={sq} />
          <div style={{ overflow: 'hidden', paddingBottom: 12 }}>
            <div
              style={{
                fontFamily: SANS, fontSize: 168, fontWeight: 600, letterSpacing: `${-0.05 + (1 - word) * 0.06}em`, color: C.ink, lineHeight: 1,
                transform: `translateY(${(1 - word) * 100}%)`, filter: `blur(${(1 - word) * 10}px)`,
              }}
            >
              Deskmind
            </div>
          </div>
        </div>
      </Center>
      <AbsoluteFill style={{ background: `radial-gradient(40% 40% at 50% 50%, oklch(0.9 0.08 60 / ${flash}), transparent 70%)` }} />
    </AbsoluteFill>
  );
}

// 2 ─ "Talk the way your team really talks."
function Speak() {
  const a = cue('speak', 'speak');
  const per = (cue('speak', 'speak', 'end') - a) / 7;
  return (
    <Center>
      <Words text="Talk the way your team" at={a - 0.05} per={per} size={124} />
      <Words text="really talks." at={a - 0.05 + per * 5} per={per} size={124} accent={[0, 1]} />
    </Center>
  );
}

function Wave({ from, to, width = 520 }: { from: number; to: number; width?: number }) {
  const t = useT();
  const on = ramp(t, from - 0.2, 0.3) * (1 - ramp(t, to, 0.4));
  return (
    <div style={{ display: 'flex', gap: 7, alignItems: 'center', height: 70, width, justifyContent: 'center' }}>
      {Array.from({ length: 36 }, (_, i) => {
        const h = 0.18 + on * (0.5 + 0.5 * Math.sin(t * 11 + i * 0.7) * Math.sin(t * 5.3 + i * 1.9)) * Math.sin((Math.PI * (i + 1)) / 37);
        return <span key={i} style={{ width: 6, height: `${Math.max(10, h * 100)}%`, borderRadius: 4, background: i % 5 === 2 ? C.accent : 'oklch(1 0 0 / 0.55)' }} />;
      })}
    </div>
  );
}

// 3 ─ A Hindi sentence, spoken, becomes a task.
function Hindi() {
  const t = useT();
  const a = cue('hindi', 'hindi');
  const e = cue('hindi', 'hindi', 'end');
  const words = 'मैं शुक्रवार तक डेक भेज दूंगी।'.split(' ');
  const per = (e - a) / words.length;
  const lift = ramp(t, e + 0.05, 0.8, INOUT);
  return (
    <Center>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 34, transform: `translateY(${-lift * 120}px)` }}>
        <Pill at={a - 0.4} style={{}}>
          <span style={{ width: 10, height: 10, borderRadius: 9, background: C.accent }} />
          <span style={{ fontFamily: MONO, fontSize: 22, letterSpacing: '0.08em', color: C.muted }}>PRIYA · हिंदी</span>
        </Pill>
        <div style={{ fontFamily: DEVA, fontSize: 112, fontWeight: 500, color: C.ink, letterSpacing: '-0.01em', lineHeight: 1.3 }}>
          {words.map((w, i) => {
            const p = ramp(t, a + i * per - 0.1, 0.6);
            return (
              <span key={i} style={{ display: 'inline-block', opacity: p, transform: `translateY(${(1 - p) * 30}px)`, filter: `blur(${(1 - p) * 12}px)`, marginRight: '0.28em' }}>
                {w}
              </span>
            );
          })}
        </div>
        <div style={{ opacity: 1 - lift }}>
          <Wave from={a} to={e} />
        </div>
      </div>
      <div style={{ position: 'absolute', top: 640 }}>
        <TaskCard at={e + 0.1} title="Send the pricing deck" owner="Priya" due="Fri 25 Dec" priority="Med" from="शुक्रवार तक · by Friday" width={640} />
      </div>
    </Center>
  );
}

// 4 ─ English, Hindi, Hinglish → three tasks.
function Langs() {
  const cols = [
    { label: 'English.', id: 'langs1' as const, font: SANS, quote: '“I’ll fix the CSV crash before the demo.”', task: { title: 'Fix the CSV import crash', owner: 'Tomas', due: 'Before demo', priority: 'High' } },
    { label: 'Hindi.', id: 'langs2' as const, font: DEVA, quote: '“मैं अगले हफ्ते तक वेन्यू बुक कर दूंगा।”', task: { title: 'Book the offsite venue', owner: 'Marco', due: 'Next week' } },
    { label: 'Hinglish.', id: 'langs3' as const, font: SANS, quote: '“Amara, onboarding emails ka draft Monday tak bhej dena.”', task: { title: 'Draft the onboarding emails', owner: 'Amara', due: 'Mon 28 Dec' } },
  ];
  return (
    <AbsoluteFill style={{ padding: '150px 90px', flexDirection: 'row', gap: 40, alignItems: 'flex-start', justifyContent: 'center' }}>
      {cols.map((col) => {
        const at = cue(col.id, 'langs');
        return (
          <div key={col.id} style={{ width: 540, display: 'flex', flexDirection: 'column', gap: 30 }}>
            <Words text={col.label} at={at - 0.08} size={92} align="left" accent={col.id === 'langs3' ? [0] : []} />
            <div style={{ minHeight: 170 }}>
              <Words text={col.quote} at={at + 0.15} per={0.035} size={col.font === DEVA ? 38 : 36} weight={400} color={C.muted} align="left" font={col.font} tracking={-0.01} lineHeight={1.35} />
            </div>
            <TaskCard at={at + 0.55} {...col.task} width={540} />
          </div>
        );
      })}
    </AbsoluteFill>
  );
}

// 5 ─ Real app: the bilingual meeting and its review, live.
const NR = {
  head: d(1545, 205, 1890, 262),
  card1: d(1553, 292, 2370, 488),
  owner: d(1614, 380, 1889, 433),
  date: d(1898, 378, 2060, 468),
  prio: d(2075, 380, 2342, 433),
  hindiLine: d(870, 468, 1485, 552),
  enLine: d(870, 1268, 1500, 1358),
  pane: d(1530, 95, 2400, 1490),
};
function Live() {
  const a = cue('live1', 'live');
  const b = cue('live2', 'live');
  const full = { x: 1440, y: 900, s: 0.6 };
  const p = center(NR.pane);
  return (
    <AbsoluteFill>
      <Shot
        src="note-review"
        keys={[
          { t: -0.4, ...full, s: 0.58 },
          { t: a + 0.2, ...full },
          { t: a + 1.6, x: 1700, y: 900, s: 0.78 },
          { t: b - 0.2, x: p.x - 120, y: 640, s: 0.95 },
        ]}
        rings={[
          { r: NR.hindiLine, from: a + 0.3, to: a + 1.5, spot: false },
          { r: NR.enLine, from: a + 0.9, to: a + 2.0, spot: false },
          { r: NR.head, from: b - 0.1, to: 99 },
        ]}
      />
      <Scrim side="bottom" size={45} at={b - 0.3} />
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 90, display: 'flex', justifyContent: 'center' }}>
        <Pill at={b} style={{ transform: 'scale(1.25)' }}>
          <span style={{ width: 12, height: 12, borderRadius: 9, background: C.accent, boxShadow: `0 0 18px ${C.accent}` }} />
          Live. While you talk.
          <span style={{ fontFamily: MONO, fontSize: 22, color: C.muted, marginLeft: 6 }}>16 ms</span>
        </Pill>
      </div>
    </AbsoluteFill>
  );
}

// 6 ─ Owners. Due dates. Priorities. On your device.
function Device() {
  const t = useT();
  const d1 = cue('dev1', 'device'), d2 = cue('dev2', 'device'), d3 = cue('dev3', 'device'), d4 = cue('dev4', 'device');
  const k = center(NR.card1);
  const swap = ramp(t, d4 - 0.35, 0.6, INOUT);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ opacity: 1 - swap, filter: `blur(${swap * 16}px)` }}>
        <Shot
          src="note-review"
          keys={[
            { t: -0.4, x: k.x, y: k.y + 60, s: 0.95 },
            { t: d1, x: k.x, y: k.y + 30, s: 1.12 },
            { t: d3 + 0.8, x: k.x + 20, y: k.y + 30, s: 1.18 },
          ]}
          rings={[
            { r: NR.owner, from: d1 - 0.05, to: d2 - 0.05, spot: true },
            { r: NR.date, from: d2 - 0.05, to: d3 - 0.05, spot: true },
            { r: NR.prio, from: d3 - 0.05, to: d4 - 0.2, spot: true },
          ]}
          anchor={[1300, 560]}
        />
        <Scrim side="left" size={50} />
        <div style={{ position: 'absolute', left: 110, top: 300, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {[
            ['Owners.', d1],
            ['Due dates.', d2],
            ['Priorities.', d3],
          ].map(([w, at]) => (
            <Words key={w as string} text={w as string} at={(at as number) - 0.06} size={104} align="left" style={{ textShadow: '0 10px 40px oklch(0 0 0 / 0.6)' }} />
          ))}
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ opacity: swap, filter: `blur(${(1 - swap) * 16}px)` }}>
        <Shot
          src="rec-0"
          keys={[
            { t: d4 - 0.4, x: 1440, y: 960, s: 0.78 },
            { t: d4 + 1.2, x: 1440, y: 990, s: 0.92 },
          ]}
          rings={[{ r: d(840, 640, 1580, 710), from: d4 + 0.3, to: 99 }]}
        />
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 90, display: 'flex', justifyContent: 'center' }}>
          <Pill at={d4 + 0.6}>
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke={C.accent} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3l7 3v6c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6l7-3z" />
              <path d="M9 12l2 2 4-4" />
            </svg>
            On your device
            <span style={{ fontFamily: MONO, fontSize: 22, color: C.muted, marginLeft: 6 }}>0 requests to AI providers</span>
          </Pill>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

// 7 ─ Commitment memory.
function Memory() {
  const m1 = cue('mem1', 'memory'), m2 = cue('mem2', 'memory');
  const panel = c(420, 182, 1252, 372);
  const pc = center(panel);
  return (
    <AbsoluteFill>
      <Shot
        src="decisions"
        keys={[
          { t: -0.4, x: pc.x, y: pc.y + 140, s: 0.9 },
          { t: m1 + 0.4, x: pc.x, y: pc.y + 40, s: 1.05 },
          { t: m2, x: c(440, 310, 750, 350)[0] + 420, y: pc.y + 60, s: 1.3 },
        ]}
        rings={[
          { r: c(437, 254, 645, 288), from: m1 + 0.5, to: m2 - 0.1, radius: 40 },
          { r: c(440, 312, 750, 350), from: m2, to: 99 },
        ]}
      />
      <Scrim side="bottom" size={60} strength={0.97} at={m2 - 0.2} />
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 120, display: 'flex', justifyContent: 'center' }}>
        <Words text="Slipped once." at={m2 + 0.1} size={96} accent={[0, 1]} style={{ textShadow: '0 10px 40px oklch(0 0 0 / 0.6)' }} />
      </div>
    </AbsoluteFill>
  );
}

// 8 ─ Blocker chains and the critical path.
function Blockers() {
  const t = useT();
  const a = cue('blk', 'blockers');
  const crit = a + 1.6;
  const cols = c(269, 125, 1020, 720);
  const k = center(cols);
  // chain: Doing "Fix CSV" → To do "Record demo" → "Send recording" (in image px)
  const p0 = [c(664, 301, 0, 0)[0], c(0, 301, 0, 0)[1]];
  const p1 = [c(625, 500, 0, 0)[0], c(0, 500, 0, 0)[1]];
  const p2 = [c(625, 650, 0, 0)[0], c(0, 650, 0, 0)[1]];
  const draw = ramp(t, crit + 0.2, 1.2, INOUT);
  return (
    <AbsoluteFill>
      <Shot
        src="board"
        cross={{ src: 'board-critical', at: crit }}
        keys={[
          { t: -0.4, x: 1440, y: 900, s: 0.62 },
          { t: a + 0.6, x: k.x + 40, y: k.y + 60, s: 0.95 },
          { t: crit + 1.5, x: k.x + 20, y: k.y + 120, s: 1.05 },
        ]}
        rings={[{ r: c(1275, 77, 1403, 108), from: crit - 0.5, to: crit + 0.5, spot: false, radius: 40 }]}
      />
      <ChainOverlay keysT={{ a, crit, k }} pts={[p0, p1, p2]} draw={draw} />
    </AbsoluteFill>
  );
}

/** Draws the dependency chain on top of the board, following the same camera as the Shot. */
function ChainOverlay({ keysT, pts, draw }: { keysT: { a: number; crit: number; k: { x: number; y: number } }; pts: number[][]; draw: number }) {
  const t = useT();
  const { a, crit, k } = keysT;
  // mirror the Shot camera (same keys) to place the overlay
  const keys = [
    { t: -0.4, x: 1440, y: 900, s: 0.62 },
    { t: a + 0.6, x: k.x + 40, y: k.y + 60, s: 0.95 },
    { t: crit + 1.5, x: k.x + 20, y: k.y + 120, s: 1.05 },
  ];
  let cam = keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++) {
    if (t <= keys[i + 1].t) {
      const q = INOUT(Math.min(1, Math.max(0, (t - keys[i].t) / (keys[i + 1].t - keys[i].t))));
      cam = { t, x: keys[i].x + (keys[i + 1].x - keys[i].x) * q, y: keys[i].y + (keys[i + 1].y - keys[i].y) * q, s: Math.exp(Math.log(keys[i].s) + (Math.log(keys[i + 1].s) - Math.log(keys[i].s)) * q) };
      break;
    }
  }
  const s = cam.s * (1 + 0.004 * t);
  const P = pts.map(([x, y]) => [960 + (x - cam.x) * s, 540 + (y - cam.y) * s]);
  const path = `M ${P[0][0]} ${P[0][1]} C ${P[0][0] - 120} ${P[0][1]}, ${P[1][0] + 120} ${P[1][1] - 120}, ${P[1][0]} ${P[1][1]} C ${P[1][0] + 90} ${P[1][1] + 40}, ${P[2][0] + 90} ${P[2][1] - 40}, ${P[2][0]} ${P[2][1]}`;
  const len = 1600;
  return (
    <svg width="1920" height="1080" style={{ position: 'absolute', inset: 0 }}>
      <defs>
        <filter id="glow"><feGaussianBlur stdDeviation="6" /></filter>
      </defs>
      <path d={path} stroke={C.accent} strokeWidth={10} fill="none" strokeLinecap="round" strokeDasharray={len} strokeDashoffset={len * (1 - draw)} filter="url(#glow)" opacity={0.7} />
      <path d={path} stroke="oklch(0.92 0.06 60)" strokeWidth={3.5} fill="none" strokeLinecap="round" strokeDasharray={len} strokeDashoffset={len * (1 - draw)} />
      {P.map(([x, y], i) => {
        const on = ramp(t, keysT.crit + 0.2 + i * 0.5, 0.4);
        return <circle key={i} cx={x} cy={y} r={9 * on} fill={C.accent} stroke="white" strokeWidth={3 * on} />;
      })}
    </svg>
  );
}

// 9 ─ Decision drift: Then / Now.
function Drift() {
  const a = cue('drift', 'drift');
  const then = c(432, 594, 832, 678);
  const now = c(840, 594, 1240, 678);
  const both = c(432, 560, 1240, 678);
  const k = center(both);
  return (
    <AbsoluteFill>
      <Shot
        src="decisions-drift"
        keys={[
          { t: -0.4, x: k.x, y: k.y - 160, s: 0.8 },
          { t: a + 0.5, x: k.x, y: k.y - 40, s: 0.98 },
          { t: a + 2.2, x: k.x, y: k.y - 30, s: 1.02 },
        ]}
        rings={[
          { r: then, from: a + 0.3, to: a + 1.1 },
          { r: now, from: a + 1.0, to: 99 },
        ]}
      />
      <Scrim side="top" size={50} at={a} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: 120, display: 'flex', justifyContent: 'center', gap: 40, alignItems: 'baseline' }}>
        <Words text="Then" at={a + 0.3} size={88} color={C.muted} />
        <Words text="→" at={a + 0.75} size={70} color={C.muted} weight={400} />
        <Words text="Now" at={a + 1.0} size={88} accent={[0]} />
      </div>
    </AbsoluteFill>
  );
}

// 10 ─ Gap coach: the questions to ask before the call ends.
function Gaps() {
  const a = cue('gaps', 'gaps');
  const panel = d(1553, 983, 2370, 1345);
  const k = center(panel);
  const rows = [1087, 1134, 1181, 1228].map((y) => d(1568, y - 20, 2240, y + 20));
  return (
    <AbsoluteFill>
      <Shot
        src="note-gaps"
        keys={[
          { t: -0.4, x: k.x - 200, y: k.y - 100, s: 0.8 },
          { t: a + 0.8, x: k.x - 60, y: k.y - 40, s: 1.05 },
        ]}
        rings={[
          { r: panel, from: a + 0.6, to: a + 1.3, spot: true, radius: 34 },
          ...rows.map((r, i) => ({ r, from: a + 1.3 + i * 0.5, to: a + 1.68 + i * 0.5, spot: true, radius: 18 })),
        ]}
        anchor={[1240, 620]}
      />
      <Scrim side="left" size={55} />
      <div style={{ position: 'absolute', left: 110, top: 110 }}>
        <Words text="Before you" at={a + 0.05} per={0.08} size={96} align="left" style={{ textShadow: '0 10px 40px oklch(0 0 0 / 0.6)' }} />
        <Words text="hang up." at={a + 0.3} per={0.08} size={96} align="left" accent={[0, 1]} style={{ textShadow: '0 10px 40px oklch(0 0 0 / 0.6)' }} />
      </div>
    </AbsoluteFill>
  );
}

// 11 ─ One board, the whole team, in sync.
function Team() {
  const t = useT();
  const t1 = cue('team1', 'team'), t2 = cue('team2', 'team'), t3 = cue('team3', 'team');
  const spread = ramp(t, t2 - 0.25, 1.1, INOUT);
  const flash = interpolate(t, [t3, t3 + 0.25, t3 + 1.3], [0, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const W = 1180, H = W / 1.6;
  const win = (side: number, delay: number) => {
    const p = side === 0 ? 1 : ramp(t, delay, 0.9);
    const sc = side === 0 ? 0.92 : 0.62;
    const x = side * 660 * spread;
    const ring = side === 0 ? flash : interpolate(t, [t3 + 0.25, t3 + 0.5, t3 + 1.5], [0, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    return (
      <div
        style={{
          position: 'absolute', left: 960 - W / 2, top: 560 - H / 2, width: W, height: H, borderRadius: 22, overflow: 'hidden', zIndex: side === 0 ? 2 : 1,
          transform: `perspective(2600px) translateX(${x}px) rotateY(${-side * 22 * spread}deg) scale(${sc * (0.94 + 0.06 * p)})`,
          opacity: p * (side === 0 ? 1 : 0.85),
          boxShadow: `0 0 0 ${2 + ring * 3}px oklch(0.74 0.16 46 / ${0.15 + ring * 0.75}), 0 0 ${ring * 90}px oklch(0.74 0.16 46 / ${ring * 0.5}), 0 50px 120px -30px oklch(0 0 0 / 0.85)`,
          background: C.bg,
        }}
      >
        <img src={staticBoard} style={{ width: W, height: H, display: 'block' }} />
      </div>
    );
  };
  return (
    <AbsoluteFill>
      {win(-1, t2 - 0.15)}
      {win(1, t2)}
      {win(0, 0)}
      <Scrim side="top" size={36} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: 84, display: 'flex', justifyContent: 'center', gap: 30, zIndex: 4 }}>
        <Words text="One board." at={t1 - 0.05} size={72} />
        <Words text="Your whole team." at={t2 - 0.05} size={72} color={C.muted} />
        <Words text="Always in sync." at={t3 - 0.05} size={72} accent={[2]} />
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 60, display: 'flex', justifyContent: 'center', zIndex: 4 }}>
        <Pill at={t3 + 0.1}>
          <span style={{ display: 'flex' }}>
            {['Priya', 'Tomas', 'Marco', 'Amara'].map((n, i) => (
              <span key={n} style={{ marginLeft: i ? -10 : 0 }}>
                <Avatar name={n} size={40} />
              </span>
            ))}
          </span>
          Northwind Product
          <span style={{ fontFamily: MONO, fontSize: 20, color: C.accent }}>● synced</span>
        </Pill>
      </div>
    </AbsoluteFill>
  );
}

// 12 ─ End card.
function End() {
  const t = useT();
  const e1 = cue('end1', 'end'), e2 = cue('end2', 'end'), e3 = cue('end3', 'end');
  const mark = useSpring(e1 - 0.25, { damping: 16, stiffness: 110, mass: 1 });
  const fadeAll = 1 - ramp(t, (T.scenes.at(-1)!.end - T.scenes.at(-1)!.start) - 1.6, 1.2, INOUT);
  return (
    <Center style={{ opacity: fadeAll }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 46 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 32, opacity: mark, transform: `scale(${0.92 + 0.08 * mark})`, filter: `blur(${(1 - mark) * 12}px)` }}>
          <Mark size={128} draw={1} drop={mark} />
          <span style={{ fontFamily: SANS, fontSize: 120, fontWeight: 600, letterSpacing: '-0.05em', color: C.ink }}>Deskmind</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <Words text="Meetings become tasks while you talk." at={e2 - 0.05} per={0.1} size={64} weight={500} tracking={-0.03} />
          <Words text="On your device." at={e3 - 0.05} per={0.12} size={64} weight={500} tracking={-0.03} accent={[0, 1, 2]} />
        </div>
        <Glass at={e3 + 0.9} radius={999} style={{ padding: '14px 26px', opacity: ramp(t, e3 + 0.6, 0.8), marginTop: 20 }}>
          <span style={{ fontFamily: SANS, fontSize: 24, color: C.muted, letterSpacing: '0.01em' }}>
            Built on <span style={{ color: C.ink, fontWeight: 500 }}>AWS Amplify</span>
          </span>
        </Glass>
      </div>
    </Center>
  );
}

export const SCENES = {
  intro: Intro, speak: Speak, hindi: Hindi, langs: Langs, live: Live, device: Device, memory: Memory,
  blockers: Blockers, drift: Drift, gaps: Gaps, team: Team, end: End,
};
