/* oxlint-disable react/only-export-components -- Remotion scenes, rendered headless; no fast refresh here. */
// The film, scene by scene. Every time comes from the narration (timeline.json), every position from
// the capture script (film.json), so a new voice or a new design only needs a re-run.
import { AbsoluteFill } from 'remotion';
import F from './film.json';
import T from './timeline.json';
import { AppWindow, at, C, end, FPS, INOUT, LogoTile, mix, ramp, SANS, SOFT, Title, useT, word, Words, type Box } from './ui';

const mid = (b: Box): { x: number; y: number } => ({ x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 });
const Center = ({ children }: { children: React.ReactNode }) => <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>{children}</AbsoluteFill>;

function Hello() {
  const t = useT();
  const say = word('hi', 'deskmind') - 0.35;
  const go = ramp(t, say - 0.25, 0.7, INOUT);
  const logo = ramp(t, say, 1.2);
  return (
    <>
      <Center>
        <div style={{ transform: `scale(${1 + go * 0.5})`, opacity: 1 - go, filter: `blur(${go * 16}px)` }}>
          <Words text="Hi!" from={at('hi') - 0.15} size={300} tracking={-0.06} />
        </div>
      </Center>
      <Center>
        <div style={{ display: 'flex', alignItems: 'center', gap: 44, opacity: go, transform: `scale(${0.86 + 0.14 * logo})` }}>
          <LogoTile size={168} p={logo} />
          <Words text="Deskmind" from={say + 0.15} size={184} tracking={-0.055} />
        </div>
      </Center>
    </>
  );
}

function Ask() {
  const t = useT();
  const q = word('ask', "who's", 0) - 0.15;
  const go = ramp(t, q - 0.2, 0.7, INOUT);
  const ans = at('ans') - 0.15;
  const next = ramp(t, ans, 0.7, INOUT);
  return (
    <>
      <Center>
        <div style={{ textAlign: 'center', transform: `translateY(${-go * 210}px) scale(${1 - go * 0.42})`, opacity: (1 - go * 0.35) * (1 - next) }}>
          <Words text="A meeting ends." from={word('ask', 'meeting') - 0.1} size={132} />
          <Words text="Somebody asks:" from={word('ask', 'somebody') - 0.1} size={132} color={C.muted} />
        </div>
      </Center>
      <Center>
        <div style={{ transform: `translateY(${70 - next * 120}px) scale(${1 - next * 0.1})`, opacity: go * (1 - next), filter: `blur(${next * 14}px)` }}>
          <Words text="“Wait, who’s doing what?”" from={q} per={0.12} size={150} mark={[1, 4]} markAt={q + 0.75} />
        </div>
      </Center>
      <Center>
        <div style={{ opacity: next }}>
          <Words text="Already written down." from={ans + 0.2} per={0.1} size={150} mark={[1, 3]} markAt={word('ans', 'written') + 0.1} />
        </div>
      </Center>
    </>
  );
}

