// Deterministic benchmark transcript (D-17): cycles fixed meeting lines across four speakers.
const SPEAKERS = ['Priya', 'Tomas', 'Marco', 'Amara'];

const LINES: readonly string[] = [
  "Morning everyone, let's get started with the weekly product sync.",
  'Quick recap first: the Acorn pilot went well and they want to expand to two more teams.',
  'I will send the revised pricing deck to Acorn by Friday.',
  'Tomas, can you fix the CSV import crash before the demo? It is blocking two customers.',
  'Sure, I can take that today.',
  'We agreed to keep the free tier at three seats for now.',
  'Did anyone talk to legal about the new data processing addendum?',
  'Not yet, I was waiting for the final draft from their side.',
  'Marco should book the venue for the January offsite by next week.',
  "Let's go with Postmark for transactional email, the deliverability numbers were better.",
  'What is the status on the billing migration?',
  'About seventy percent done, the remaining part is the invoice history backfill.',
  "I'll finish the backfill script and run it on staging tomorrow.",
  'Amara, could you draft the onboarding email sequence and share it in the channel?',
  'Yes, I will have a first version by Wednesday.',
  'The dashboard load time dropped from four seconds to just under one second after the cache change.',
  'That is a big win, nice work on that.',
  'We still need to update the roadmap slides before the board meeting.',
  'Who is presenting the roadmap this time?',
  'I can present it, but I need the latest numbers from finance.',
  'Priya will ping finance for the Q4 numbers and forward them to Marco.',
  'One more thing: the mobile beta crash rate went up after the last release.',
  'I looked at it yesterday, it seems to be the image picker on older Android phones.',
  'Can someone reproduce it on a Pixel 4 and file a ticket with the logs?',
  'I will do it after lunch.',
  'Decision on the Android beta: we are pausing it until the crash is fixed.',
  'Should we tell the beta users about the pause?',
  "Yes, Amara will post a short note in the beta community by end of day.",
  'Support volume is flat this week, nothing unusual in the queue.',
  'The security review with IT is still not scheduled.',
  'Schedule the security review with IT for early next week, please.',
  'Okay, I will reach out to them this afternoon.',
  'Hiring update: we have two final round interviews for the backend role on Thursday.',
  'Marco and Tomas will run the system design interview.',
  'Do we have a rubric for that interview yet?',
  'We used the old one last time, but it needs a refresh.',
  'Tomas will refresh the interview rubric and send it around by Wednesday.',
  'Anything else before we wrap up?',
  'No, I think that is everything, thanks all.',
  'Thanks everyone, see you next week.',
];

function countWords(s: string): number {
  return s.split(/\s+/).filter((w) => w.length > 0).length;
}

export function makeBenchTranscript(minWords: number): { text: string; roster: string[] } {
  const out: string[] = [];
  let words = 0;
  for (let i = 0; words < minWords; i++) {
    const line = LINES[i % LINES.length];
    out.push(`${SPEAKERS[i % SPEAKERS.length]}: ${line}`);
    words += countWords(line) + 1;
  }
  return { text: out.join('\n'), roster: [...SPEAKERS] };
}
