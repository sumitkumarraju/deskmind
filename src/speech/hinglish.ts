// Hinglish (Hindi and English mixed, in Latin letters) to plain English, for the extraction engine.
// Our own rules, no model: work speech in Hinglish is mostly English nouns and verbs held together
// by a small, closed set of Hindi words ("login page ka bug fix karo"), so a verb table, the
// postpositions and a word list are enough to put it in English order. It runs in under a
// millisecond. Every result carries a confidence: the share of words it understood. Callers fall
// back to Whisper's translation when it is low. Pure: no DOM, no imports, node-tested.

/** Spelling varies ("shukravaar", "shukrawar"), so words are compared by a rough phonetic key. */
export function romanKey(word: string): string {
  return word
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/w/g, 'v')
    .replace(/ph/g, 'f')
    .replace(/z/g, 'j')
    .replace(/aa+/g, 'a')
    .replace(/ee+|ii+/g, 'i')
    .replace(/oo+|uu+/g, 'u')
    .replace(/ay(?=[eio]|$)/g, 'a')
    .replace(/y(?=[ei])/g, '')
    .replace(/([aeiou])i?n$/, (m, v: string) => (m.length > 2 ? m : v + 'n'))
    .replace(/(.)\1+/g, '$1');
}

type Form = 'stem' | 'imp' | 'inf' | 'fut' | 'past' | 'hab' | 'conj' | 'subj';
type Person = 'I' | 'we' | null;
type VerbHit = { en: string; form: Form; person: Person; light?: boolean; aux?: string };

// Hindi stem → English verb, regular past. 'kar' is the light verb that turns a noun or an English verb into a verb.
const VERBS: Record<string, [string, string]> = {
  kar: ['do', 'did'], bhej: ['send', 'sent'], bana: ['make', 'made'], bata: ['tell', 'told'], bol: ['tell', 'told'], dekh: ['check', 'checked'],
  likh: ['write', 'wrote'], padh: ['read', 'read'], bula: ['call', 'called'], khol: ['open', 'opened'], badal: ['change', 'changed'], hata: ['remove', 'removed'],
  dal: ['add', 'added'], daal: ['add', 'added'], jod: ['add', 'added'], kharid: ['buy', 'bought'], bech: ['sell', 'sold'], mil: ['meet', 'met'], puch: ['ask', 'asked'], rakh: ['keep', 'kept'],
  chala: ['run', 'ran'], samjha: ['explain', 'explained'], sun: ['listen', 'listened'], nikal: ['take out', 'took out'], laga: ['put', 'put'], dhundh: ['find', 'found'],
  bhar: ['fill', 'filled'], sudhar: ['fix', 'fixed'], dikha: ['show', 'showed'], la: ['bring', 'brought'], pahuncha: ['deliver', 'delivered'], sikha: ['teach', 'taught'],
  mang: ['ask for', 'asked for'], mangva: ['order', 'ordered'], bhul: ['forget', 'forgot'], chuk: ['finish', 'finished'], rok: ['stop', 'stopped'], chhod: ['leave', 'left'], bech_: ['sell', 'sold'], uth: ['pick up', 'picked up'], utha: ['pick up', 'picked up'], lauta: ['return', 'returned'],
  de: ['give', 'gave'], le: ['take', 'took'], ja: ['go', 'went'], a: ['come', 'came'], ho: ['be', 'was'],
};
const LIGHT_PAST = new Map<string, string>();
const VERB_FORMS = new Map<string, VerbHit>();
const put = (w: string, hit: VerbHit) => {
  const k = romanKey(w);
  if (!VERB_FORMS.has(k)) VERB_FORMS.set(k, hit);
};
function conjugate(stem: string, en: string): void {
  const h = (form: Form, person: Person = null): VerbHit => ({ en, form, person, light: stem === 'kar', aux: stem });
  const v = /[aeiou]$/.test(stem);
  put(stem, h('stem'));
  for (const s of v ? ['o', 'iye', 'iyega'] : ['o', 'iye', 'iyega', 'ie']) put(stem + s, h('imp'));
  for (const s of ['na', 'ni', 'ne', 'naa']) put(stem + s, h('inf'));
  for (const s of ['ega', 'egi', 'enge', 'engi', 'oge', 'ogi', 'yega', 'yegi', 'yenge']) put(stem + s, h('fut', /eng/.test(s) ? 'we' : null));
  for (const s of ['unga', 'ungi', 'oonga', 'oongi']) put(stem + s, h('fut', 'I'));
  for (const s of ['ta', 'te', 'ti']) put(stem + s, h('hab'));
  for (const s of ['kar', 'ke', 'karke']) put(stem + s, h('conj'));
  for (const s of v ? ['ya', 'yi'] : ['a', 'i']) put(stem + s, h('past'));
  for (const s of ['en', 'ein', 'e', 'ye', 'yen']) put(stem + s, h('subj'));
}
const irregular = (en: string, aux: string, forms: Partial<Record<Form, string>>, light = false) => {
  for (const [form, list] of Object.entries(forms) as [Form, string][]) for (const w of list.split(' ')) put(w, { en, form, person: null, light, aux });
};
irregular('do', 'kar', { imp: 'kijiye kijiyega kijie karo', past: 'kiya kiye', conj: 'karke' }, true);
irregular('give', 'de', { stem: 'de', imp: 'do dijiye dijiyega dijie', past: 'diya diye di', inf: 'dena deni dene', fut: 'dega degi denge doge' });
put('dunga', { en: 'give', form: 'fut', person: 'I', aux: 'de' });
put('dungi', { en: 'give', form: 'fut', person: 'I', aux: 'de' });
irregular('take', 'le', { stem: 'le', imp: 'lo lijiye lijiyega lijie', past: 'liya liye li', inf: 'lena leni lene', fut: 'lega legi lenge loge' });
put('lunga', { en: 'take', form: 'fut', person: 'I', aux: 'le' });
put('lungi', { en: 'take', form: 'fut', person: 'I', aux: 'le' });
irregular('go', 'ja', { stem: 'ja', imp: 'jao jaiye', past: 'gaya gayi gaye gai', inf: 'jana jani jane', fut: 'jayega jayegi jayenge jaega jaegi jaenge' });
irregular('be', 'ho', { past: 'hua hui hue', inf: 'hona honi hone', fut: 'hoga hogi honge rahega rahegi rahenge', stem: 'ho' });
for (const [stem, [en, past]] of Object.entries(VERBS)) {
  if (stem.endsWith('_')) continue;
  LIGHT_PAST.set(en, past);
  if (!['de', 'le', 'ja', 'ho', 'a'].includes(stem)) conjugate(stem, en);
}
irregular('come', 'a', { imp: 'aao aaiye', inf: 'aana aani aane', fut: 'aayega aayegi aayenge aaega aaenge' });
irregular('bring', 'la', { inf: 'liyaana leaana', conj: 'laakar' });