// Press record, talk, watch the tasks arrive, add them to the board: one continuous take.
function Record() {
  const click1 = word('how', 'record') + 0.1;
  const click2 = word('how', 'talk') + 0.15;
  const L = at('live');
  const [i1, i2, i3] = [L + 0.35, L + 1.2, word('live', "who's") - 0.4];
  const row = (n: 'live1' | 'live2' | 'live3', k: number) => F[n].items[k].r as Box;
  const stopClick = word('stop', 'stop') + 0.2;
  const add = word('stop', 'one') + 0.15;
  const toBoard = at('board') - 0.35;
  const who = row('live3', 1), when = row('live3', 2);
  const stop = mid(F.live3.stop), addB = mid(F.made.add), rec = mid(F.home.record), start = mid(F.record.start);
  const check = word('stop', 'check');
  const fix = F.critical.first[0] as Box;
  const nextUp: Box = [310, 238, 638, 316];
  return (
    <AppWindow
      screens={[
        { t: 0, src: 'home' }, { t: click1 + 0.05, src: 'record' }, { t: click2 + 0.1, src: 'live0' },
        { t: i1, src: 'live1' }, { t: i2, src: 'live2' }, { t: i3, src: 'live3' },
        { t: stopClick + 0.1, src: 'made' }, { t: add + 0.1, src: 'added' }, { t: toBoard, src: 'board' },
      ]}
      cams={[
        { t: at('how') - 0.9, x: 720, y: 470, z: 1.02 }, { t: at('how') + 0.7, x: 720, y: 460, z: 1.14 },
        { t: click1 - 0.1, x: 520, y: 330, z: 1.5 }, { t: click2, x: 720, y: 460, z: 1.5 },
        { t: i1, x: 720, y: 480, z: 1.62 }, { t: word('live', 'due') + 0.2, x: 720, y: 610, z: 1.95 },
        { t: stopClick, x: 720, y: 620, z: 1.75 }, { t: check - 0.1, x: 1010, y: 330, z: 1.75 }, { t: word('stop', 'add'), x: 1080, y: 420, z: 1.7 },
        { t: add + 0.1, x: 1080, y: 700, z: 1.6 }, { t: toBoard + 0.5, x: 760, y: 440, z: 1.2 }, { t: end('board') + 1, x: 720, y: 350, z: 1.5 },
      ]}
      pointer={[
        { t: at('how') + 0.2, x: 620, y: 620 }, { t: click1, ...rec, click: true }, { t: click2 - 0.55, x: start.x - 30, y: start.y - 8 }, { t: click2, ...start, click: true },
        { t: i1 + 0.4, x: 980, y: 600 }, { t: word('live', "who's") - 0.05, x: who[0] + 14, y: who[3] - 20 }, { t: word('live', "who's") + 0.55, x: who[0] + 78, y: who[3] - 18 },
        { t: word('live', 'when') + 0.1, x: when[0] + 96, y: when[3] - 20 }, { t: word('live', 'due') + 0.25, x: when[0] + 172, y: when[3] - 18 },
        { t: stopClick, ...stop, click: true }, { t: check - 0.05, x: F.made.pricing[0][0], y: F.made.pricing[0][3] }, { t: check + 0.5, x: F.made.pricing[0][2] + 6, y: F.made.pricing[0][3] },
        { t: add - 0.25, x: addB.x + 8, y: addB.y - 4 }, { t: add, ...addB, click: true }, { t: toBoard + 0.5, x: 520, y: 330 }, { t: word('board', 'next'), x: 470, y: 290 },
        { t: word('board', 'fix') - 0.05, x: fix[0], y: fix[3] }, { t: word('board', 'fix') + 0.55, x: fix[2] + 6, y: fix[3] },
      ]}
      hovers={[
        { box: F.home.record, from: click1 - 0.35, until: click1 + 0.02, radius: 22 },
        { box: F.record.start, from: click2 - 0.35, until: click2 + 0.05, radius: 22 },
        { box: row('live1', 0), from: i1 + 0.1, until: i2 - 0.2 },
        { box: F.live3.stop, from: stopClick - 0.3, until: stopClick + 0.05, radius: 22 },
        { box: F.made.add, from: add - 0.35, until: add + 0.05, radius: 22, lift: 0.03 },
        { box: nextUp, from: word('board', 'next') - 0.2, until: word('board', 'fix') - 0.2 },
      ]}
      marks={[
        { box: [who[0] + 36, who[3] - 33, who[0] + 80, who[3] - 14], from: word('live', "who's"), dur: 0.5, until: stopClick - 0.1 },
        { box: [when[0] + 96, when[3] - 33, when[0] + 158, when[3] - 14], from: word('live', 'when') + 0.1, dur: 0.6, until: stopClick - 0.1 },
        { box: F.made.pricing[0], from: check, until: add }, { box: F.made.crash[0], from: check + 0.3, until: add },
        { box: F.made.venue[0], from: check + 0.6, until: add }, { box: F.made.emails[0], from: check + 0.9, until: add },
        { box: fix, from: word('board', 'fix') },
      ]}
    />
  );
}

function Understands() {
  const h = F.questions.hindi[0] as Box, e = F.questions.english[0] as Box;
  const hin = word('lang', 'hindi'), both = word('lang', 'understands') - 0.1;
  return (
    <AppWindow
      screens={[{ t: 0, src: 'questions' }]}
      cams={[
        { t: at('lang') - 0.9, x: 640, y: 420, z: 1.2 }, { t: hin, x: 600, y: 330, z: 1.75 }, { t: both + 0.4, x: 610, y: 470, z: 1.75 }, { t: at('more') + 1, x: 640, y: 480, z: 1.6 },
      ]}
      pointer={[
        { t: at('lang'), x: 860, y: 420 }, { t: hin - 0.05, x: h[0], y: h[3] }, { t: hin + 0.8, x: h[2] + 5, y: h[3] }, { t: both, x: e[0], y: e[3] }, { t: both + 0.8, x: e[2] + 5, y: e[3] },
      ]}
      marks={[
        { box: h, from: hin, dur: 0.8 }, { box: e, from: both, dur: 0.8 },
      ]}
    />
  );
}

