// Raw classifier confidence on clear command-style actions and look-alike info sentences.
// Uses the same prepareInput path extractMeeting uses (roster masking, date masking), with no
// speaker and no previous sentence, so the probabilities are the model's alone (no rule refinement).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareInput } from './features.ts';
import { getClassifier } from './classifier.ts';

const ROSTER = ['Priya', 'Tomas', 'Marco', 'Amara'];
const MEETING_DATE = '2026-12-18';

function predict(text: string) {
  return getClassifier().predict(prepareInput(text, { speaker: null, prev: null, roster: ROSTER, meetingDate: MEETING_DATE }));
}

const ACTIONS = [
  'Tomas: fix the CSV import crash before the demo, it is blocking two customers.',
  'Marco should book the venue for the January offsite by next week.',
  '@Amara draft the onboarding email sequence.',
  'Book the venue for the offsite.',
];

const INFO = ['Priya booked the venue last week.', 'The send button is broken on Safari.'];

for (const text of ACTIONS) {
  test(`action probability >= 0.70: ${text}`, () => {
    const p = predict(text);
    assert.ok(p.probs.action >= 0.7, `action prob ${p.probs.action.toFixed(3)} (kind ${p.kind})`);
    assert.equal(p.kind, 'action');
  });
}

for (const text of INFO) {
  test(`classified as info: ${text}`, () => {
    const p = predict(text);
    assert.equal(p.kind, 'info', `kind ${p.kind}, probs ${JSON.stringify(p.probs)}`);
  });
}