/** Verbs that only finish the verb before them: "bhej do", "kar lena", "ho gaya". */
const VECTORS = new Set(['de', 'le', 'ja', 'dal', 'rakh', 'a']);

const COPULA = new Set(['hai', 'hain', 'he', 'hei'].map(romanKey));
const PAST_COPULA = new Set(['tha', 'thi', 'the'].map(romanKey));
const MUST = new Set(['hoga', 'hogi', 'padega', 'padegi', 'chahiye', 'chahie', 'chaiye', 'padta', 'padhega'].map(romanKey));
const PROGRESS = new Set(['raha', 'rahi', 'rahe'].map(romanKey));
const CAN = new Set(['sakta', 'sakte', 'sakti', 'sakoge', 'paoge'].map(romanKey));
const NOT = new Set(['mat', 'nahin', 'nahi', 'nai'].map(romanKey));

const dict = (o: Record<string, string>) => {
  const m = new Map<string, string>();
  for (const [en, words] of Object.entries(o)) for (const w of words.split(' ')) m.set(romanKey(w), en);
  return m;
};

const TIME = dict({
  tomorrow: 'kal', today: 'aaj', 'the day after tomorrow': 'parson parso', now: 'abhi', Monday: 'somvaar somwar', Tuesday: 'mangalvaar mangalwar mangal', Wednesday: 'budhvaar budhwar',
  Thursday: 'guruvaar guruwar brihaspativaar tharsare', Friday: 'shukravaar shukrawar shukravar', Saturday: 'shanivaar shaniwar', Sunday: 'ravivaar raviwar itvaar',
  'this evening': 'shaam sham', 'in the morning': 'subah', tonight: 'raat', 'in the afternoon': 'dopahar',
});
const EN_TIME = new Set(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'today', 'tomorrow', 'tonight', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'eod', 'evening', 'morning', 'afternoon', 'noon', 'weekend']);
const DAYS = new Set(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);

const WORDS = dict({
  new: 'naya nayi naye nai', old: 'purana purani purane', all: 'sab saare saari sabhi', good: 'achchha achchhi achha accha', big: 'bada badi bade', small: 'chhota chhoti chhote', 'a little': 'thoda thodi', 'a lot of': 'bahut',
  first: 'pehla pehli pahla pahli', second: 'doosra doosri dusra dusri', next: 'agla agli agle', last: 'pichhla pichhle pichhli', this: 'yah yeh ye is iss isko', that: 'vah voh vo wo us uss usko', these: 'in inn inko',
  office: 'daftar daphtar', shop: 'dukaan dukan', home: 'ghar', milk: 'doodh dudh', vegetables: 'sabzi sabji sabziyan', food: 'khaana khana', water: 'paani pani', medicine: 'dawai davai dava', money: 'paisa paise', rent: 'kiraya', electricity: 'bijli',
  work: 'kaam kam', people: 'log logon', friend: 'dost', book: 'kitaab kitab', key: 'chaabi chabi', car: 'gaadi gadi', week: 'hafta hafte', month: 'mahina mahine', year: 'saal', day: 'din', time: 'samay vaqt', hour: 'ghanta ghante',
  customer: 'graahak grahak', letter: 'chitthi chithi', answer: 'javaab jawab', question: 'savaal sawal', name: 'naam', picture: 'tasveer', price: 'daam keemat', list: 'soochi', information: 'jaankaari jankari', preparation: 'taiyaari taiyari', decision: 'faisla phaisla',
  something: 'kuchh kuch', everyone: 'sabko sablog', one: 'ek', two: 'do_', three: 'teen tin', four: 'chaar char', five: 'paanch panch', ten: 'das', documents: 'kaagaz kagaz', school: 'skool', number: 'nambar',
});
const PRONOUN_OBJ = dict({ me: 'mujhe mujhko mereko', us: 'hamen hame humein hamein humko hamko', them: 'unhen unhe unko inhen inko', him: 'usko use isko ise', you: 'tumhen tumhe tumko aapko' });
const PRONOUN_SUBJ = dict({ I: 'main maine', we: 'ham hum hamne humne', you: 'tum tumne aap aapne tu', they: 'unhonne inhonne ve' });
const POSS = dict({ my: 'mera meri mere', our: 'hamara hamari hamare humara humari humare', your: 'tumhara tumhari tumhare aapka aapki aapke', their: 'uska uski uske unka unki unke iska iski iske' });
/** Hindi word before "kar" (or "ho") → the English verb the pair means. */
const WITH_KAR = dict({ prepare: 'taiyaar taiyar tayar', close: 'band bandh', start: 'shuru shuroo', finish: 'khatam khatm poora pura', fix: 'theek thik sahi', confirm: 'pakka', submit: 'jama', clean: 'saaf saaph', 'talk': 'baat', decide: 'faisla phaisla tay', wait: 'intezaar intzar', collect: 'ikattha', 'try': 'koshish', pay: 'bhugtaan', arrange: 'intezaam', use: 'istemaal upyog', help: 'madad', delete: 'delete dilit', check: 'jaanch chek', 'remember': 'yaad' });
const PARTICLES = new Set(['lekar', 'to', 'hi', 'bhi', 'na', 'ji', 'yaar', 'bhai', 'arre', 'haan', 'acha', 'achchha', 'theek', 'thik', 'matlab', 'bas', 'zara', 'jara', 'ab', 'kya', 'ne', 'phir', 'fir', 'jaldi', 'vaise'].map(romanKey));
const LINK = dict({ and: 'aur or and', but: 'lekin par_ magar but', because: 'kyonki kyunki', so: 'isliye so', then: 'phir fir then' });
const LET_IT = new Set(['ki', 'that']);