// Someone speaks Spanish: the sentence arrives word by word as it is said.
function Spanish() {
  const t = useT();
  const hint = ramp(t, at('es') - 0.35, 0.8);
  const line = (words: string, first: string, mark?: [number, number]) => (
    <Words text={words} from={word('es', first) - 0.15} per={0.17} size={128} mark={mark} markAt={word('es', 'propuesta')} />
  );
  return (
    <Center>
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontFamily: SANS, fontSize: 40, letterSpacing: '-0.02em', color: C.muted, marginBottom: 34, opacity: hint, transform: `translateY(${(1 - hint) * 24}px)` }}>Someone speaks Spanish</div>
        {line('“Marta va a enviar', 'marta')}
        {line('la propuesta al cliente', 'propuesta', [0, 2])}
        {line('el lunes.”', 'lunes')}
      </div>
    </Center>
  );
}

// The same sentence in the app: an English task, and the transcript switched back to Spanish.
function Keep() {
  const task = F.esEnglish.task[0] as Box;
  const mark = word('keep', 'task') - 0.1;
  const pick = word('keep', 'keep') - 0.15;
  const es = F.esEnglish.options[1] as Box, o = mid(es);
  const said: Box = [348, 205, 684, 225]; // the first sentence of the transcript
  return (
    <AppWindow
      screens={[{ t: 0, src: 'esEnglish' }, { t: pick + 0.05, src: 'esSpanish' }]}
      cams={[
        { t: at('keep') - 0.9, x: 800, y: 380, z: 1.2 }, { t: mark, x: 1090, y: 260, z: 1.95 }, { t: word('keep', 'want') - 0.1, x: 1080, y: 262, z: 1.95 },
        { t: word('keep', 'spanish') + 0.2, x: 640, y: 265, z: 1.95 }, { t: end('keep') + 0.9, x: 625, y: 262, z: 2.1 },
      ]}
      pointer={[
        { t: at('keep') - 0.1, x: 980, y: 420 }, { t: mark, x: task[0], y: task[3] }, { t: mark + 0.7, x: task[2] + 5, y: task[3] }, { t: word('keep', 'want') + 0.1, x: task[2] - 20, y: 300 },
        { t: pick, ...o, click: true }, { t: pick + 0.45, x: said[0], y: said[3] }, { t: pick + 1.15, x: said[2] + 5, y: said[3] },
      ]}
      hovers={[{ box: es, from: pick - 0.35, until: pick + 0.03, radius: 7 }]}
      marks={[{ box: task, from: mark, dur: 0.7 }, { box: said, from: pick + 0.45, dur: 0.7 }]}
    />
  );
}

function Gaps() {
  const [q3a, q3b] = F.questions.q3 as Box[];
  const own = word('gaps', 'who');
  return (
    <AppWindow
      screens={[{ t: 0, src: 'questions' }]}
      cams={[{ t: at('gaps') - 0.9, x: 900, y: 470, z: 1.3 }, { t: at('gaps') + 1.1, x: 1090, y: 560, z: 1.85 }, { t: end('gaps') + 0.8, x: 1110, y: 580, z: 2 }]}
      pointer={[{ t: at('gaps'), x: 900, y: 470 }, { t: own - 0.1, x: q3a[0], y: q3a[3] }, { t: own + 0.5, x: q3a[2] + 4, y: q3a[3] }, { t: own + 1, x: q3b[2] + 8, y: q3b[3] }]}
      marks={[{ box: q3a, from: own - 0.05, dur: 0.5 }, { box: q3b, from: own + 0.45, dur: 0.35 }]}
    />
  );
}

function Drift() {
  const [a1, a2] = F.drift.then as Box[];
  const b = F.drift.now[0] as Box;
  const y = a1[1]; // the two cards move with the notes above them
  const s = word('drift', 'then') - 0.55, n = word('drift', 'saying') - 0.35;
  return (
    <AppWindow
      screens={[{ t: 0, src: 'drift' }]}
      cams={[{ t: at('drift') - 0.9, x: 740, y: 430, z: 1.15 }, { t: s, x: 760, y: y - 16, z: 1.9 }, { t: end('drift') + 1, x: 880, y: y - 11, z: 2 }]}
      pointer={[{ t: at('drift') + 0.2, x: 900, y: 760 }, { t: s, x: a1[0], y: a1[3] }, { t: s + 0.6, x: a1[2] + 4, y: a1[3] }, { t: n, x: b[0], y: b[3] }, { t: n + 0.7, x: b[2] + 5, y: b[3] }]}
      hovers={[{ box: [472, y - 35, 844, y + 69], from: s - 0.4, until: n - 0.2, lift: 0.025 }, { box: [852, y - 35, 1224, y + 69], from: n - 0.15, until: 999, lift: 0.025 }]}
      marks={[{ box: a1, from: s, dur: 0.6 }, { box: a2, from: s + 0.55, dur: 0.2 }, { box: b, from: n, dur: 0.7 }]}
    />
  );
}

