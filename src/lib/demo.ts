// One-click judge demo: the sample workspace, with its current meeting replaced by a bilingual
// Hindi + English recording in the exact note format the multilingual recorder writes
// (speech/languages.ts composeNoteBody). The English section mirrors SAMPLE_NOTE, so extraction,
// the blocker chain (CSV crash -> demo -> recording), decision drift (SendGrid -> Postmark) and the
// slipped venue commitment all show. Pure and React-free so node tests run the real engine on it.
import { sampleState, SAMPLE_NOTE } from './sample.ts';
import type { State } from './persist.ts';

/** Same heading as speech/languages.ts TRANSLATION_HEADING (asserted in demo.test.ts). */
export const DEMO_TRANSLATION_HEADING = 'English translation (on-device)';
export const DEMO_TITLE = 'Weekly product sync (Hindi recording)';

const LINES: readonly (readonly [speaker: string, hindi: string, english: string])[] = [
  ['Priya', 'अकॉर्न पायलट कॉल के बाद माहौल अच्छा था। हमने तय किया कि फ्री टियर तीन सीटों पर ही रहेगा।', 'Good energy after the Acorn pilot call. We agreed to keep the free tier at three seats.'],
  ['Priya', 'मैं शुक्रवार तक संशोधित प्राइसिंग डेक अकॉर्न को भेज दूंगी।', 'I will send the revised pricing deck to Acorn by Friday.'],
  ['Tomas', 'मैं डेमो से पहले CSV इंपोर्ट क्रैश ठीक कर दूंगा, यह दो ग्राहकों को रोक रहा है।', "I'll fix the CSV import crash before the demo, it is blocking two customers."],
  ['Marco', 'मैं अगले हफ्ते तक जनवरी ऑफसाइट के लिए वेन्यू बुक कर दूंगा।', 'I will book the venue for the January offsite by next week.'],
  ['Priya', 'अमारा, कृपया ऑनबोर्डिंग ईमेल सीक्वेंस का ड्राफ्ट बना दो।', 'Amara, please draft the onboarding email sequence.'],
  ['Amara', 'ठीक है। CSV इंपोर्ट क्रैश ठीक होते ही मैं प्रोडक्ट डेमो रिकॉर्ड कर दूंगी।', 'Sure. I will record the product demo once the CSV import crash is fixed.'],
  ['Tomas', 'ट्रांजैक्शनल ईमेल के लिए हम Postmark का इस्तेमाल करेंगे।', "We'll go with Postmark for transactional email."],
  ['Marco', 'किसी को कभी प्राइसिंग पेज देख लेना चाहिए।', 'Someone should look into the pricing page sometime.'],
];

export const DEMO_NOTE = [
  'Transcript (Hindi)',
  ...LINES.map(([s, hi]) => `${s}: ${hi}`),
  '',
  DEMO_TRANSLATION_HEADING,
  ...LINES.map(([s, , en]) => `${s}: ${en}`),
].join('\n');

/** The demo workspace and the id of the bilingual meeting to open. */
export function demoState(today: string, uuid: () => string, now?: string): { state: State; noteId: string } {
  const base = sampleState(today, uuid, now);
  const current = base.notes.find((n) => n.body === SAMPLE_NOTE);
  if (!current) throw new Error('sample meeting missing');
  const notes = base.notes.map((n) => (n.id === current.id ? { ...n, title: DEMO_TITLE, body: DEMO_NOTE, tags: ['product', 'launch', 'hindi'] } : n));
  return { state: { ...base, notes }, noteId: current.id };
}

/** True when the workspace holds nothing of the user's own: empty, or only the untouched sample. */
export function isDisposable(state: Pick<State, 'notes' | 'tasks'>, untouched: { taskIds: Set<string>; noteIds: Set<string> }): boolean {
  return state.notes.every((n) => untouched.noteIds.has(n.id)) && state.tasks.every((t) => untouched.taskIds.has(t.id));
}