/** Words that prove a line is Hindi or Hinglish. None is an English word Whisper is likely to write. */
const MARKERS = new Set(
  ('hai hain ko karo karna karni karne kar karke karega karegi karenge karunga karungi kijiye mein ka ki ke aur nahin nahi kya mera meri mere hamara hamari hum ham humne hamne maine mujhe tum aap yah yeh voh vah vo tak bhej bhejo bhejna dena lena diya liya ' +
    'gaya gayi raha rahi rahe tha thi hoga hogi chahiye kal aaj abhi bolo batao bata dekho dekh banao bana lekin kyonki saath liye baad pehle pahle sab kuchh kuch bahut achchha accha theek thik shaam subah agle naya nayi purana hua hui apna apne apni unko usko isko unhonne kiya kiye').split(' ').map(romanKey),
);

/** One of these is enough: no English transcript contains them. */
const STRONG = new Set('hai hain karo karna karni karen karke karega karegi karenge nahin bhi mein aur matlab yahaan vahaan usko mujhe hamen humne unhonne lekin chahiye raha rahi rahe jaengi jaenge jaega ho_ga adhik'.split(' ').map(romanKey));
/** Frequent Hindi words the converter has no rule for. A sentence with one is left to Whisper. */
const UNHANDLED = new Set(
  ('pasand jaise jaisa jaisi agar jo jinki jinka jiska jiski jise jab tab yahaan vahaan kahaan kaise kitna kitne kitni kaun kyon lagta lagti lagte koi har hamesha kabhi sirf keval taaki varna balki doosre khushi kahaani raaz gupha dosti baar zyada jyada adhik ' +
    'kaafi kaaphi bilkul lagbhag khaas tarah tarike ware vaala vaali vaale wala wali wale ladka ladki bachche behen maan pitaaji zindagi duniya desh gaon shahar rahna rahte rahta khelna khel rahkar kahaa kaha kahte dono saamne neeche oopar upar bich beech andar baahar bahar anumti prakaar dvaara dwara tatha evan yaani').split(' ').map(romanKey),
);

const tokens = (s: string) => s.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’&./-]*[\p{L}\p{M}\p{N}]|[\p{L}\p{N}]|,/gu) ?? [];

/** Share of words that are Hindi function words or verbs, 0..1. English text scores 0 or close to it. */
export function hindiShare(text: string): number {
  if (/[\u0900-\u097f]/.test(text)) return 1;
  const t = tokens(text).filter((w) => w !== ',');
  if (t.length === 0) return 0;
  return t.filter((w) => MARKERS.has(romanKey(w))).length / t.length;
}

/** True when text is Hindi or Hinglish rather than English. One stray hit in a long English line does not count. */
export function isHinglish(text: string): boolean {
  if (/[\u0900-\u097f]/.test(text)) return true;
  const n = tokens(text).filter((w) => w !== ',').length;
  if (tokens(text).some((w) => !/^(?:main|me|ho|the|so)$/i.test(w) && STRONG.has(romanKey(w)))) return true;
  const hits = Math.round(hindiShare(text) * n);
  return hits >= 2 || (hits === 1 && n <= 5);
}