function Plan() {
  const open = word('plan', 'meeting') + 0.05;
  const save = word('plan', 'opens') - 0.1;
  const s = mid(F.profile.schedule), v = mid(F.schedule.save), m = F.planned.starts[0] as Box;
  return (
    <AppWindow
      screens={[{ t: 0, src: 'profile' }, { t: open + 0.05, src: 'schedule' }, { t: save + 0.1, src: 'planned' }]}
      cams={[{ t: at('plan') - 0.9, x: 800, y: 420, z: 1.15 }, { t: open, x: 880, y: 330, z: 1.6 }, { t: save, x: 760, y: 470, z: 1.55 }, { t: end('plan') + 0.9, x: 800, y: 360, z: 2 }]}
      pointer={[{ t: at('plan') - 0.1, x: 1000, y: 560 }, { t: open, ...s, click: true }, { t: save, ...v, click: true }, { t: save + 0.75, x: m[0], y: m[3] }, { t: save + 1.4, x: m[2] + 5, y: m[3] }]}
      hovers={[{ box: F.profile.schedule, from: open - 0.35, until: open + 0.03, radius: 18 }, { box: F.schedule.save, from: save - 0.35, until: save + 0.03, radius: 22 }]}
      marks={[{ box: m, from: save + 0.75, dur: 0.65 }]}
    />
  );
}

function Private() {
  const b = F.record.private[0] as Box;
  const w = word('priv', 'never') - 0.1;
  return (
    <AppWindow
      screens={[{ t: 0, src: 'record' }]}
      cams={[{ t: at('priv') - 0.9, x: 720, y: 450, z: 1.2 }, { t: w, x: 700, y: 410, z: 2.3 }, { t: end('priv') + 0.9, x: 690, y: 420, z: 2.5 }]}
      pointer={[{ t: at('priv') + 0.3, x: 860, y: 560 }, { t: w, x: b[0], y: b[3] }, { t: w + 0.9, x: b[2] + 4, y: b[3] }]}
      marks={[{ box: b, from: w, dur: 0.9 }]}
    />
  );
}

// The same board in two windows: a card moved in one arrives in the other. Then: AWS Amplify.
function Together() {
  const t = useT();
  const a = at('aws');
  const move = word('aws', 'tasks') + 0.1;
  const host = word('aws', 'hosted') - 0.2;
  const p = ramp(t, a + 0.3, 1.1, INOUT);
  const q = ramp(t, host, 0.9, INOUT);
  const board = (side: -1 | 1, delay: number) => (
    <div style={{ position: 'absolute', inset: 0, transform: `translateX(${side * 465 * p}px) translateY(${-q * 190}px) scale(${mix(0.86, 1, p) * (1 - q * 0.26)})`, opacity: side === 1 ? p : 1 }}>
      <AppWindow
        screens={[{ t: 0, src: 'board' }, { t: move + delay, src: 'moved' }]}
        cams={[{ t: a - 1, x: 720, y: 450, z: 0.98 }, { t: a + 0.3, x: 720, y: 450, z: 0.98 }, { t: a + 1.4, x: 720, y: 450, z: 0.61 }]}
        hovers={[{ box: [1062, 238, 1390, 316], from: move + delay + 0.25, until: move + delay + 1.5 }]}
        pointer={side === -1 ? [{ t: a + 0.6, x: 900, y: 600 }, { t: move - 0.7, x: 860, y: 280 }, { t: move, x: 1230, y: 280, click: true }] : []}
      />
    </div>
  );
  return (
    <>
      {board(1, 0.55)}
      {board(-1, 0)}
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 130, textAlign: 'center', opacity: q }}>
        <Words text="Hosted and synced with AWS Amplify" from={host + 0.2} per={0.09} size={92} mark={[4, 6]} markAt={word('aws', 'amplify') - 0.4} />
      </div>
    </>
  );
}

