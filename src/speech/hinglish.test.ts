import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractMeeting } from '../engine/extract.ts';
import { hinglishToEnglish, isHinglish, repairNames } from './hinglish.ts';

const en = (s: string) => hinglishToEnglish(s).text;

test('the reported line becomes a correct task', () => {
  assert.equal(en('WhatsApp install karo.'), 'Please install WhatsApp.');
  assert.deepEqual(extractMeeting(en('WhatsApp install karo.')).actions.map((a) => a.title), ['Install WhatsApp']);
});

// Spelled the way the model writes them.
const LINES: [string, string][] = [
  ['Report bhej do shukravaar tak.', 'Please send the report by Friday.'],
  ['Kal tak website deploy karna hai.', 'We need to deploy the website by tomorrow.'],
  ['Ravi ko email kar dena.', 'Please email Ravi.'],
  ['Client ko call karo aaj shaam ko.', 'Please call the client this evening.'],
  ['Login page ka bag fix karo.', 'Please fix the login page bug.'],
  ['Meeting Monday ko shift kar do.', 'Please shift the meeting to Monday.'],
  ['Priya demo taiyaar karegi tharsare tak.', 'Priya will prepare the demo by Thursday.'],
  ['Payment gateway test karna hai.', 'We need to test the payment gateway.'],
  ['Database ka backup le lo.', 'Please take the database backup.'],
  ['Budget approve ho gaya hai ab vendor ko bata do.', 'The budget is approved. Please tell the vendor.'],
  ['Design ki file share karod team ke saath.', 'Please share the design file with the team.'],
  ['Invoice check karo aur accounts ko forward karo.', 'Please check the invoice. Please forward it to accounts.'],
  ['Fly it ki ticket book kar lena.', 'Please book the flight ticket.'],
  ['Server restart kar do please.', 'Please restart the server.'],
  ['Amit ko bolo ki naya poster banaen.', 'Please tell Amit to make the new poster.'],
  ['Rohan ko invoice bhej do kal tak.', 'Please send the invoice to Rohan by tomorrow.'],
  ['Main kal client se baat karunga.', 'I will talk to the client tomorrow.'],
  ['Mujhe budget sheet update karni hai.', 'I need to update the budget sheet.'],
  ['Kya aap ye file check kar sakte ho?', 'Can you check this file?'],
  ['Hamne faisla kiya hai ki daphtar somvaar ko band rahega.', 'We decided the office will be closed on Monday.'],
  ['Humne decide kiya hai ki launch agle hafte hoga.', 'We decided the launch will be next week.'],
];
for (const [said, want] of LINES) test(`"${said}"`, () => assert.equal(en(said), want));

test('owners, dates and decisions survive the trip through the engine', () => {
  const text = en('Priya demo taiyaar karegi tharsare tak. Hamne faisla kiya hai ki daphtar somvaar ko band rahega.');
  const r = extractMeeting(text, { meetingDate: '2026-12-22', roster: ['Priya'] });
  assert.deepEqual(r.actions.map((a) => [a.title, a.owner, a.due]), [['Prepare the demo', 'Priya', '2026-12-24']]);
  assert.equal(r.decisions.length, 1);
});

test('English passes through untouched, also between Hinglish sentences', () => {
  const s = 'We decided to move the demo to next Tuesday. Can you fix the login bug today?';
  assert.deepEqual(hinglishToEnglish(s), { text: s, unsure: false });
  assert.equal(en('Thanks everyone. Report bhej do.'), 'Thanks everyone. Please send the report.');
});

test('talk it cannot read is left out rather than mistranslated; an unread request is reported', () => {
  assert.deepEqual(hinglishToEnglish('So, mera favorite festival hai divaali.'), { text: '', unsure: false });
  assert.equal(en('Mausam aaj bahut achchha hai.'), '');
  assert.equal(en('Budget approve ho'), '');
  assert.equal(en('Meeting kal hai.'), 'The meeting is tomorrow.');
  assert.deepEqual(hinglishToEnglish('Milte hain agli kahaani mein.').text, '');
  const odd = hinglishToEnglish('Gupha ke andar jhaadu lagaana hai.');
  assert.equal(odd.text, '');
  assert.equal(odd.unsure, true);
});

test('isHinglish: words decide, and English is never mistaken for Hindi', () => {
  for (const s of ['WhatsApp install karo', 'What\'s up install karo?', 'Payment gateway test karna hai.', 'Dishes kaaphi pasand hai and apart from that I like sweets also.', 'प्रिया भेजेगी']) assert.equal(isHinglish(s), true, s);
  for (const s of [
    'Please install WhatsApp on the new phone.',
    'So the question is, what is your favorite festival? How did you celebrate it?',
    'I have also visited the beaches of Andaman and Nicobar.',
    'Main street is closed, so do the data sync in the main branch.',
    'Tom and Jane had a bar tab, he said to me.',
    'Okay.',
  ]) assert.equal(isHinglish(s), false, s);
});

test('repairNames fixes WhatsApp only where the app is meant', () => {
  assert.equal(repairNames("What's up install karo."), 'WhatsApp install karo.');
  assert.equal(repairNames('Vaats app install karo.'), 'WhatsApp install karo.');
  assert.equal(repairNames('Vah arts app install karo.'), 'WhatsApp install karo.');
  assert.equal(repairNames('Vatsap group mein message daalo.'), 'WhatsApp group mein message daalo.');
  assert.equal(repairNames("What's up with the budget?"), "What's up with the budget?");
});