/** App and product names that Whisper hears as ordinary words when a Hinglish line opens with them. */
export function repairNames(text: string): string {
  return text
    .replace(/\b(?:what(?:['’]s|s| is)? ?up|(?:v|w)h?aa?ts? ?(?:s|z)?h?aa?pp?|(?:v|w)haa?ts? app|va(?:h a|a)?r?[td]s app|vatsab|vatsap)\b(?=,? *(?:install|uninstall|update|open|download|delete|pe\b|par\b|karo|kar\b|group|message|msg|call|status|ko\b|ka\b|ki\b|mein\b))/gi, 'WhatsApp')
    .replace(/\bfl(?:y|igh)(?: it)?(?= k[aie] ticket)/gi, 'flight')
    .replace(/\bmeting\b/gi, (m) => (m[0] === 'M' ? 'Meeting' : 'meeting'))
    // "karod" (ten million) after anything but a number is a misheard "karo".
    .replace(/(?<!\d |ek |do |teen |das |sau )\bkarod\b/gi, 'karo')
    .replace(/\blog ?in\b(?= (?:page|screen|bug|button|flow|issue|form|karo|kar|ka|ki|mein))/gi, 'login')
    .replace(/\bbag(?= (?:fix|report|solve|ko|theek|thik))/gi, 'bug');
}

const isName = (w: string) => /^\p{Lu}/u.test(w);

/** Romanised Hindi this module does not know: only spellings English hardly uses count against confidence. */
const looksHindi = (w: string) => (isName(w) ? /aa|ein$|enge$/ : /aa|[bdgj]h|kh|chh|ein$|on$(?<=[hyv]on)|iy|enge$|ung[ai]$|[aeiou]h[ae]$/).test(w) && !/ough|igh/i.test(w);

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Whisper capitalises the first word of every sentence. These are nouns there, not names. */
const COMMON = new Set(
  ('account accounts agenda api app backup bank bill brochure budget bug build calendar campaign card chart client clients code contract copy cost customer customers dashboard data database deadline demo deployment design doc docs document ' +
    'documents domain draft email error expense feature feedback file files finance flight folder form invoice invoices issue landing laptop launch legal letter link list log login logo mail marketing meeting message mockup new office old order page ' +
    'password payment phone photo plan policy poster ppt presentation press price printer product project proposal prototype queue quote release repo report reports review room sales sample schedule screen script security server sheet site slide slides ' +
    'software staging stock support survey system task team template test testing ticket tickets timeline tool training update user users vendor vendors version video website wifi').split(' '),
);
const deCap = (w: string) => (COMMON.has(w.toLowerCase()) ? w.toLowerCase() : w);

type Phrase = { words: string[]; time?: boolean };

/** Article for an object: none before names, possessives, numbers, plurals and determiners. */
function withArticle(p: string[]): string {
  const first = p[0] ?? '';
  const last = p[p.length - 1] ?? '';
  if (!first) return '';
  if (/^(?:the|a|an|my|our|your|their|his|her|this|that|these|those|all|some|every|it|me|us|them|him|you|one|two|three|four|five|ten|next|last|something|everyone|\d.*)$/i.test(first) || isName(first)) return p.join(' ');
  if (/[^s]s$/i.test(last) || /['’]s$/.test(first) || ['milk', 'food', 'water', 'money', 'medicine'].includes(last)) return p.join(' ');
  return `the ${p.join(' ')}`;
}

type Clause = { text: string; known: number; total: number; ok: boolean; task: boolean };

const TO_VERBS = new Set(['send', 'give', 'forward', 'share', 'show', 'explain', 'assign', 'submit', 'transfer', 'deliver', 'mail', 'write', 'add']);
const MOVE_VERBS = new Set(['shift', 'move', 'postpone', 'reschedule', 'change', 'push', 'prepone']);
const NOUN_ONLY = new Set(['meeting', 'payment', 'work', 'presentation', 'demo', 'entry', 'recharge']);
const IRREGULAR_PAST: Record<string, string> = { send: 'sent', make: 'made', tell: 'told', write: 'wrote', give: 'gave', take: 'took', put: 'put', buy: 'bought', do: 'did', bring: 'brought', find: 'found', keep: 'kept', pay: 'paid', cut: 'cut', set: 'set', be: 'was', go: 'went', run: 'ran', meet: 'met' };
const pastOf = (v: string) => IRREGULAR_PAST[v] ?? LIGHT_PAST.get(v) ?? (/fer$/.test(v) ? `${v}red` : undefined) ?? (/e$/.test(v) ? `${v}d` : /[^aeiou]y$/.test(v) ? `${v.slice(0, -1)}ied` : /^[a-z]*[^aeiou][aeiou][bdgmnpt]$/.test(v) && v.length <= 4 ? `${v}${v.slice(-1)}ed` : `${v}ed`);
/** Words that already describe a state: "ready ho gaya" is "is ready", not "is readied". */
const STATES = new Set(['ready', 'final', 'done', 'live', 'down', 'late', 'pending', 'complete', 'off', 'on', 'over', 'free', 'busy', 'urgent', 'important', 'clear', 'delayed', 'next week', 'new', 'good']);
const PLATFORMS = new Set(['instagram', 'whatsapp', 'youtube', 'facebook', 'linkedin', 'twitter', 'slack', 'github', 'jira', 'notion', 'drive', 'trello', 'figma', 'gmail', 'telegram', 'zoom', 'email', 'teams']);
const NO_OBJECT = new Set(['go', 'come', 'talk', 'meet', 'wait', 'be', 'start', 'stay', 'login', 'join', 'reply', 'meeting', 'help', 'call', 'try', 'do']);
const ingOf = (v: string) => (/[^e]e$/.test(v) ? `${v.slice(0, -1)}ing` : `${v}ing`);

function timePhrase(p: string, moving: boolean, by: boolean): string {
  if (by) return `by ${p === 'this evening' ? 'this evening' : p.replace(/^in the /, '')}`;
  if (moving) return `to ${p.replace(/^in the /, '')}`;
  return DAYS.has(cap(p)) ? `on ${cap(p)}` : p;
}

/** One clause: phrases before the verb group, then the verb group. */
function buildClause(pre: string[], group: string[], question: boolean, inherit: string | null, follows = false): { text: string; subject: string | null; ok: boolean } {
  // ----- verb group -----
  let main: VerbHit | null = null;
  let last: VerbHit | null = null;
  let must = false, cop = false, pastCop = false, prog = false, can = false, neg = false;
  for (const w of group) {
    const k = romanKey(w);
    const hit = VERB_FORMS.get(k);
    if (NOT.has(k)) neg = true;
    else if (main && MUST.has(k)) must = true;
    else if (COPULA.has(k)) cop = true;
    else if (main && PAST_COPULA.has(k)) pastCop = true;
    else if (main && PROGRESS.has(k)) prog = true;
    else if (main && CAN.has(k)) can = true;
    else if (hit) {
      if (!main) main = hit;
      last = hit;
    }
  }
  // ----- phrases before the verb -----
  const args: { ko?: string[]; from?: string[]; time: { t: string; by: boolean; ko: boolean }[]; other: string[]; subj: string | null; bare: string[] } = { time: [], other: [], subj: null, bare: [] };
  let cur: Phrase = { words: [] };
  const flush = () => {
    const w = cur.words;
    cur = { words: [] };
    return w;
  };
  let subjPron: string | null = null;
  let objPron: string | null = null;
  for (let i = 0; i < pre.length; i++) {
    const w = pre[i];
    const lw = w.toLowerCase();
    const k = lw === 'app' || lw === 'apps' ? '#app' : romanKey(w);
    const k2 = i + 1 < pre.length ? romanKey(pre[i + 1]) : '';
    if (NOT.has(k)) neg = true;
    else if (lw === 'ko') {
      const p = flush();
      const t = args.time[args.time.length - 1];
      if (p.length) args.ko = args.ko ? [...args.ko, 'and', ...p] : p;
      else if (t) t.ko = true;
    } else if (lw === 'tak' || lw === 'tk') {
      const p = flush();
      const t = args.time[args.time.length - 1];
      if (p.length) args.time.push({ t: p.join(' '), by: true, ko: false });
      else if (t) t.by = true;
    } else if ((lw === 'ke' || lw === 'se') && ['sath', 'lie', 'bad', 'pas', 'andar', 'upar', 'bare', 'pahle', 'pehle'].includes(k2)) {
      const p = withArticle(flush());
      const t = !p ? args.time.pop() : undefined;
      const np = p || t?.t || '';
      const prep = { sath: 'with', lie: 'for', bad: 'after', pas: 'to', andar: 'in', upar: 'on', bare: 'about', pahle: 'before', pehle: 'before' }[k2]!;
      if (np) args.other.push(`${prep} ${np}`);
      i += k2 === 'bare' && romanKey(pre[i + 2] ?? '') === romanKey('mein') ? 2 : 1;
    } else if (lw === 'se') {
      const p = flush();
      if (p.length) args.from = p;
    } else if (lw === 'mein' || lw === 'me' || lw === 'mai') {
      const p = withArticle(flush());
      if (p) args.other.push(`in ${p}`);
    } else if (lw === 'par' || lw === 'pe' || lw === 'pr') {
      let w2 = flush();
      // "photos Instagram par": the platform is the place, what comes before it is the object.
      if (w2.length > 1 && PLATFORMS.has(w2[w2.length - 1].toLowerCase())) { args.bare.push(...w2.slice(0, -1)); w2 = w2.slice(-1); }
      const p = withArticle(w2);
      if (p) args.other.push(`on ${p}`);
    } else if (lw === 'ne') {
      const p = flush();
      if (p.length) args.subj = p.join(' ');
    } else if (lw === 'ka' || lw === 'ki' || lw === 'ke') {
      // "login page ka bug" → "login page bug", "Ravi ka report" → "Ravi's report".
      const w2 = cur.words;
      if (w2.length === 1 && isName(w2[0]) && !/^(?:WhatsApp|[A-Z]{2,})$/.test(w2[0])) cur.words = [`${w2[0]}'s`];
      else if (!w2.length && args.time.length) cur.words = [`${args.time.pop()!.t}'s`];
    } else if (TIME.has(k) || EN_TIME.has(lw)) {
      const t = TIME.get(k) ?? (/^(?:evening|morning|afternoon)$/.test(lw) ? `this ${lw}` : cap(lw) === cap(lw) && ['today', 'tomorrow', 'tonight'].includes(lw) ? lw : cap(lw));
      const prevT = args.time[args.time.length - 1];
      const nextMod = /^(?:next|last)$/.test(cur.words[cur.words.length - 1] ?? '') ? `${cur.words.pop()} ` : '';
      if (cur.words.length) {
        args.bare.push(...flush());
      }
      // "aaj shaam" / "kal subah": one time phrase.
      if (prevT && !prevT.by && !prevT.ko && /evening|morning|afternoon|night/.test(t)) prevT.t = prevT.t === 'today' ? t : `${prevT.t} ${t.replace(/^(?:this|in the) /, '').replace('tonight', 'night')}`;
      else args.time.push({ t: nextMod + t, by: false, ko: false });
    } else if (PRONOUN_SUBJ.has(k) && !(lw === 'main' && cur.words.length)) subjPron = PRONOUN_SUBJ.get(k)!;
    else if (PRONOUN_OBJ.has(k) && lw !== 'use' && lw !== 'us') objPron = PRONOUN_OBJ.get(k)!;
    else if (POSS.has(k)) cur.words.push(POSS.get(k)!);
    else if (PARTICLES.has(k) && !(WITH_KAR.has(k) && i === pre.length - 1)) continue;
    else if (/^(?:the|a|an)$/i.test(w)) continue;
    else if (WITH_KAR.has(k) && i === pre.length - 1) cur.words.push(WITH_KAR.get(k)!);
    else if (/^(?:hafte|hafta|week|mahine|month)$/.test(lw) && /^(?:next|last|this)$/.test(cur.words[cur.words.length - 1] ?? '')) {
      const mod = cur.words.pop()!;
      if (cur.words.length) args.bare.push(...flush());
      args.time.push({ t: `${mod} ${WORDS.get(k) ?? lw}`, by: false, ko: false });
    } else if (LINK.get(k) === 'and') cur.words.push('and');
    else cur.words.push(WORDS.get(k) && !(isName(w) && i > 0) ? WORDS.get(k)! : deCap(w));
  }
  let bare = [...args.bare, ...flush()];
  // The first word of a sentence is capitalised by Whisper, not because it is a name.
  const form: Form = last?.form ?? 'stem';
  let verb = main?.en ?? '';
  if (main?.light && bare.length) {
    const v = bare[bare.length - 1];
    if (!isName(v) || bare.length === 1 || /^[A-Z][a-z]+$/.test(v)) {
      bare = bare.slice(0, -1);
      verb = v.toLowerCase() === 'phone' ? 'call' : NOUN_ONLY.has(v.toLowerCase()) ? (v.toLowerCase() === 'payment' ? 'make the payment' : `do the ${v.toLowerCase()}`) : v.toLowerCase();
    }
  }
  const become = main?.aux === 'ho';
  const moving = MOVE_VERBS.has(verb);
  // "Priya demo taiyar karegi": a leading name is the subject of a finite verb.
  let subject = subjPron ?? args.subj;
  const finite = form === 'fut' || form === 'subj' || form === 'past' || form === 'hab' || prog || can;
  const obliged = must || (form === 'inf' && cop);
  if (!subject && finite && !become && bare.length >= (main?.light || bare.length > 1 ? 1 : 2) && isName(bare[0]) && !/^[A-Z]{2,}$/.test(bare[0])) subject = bare.shift()!;
  let ko = args.ko;
  if (obliged && !subject) {
    if (objPron === 'me') { subject = 'I'; objPron = null; }
    else if (objPron === 'us') { subject = 'we'; objPron = null; }
    else if (objPron) { subject = objPron === 'you' ? 'you' : 'they'; objPron = null; }
    else if (ko && bare.length && !TO_VERBS.has(verb)) { subject = ko.join(' '); ko = undefined; }
  }
  if (subject === 'you' && (form === 'imp' || form === 'conj')) subject = null;
  if (!subject) subject = inherit;
  if (!subject) subject = last?.person ?? (obliged ? 'we' : null);

  const parts: string[] = [];
  if (become) {
    // "budget approve ho gaya hai" → "the budget is approved"; "meeting kal hogi" → "the meeting will be tomorrow".
    const pred = bare.length > 1 || (bare.length === 1 && subject) ? bare.pop()! : '';
    const what = withArticle(bare) || subject || 'it';
    const p = !pred ? '' : STATES.has(pred.toLowerCase()) ? pred.toLowerCase() : form === 'past' || [...WITH_KAR.values()].includes(pred) ? pastOf(pred.toLowerCase()) : pred;
    parts.push(what, form === 'fut' ? 'will be' : form === 'inf' ? 'needs to be' : 'is', neg ? 'not' : '', p);
  } else {
    if (ko && !bare.length && !TO_VERBS.has(verb)) { bare = ko; ko = undefined; }
    else if (ko && !bare.length && follows) bare = ['it'];
    else if (ko && !bare.length && !objPron && !(ko.length === 1 && isName(ko[0]))) { bare = ko; ko = undefined; }
    let obj = withArticle(bare);
    if (objPron && !obj && !TO_VERBS.has(verb)) { obj = objPron; objPron = null; }
    if (verb === 'talk' && args.from) { args.other.unshift(`to ${withArticle(args.from)}`); args.from = undefined; }
    // "kiraya transfer kar diya hai" names no one: the rent is transferred.
    if (form === 'past' && !subject && obj) return { text: [obj, 'is', neg ? 'not' : '', pastOf(verb), ...args.other].filter(Boolean).join(' '), subject: null, ok: true };
    if (follows && !obj && !ko && !objPron && !NO_OBJECT.has(verb)) obj = 'it';
    if (verb.startsWith('ask') && args.from) { verb = 'ask'; obj = withArticle(args.from) + (obj ? ` for ${obj}` : ''); args.from = undefined; }
    const subj = subject ?? '';
    const third = subj && !/^(?:I|we|you|they)$/.test(subj);
    let vp: string;
    if (obliged) vp = `${neg ? (third ? 'does not need' : 'do not need') : third ? 'needs' : 'need'} to ${verb}`;
    else if (can) vp = `${neg ? 'cannot' : 'can'} ${verb}`;
    else if (prog) vp = `${third ? 'is' : subj === 'I' ? 'am' : 'are'} ${neg ? 'not ' : ''}${ingOf(verb)}`;
    else if (form === 'fut') vp = `will ${neg ? 'not ' : ''}${verb}`;
    else if (form === 'past') vp = neg ? `did not ${verb}` : pastOf(verb);
    else if (form === 'hab') vp = third ? `${verb}s` : verb;
    else if (subj && form !== 'subj') vp = verb;
    else if (form === 'subj' && subj) vp = `should ${verb}`;
    else vp = `${neg ? 'do not ' : ''}${verb}`;
    if (question && can && subj) parts.push('can', subj, verb);
    else parts.push(subj, vp);
    parts.push(obj);
    if (ko) parts.push(TO_VERBS.has(verb) || obj ? `to ${withArticle(ko)}` : withArticle(ko));
    if (objPron) parts.push(TO_VERBS.has(verb) || obj ? `to ${objPron}` : objPron);
    if (args.from) parts.push(`from ${withArticle(args.from)}`);
  }
  parts.push(...args.other);
  for (const t of args.time) parts.push(timePhrase(t.t, moving && t.ko, t.by));
  if (pastCop && !main) parts.push('');
  // Descriptions ("mountains bahut hain") are not worth guessing at: the engine only needs requests, plans, results and decisions.
  const state = parts[3]?.toLowerCase() ?? '';
  const described = become && form === 'stem' && (state ? !STATES.has(state) || /\ba lot of\b/.test(parts[0]) : args.time.length === 0);
  const ok = !group.length || (!!main && form !== 'hab' && !described && (become || verb !== 'do' || bare.length > 0));
  return { text: parts.filter(Boolean).join(' '), subject, ok };
}

const isVerbToken = (w: string, next: string | undefined, prev?: string): boolean => {
  const k = romanKey(w);
  const hit = VERB_FORMS.get(k);
  if (!hit) return false;
  const lw = w.toLowerCase();
  // Words that are also English, or Hindi nouns and postpositions: only verbs in verb position.
  if (/^li[ey]+$/.test(lw) && prev?.toLowerCase() === 'ke') return false;
  if (['a', 'la', 'le', 'de', 'ho', 'ja', 'do', 'lo', 'sun', 'mil', 'read', 'li', 'di', 'jane', 'laga', 'bola', 'line', 'dale', 'mile', 'ane', 'band', 'bhar', 'like', 'made', 'nine', 'done', 'none', 'bane', 'lie', 'lane', 'late', 'date', 'hole', 'hone', 'june', 'pure', 'bar', 'side'].includes(lw)) {
    if (['made', 'nine', 'done', 'none', 'line', 'date', 'late', 'lane', 'june', 'like', 'side', 'bar', 'band'].includes(lw)) return false;
    if (['do', 'lo', 'le', 'de', 'ho', 'ja', 'la', 'li', 'di'].includes(lw)) return next === undefined || next === ',' || LINK.has(romanKey(next)) || VERB_FORMS.has(romanKey(next)) || COPULA.has(romanKey(next)) || MUST.has(romanKey(next)) || PROGRESS.has(romanKey(next));
    return next === undefined || VERB_FORMS.has(romanKey(next));
  }
  return true;
};

const isTail = (w: string) => {
  const k = romanKey(w);
  const hit = VERB_FORMS.get(k);
  return COPULA.has(k) || PAST_COPULA.has(k) || MUST.has(k) || PROGRESS.has(k) || CAN.has(k) || NOT.has(k) || (!!hit && (VECTORS.has(hit.aux ?? '') || hit.light === true)) || k === 'ke' || k === 'kar';
};

function convertSentence(sentence: string): Clause {
  const question = /\?\s*$/.test(sentence);
  const all = tokens(sentence);
  const words = all.filter((w) => w !== ',');
  let known = 0;
  for (const w of words) {
    const k = romanKey(w);
    if (UNHANDLED.has(k) && !COMMON.has(w.toLowerCase())) continue;
    if (VERB_FORMS.has(k) || WORDS.has(k) || TIME.has(k) || PRONOUN_OBJ.has(k) || PRONOUN_SUBJ.has(k) || POSS.has(k) || PARTICLES.has(k) || WITH_KAR.has(k) || LINK.has(k) || MARKERS.has(k) || !looksHindi(w)) known++;
  }
  const out: string[] = [];
  let pre: string[] = [];
  let inherit: string | null = null;
  let verbs = 0;
  let ok = true;
  let task = false;
  let i = 0;
  while (i < all.length) {
    const w = all[i];
    if (w === ',') {
      i++;
      continue;
    }
    if (isVerbToken(w, all[i + 1], all[i - 1])) {
      const group = [w];
      let conj = VERB_FORMS.get(romanKey(w))!.form === 'conj';
      i++;
      while (i < all.length && all[i] !== ',' && (isTail(all[i]) || (all[i].toLowerCase() === 'ho' && CAN.has(romanKey(group[group.length - 1]))))) {
        const lw = all[i].toLowerCase();
        if (lw === 'ho' && CAN.has(romanKey(group[group.length - 1]))) { i++; continue; }
        // "bhej ke", "check kar ke": first of two linked actions.
        if (lw === 'ke') { conj = true; i++; break; }
        group.push(all[i]);
        if (VERB_FORMS.get(romanKey(all[i]))?.form === 'conj') { conj = true; i++; break; }
        i++;
      }
      // "bolo ki …" / "decide kiya ki …"
      const complement = LET_IT.has(all[i]?.toLowerCase() ?? '');
      if (complement) i++;
      const c = buildClause(pre, group, question, inherit, verbs > 0);
      ok &&= c.ok;
      task ||= group.some((g) => ['imp', 'inf', 'fut', 'subj'].includes(VERB_FORMS.get(romanKey(g))?.form ?? ''));
      pre = [];
      verbs++;
      if (complement && /^(?:(?:we|I|they) )?(?:decided|told|tell)\b/i.test(c.text) && i < all.length) {
        const rest = convertSentence(all.slice(i).join(' '));
        ok &&= rest.ok || rest.known === rest.total;
        const body = rest.text.replace(/[.?!]$/, '');
        const tell = /^tell\b/i.test(c.text);
        // The engine reads "We decided the launch …" as a decision; "decided that" less reliably.
        out.push(tell && !SUBJECT_START.test(body) ? `${c.text} to ${body}` : tell ? `${c.text} that ${body}` : `${c.text} ${body}`);
        i = all.length;
        break;
      }
      out.push(c.text);
      if (conj) out.push('and');
      inherit = conj ? c.subject : null;
      const link = all[i] === ',' ? all[i + 1] : all[i];
      const l = link ? LINK.get(romanKey(link)) : undefined;
      if (l && i < all.length) {
        i += all[i] === ',' ? 2 : 1;
        out.push(conj ? '' : l === 'and' ? '. ' : `. ${l === 'then' ? 'Then' : ''}`);
      } else if (!conj && i < all.length) out.push('. ');
      continue;
    }
    if (COPULA.has(romanKey(w)) || PAST_COPULA.has(romanKey(w)) && w.toLowerCase() !== 'the') {
      // "yah zaroori hai", "meeting kal hai"
      const c = buildClause(pre, ['ho'], question, null);
      ok &&= c.ok;
      out.push(c.text.replace(/ (\w+)$/, (m) => m));
      pre = [];
      verbs++;
      i++;
      if (i < all.length) out.push('. ');
      continue;
    }
    pre.push(w);
    i++;
  }
  if (pre.length) {
    const rest = pre.filter((w) => !PARTICLES.has(romanKey(w))).map((w) => WORDS.get(romanKey(w)) ?? TIME.get(romanKey(w)) ?? POSS.get(romanKey(w)) ?? w);
    // Speech often trails the time or the audience after the verb: "report bhej do shukravar tak".
    const tail = pre.some((w) => /^(?:tak|ko|mein|par|pe|saath|liye)$/i.test(w) || TIME.has(romanKey(w)) || EN_TIME.has(w.toLowerCase()));
    if (tail && out.length) {
      const c = buildClause(pre, [], false, null).text.trim();
      while (out.length && /^\. $/.test(out[out.length - 1])) out.pop();
      out.push(c.replace(/^to (?=the team)/, 'with '));
    } else {
      while (out.length && /^\. $/.test(out[out.length - 1])) out.pop();
      out.push(...rest);
    }
  }
  const text = out.join(' ').replace(/\s+/g, ' ').replace(/ \./g, '.').replace(/(?:and|\.)\s*$/, '').trim();
  return { text, known, total: words.length, ok: ok && verbs > 0 && known === words.length, task };
}

const SUBJECT_START = /^(?:I|we|you|they|he|she|it|the|this|that|these|those|my|our|your|their|can|please|then)\b/i;

export type Conversion = {
  /** English for every sentence the rules fully understood, plus the sentences that were English already. */
  text: string;
  /** True when a request or plan was heard that the rules could not put in English. */
  unsure: boolean;
};

/** Hinglish text to English, for the extraction engine. English sentences pass through untouched. */
export function hinglishToEnglish(input: string): Conversion {
  let unsure = false;
  const out: string[] = [];
  for (const raw of repairNames(input).split(/(?<=[.?!।])\s+/)) {
    const s = raw.trim();
    if (!s) continue;
    // A line cut off in the middle ends on a Hindi connecting word: "Budget approve ho".
    const cutOff = /\s(?:ho|ko|ka|ki|ke|ne|se|mein|aur|kar|tak)[.\s]*$/i.test(s);
    if (!cutOff && !isHinglish(s) && hindiShare(s) < 0.2 && !tokens(s).some((w) => looksHindi(w))) {
      out.push(s);
      continue;
    }
    const question = /\?\s*$/.test(s);
    const c = convertSentence(s.replace(/[.?!।]+$/, question ? '?' : '').replace(/\b(?:please|pleez|pliz|plz)\b/gi, ' '));
    if (!c.ok) {
      unsure ||= c.task;
      continue;
    }
    const sentences = c.text
      .split(/\.\s+/)
      .filter(Boolean)
      // A request reads as one: "Please install WhatsApp."
      .map((x) => cap(!question && !SUBJECT_START.test(x.trim()) && !isName(x.trim()) ? `please ${x.trim()}` : x.trim()));
    if (sentences.length) out.push(`${sentences.join('. ')}${question ? '?' : '.'}`);
  }
  return { text: out.join(' '), unsure };
}