function End() {
  const t = useT();
  const e = at('end');
  const logo = ramp(t, e - 0.4, 1.2);
  const c = at('comp');
  const tag = ramp(t, c - 0.2, 0.8);
  return (
    <Center>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 40 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 30, opacity: Math.min(1, logo * 2), transform: `scale(${0.9 + 0.1 * logo})` }}>
          <LogoTile size={120} p={logo} />
          <Words text="Deskmind" from={e - 0.2} size={132} tracking={-0.055} />
        </div>
        <div style={{ textAlign: 'center' }}>
          <Words text="You do the talking." from={word('end', 'you') - 0.1} per={0.11} size={76} weight={500} />
          <Words text="It keeps track of the rest." from={word('end', 'it') - 0.1} per={0.11} size={76} weight={500} mark={[1, 3]} markAt={word('end', 'keeps') + 0.2} />
        </div>
        <div style={{ marginTop: 26, opacity: tag, transform: `translateY(${(1 - tag) * 24}px)`, fontFamily: SANS, fontSize: 32, letterSpacing: '-0.015em', color: C.muted, textAlign: 'center', lineHeight: 1.5 }}>
          Made for the <span style={{ color: C.ink, fontWeight: 600 }}>AWS Amplify Your Ideas Competition</span>
          <br />
          deskmind.amplify.app
        </div>
      </div>
    </Center>
  );
}

/** Scenes with the moment each one takes over from the previous. `swing` turns the change like a page. */
export const SCENES: { id: string; from: number; swing: 'zoom' | 'left' | 'up'; C: () => React.ReactNode }[] = [
  { id: 'hello', from: 0, swing: 'zoom', C: Hello },
  { id: 'ask', from: at('ask') - 0.5, swing: 'zoom', C: Ask },
  { id: 'record', from: at('how') - 0.6, swing: 'up', C: Record },
  { id: 'understands', from: at('lang') - 0.6, swing: 'left', C: Understands },
  { id: 'spanish', from: at('es') - 0.75, swing: 'zoom', C: Spanish },
  { id: 'keep', from: at('keep') - 0.6, swing: 'up', C: Keep },
  { id: 'gaps', from: at('gaps') - 0.6, swing: 'left', C: Gaps },
  { id: 'drift', from: at('drift') - 0.5, swing: 'left', C: Drift },
  { id: 'plan', from: at('plan') - 0.5, swing: 'left', C: Plan },
  { id: 'private', from: at('priv') - 0.6, swing: 'zoom', C: Private },
  { id: 'together', from: at('aws') - 0.5, swing: 'up', C: Together },
  { id: 'end', from: at('end') - 0.7, swing: 'zoom', C: End },
];

export function Titles() {
  const w = word;
  return (
    <>
      <Title text="Press record. Just talk." from={w('how', 'press') - 0.1} until={at('live') - 0.35} accent={[1]} />
      <Title text="Tasks appear while you talk" from={at('live')} until={w('live', "who's") - 0.35} />
      <Title text="Who, and by when" from={w('live', "who's") - 0.05} until={at('stop') - 0.3} accent={[0, 3]} />
      <Title text="Check it. Add it. Done." from={w('stop', 'check') - 0.1} until={at('board') - 0.45} accent={[4]} />
      <Title text="Everyone sees what’s next" from={at('board')} until={end('board') + 0.25} />
      <Title text="English, हिन्दी, or both" from={w('lang', 'english') - 0.1} until={at('more') - 0.3} />
      <Title text="And many more languages" from={w('more', 'lots') - 0.15} until={at('es') - 0.6} accent={[2]} />
      <Title text="Tasks in English" from={w('keep', 'task') - 0.1} until={w('keep', 'want') - 0.3} accent={[2]} />
      <Title text="Transcript in your language" from={w('keep', 'transcript') - 0.1} until={end('keep') + 0.3} accent={[3]} />
      <Title text="The questions people forget" from={w('gaps', 'questions') - 0.2} until={end('gaps') + 0.3} />
      <Title text="Then and now, side by side" from={w('drift', 'shows') - 0.1} until={end('drift') + 0.3} />
      <Title text="Opens by itself, on time" from={w('plan', 'opens') - 0.1} until={end('plan') + 0.3} />
      <Title text="Never leaves your device" from={w('priv', 'never') - 0.1} until={end('priv') + 0.2} accent={[0]} />
    </>
  );
}

export const total = T.total / FPS;
export { SOFT };
