// Languages on the homepage: what someone said, the English task it became, and the choice of
// transcript language. The lines are fixed examples of what the app does with these sentences.
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { Segmented } from '../components/ui/Segmented.tsx';
import type { TranscriptView } from '../lib/transcriptView.ts';

const reveal = {
  initial: { opacity: 0, transform: 'translateY(16px)' },
  whileInView: { opacity: 1, transform: 'translateY(0px)' },
  viewport: { once: true, amount: 0.2 },
  transition: { duration: 0.6, ease: [0.23, 1, 0.32, 1] as const },
};

const EXAMPLES = {
  spanish: { name: 'Spanish', lang: 'es', said: 'Marta va a enviar la propuesta al cliente el lunes.', english: 'Marta will send the proposal to the client on Monday.', task: 'Send the proposal to the client', who: 'Marta', due: 'Monday' },
  hinglish: { name: 'Hinglish', lang: 'hi-Latn', said: 'Rohan kal tak client ko invoice bhej dega.', english: 'Rohan will send the invoice to the client by tomorrow.', task: 'Send the invoice to the client', who: 'Rohan', due: 'Tomorrow' },
  french: { name: 'French', lang: 'fr', said: 'Marco doit réserver la salle avant vendredi.', english: 'Marco must reserve the room before Friday.', task: 'Reserve the room', who: 'Marco', due: 'Friday' },
} as const;
type Example = keyof typeof EXAMPLES;

export function LanguagesSection() {
  const [example, setExample] = useState<Example>('spanish');
  const [view, setView] = useState<TranscriptView>('spoken');
  const e = EXAMPLES[example];
  return (
    <section id="languages" aria-labelledby="languages-title" className="mx-auto max-w-7xl px-4 py-24 md:px-8 md:py-32">
      <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <motion.div {...reveal}>
          <h2 id="languages-title" className="max-w-[14ch] text-balance text-4xl font-semibold leading-[1.05] tracking-[-0.03em] md:text-5xl">
            Speak your own language.
          </h2>
          <p className="mt-5 max-w-[42ch] text-[17px] leading-7 text-muted">
            Deskmind hears which language is spoken, even when it changes mid-meeting. Tasks come out in English. Read the transcript in the language people spoke, in English, or in both.
          </p>
          <p className="mt-5 max-w-[46ch] text-[14px] leading-6 text-muted">
            Checked on real recordings: English, Hindi, Hinglish, Spanish, Japanese and Chinese. It will try many more, and accuracy varies: Tamil, Bengali and Telugu are not reliable yet.
          </p>
        </motion.div>
        <motion.div {...reveal} className="min-w-0 rounded-3xl border border-line bg-surface p-5 shadow-popover md:p-8">
          <Segmented<Example>
            label="Example language"
            layoutId="landing-language"
            value={example}
            onChange={setExample}
            options={(Object.keys(EXAMPLES) as Example[]).map((value) => ({ value, label: EXAMPLES[value].name }))}
            className="w-full"
          />
          <div className="mt-8 min-h-[190px] md:min-h-[176px]" aria-live="polite">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`${example}-${view}`}
                initial={{ opacity: 0, transform: 'translateY(6px)' }}
                animate={{ opacity: 1, transform: 'translateY(0px)' }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                className="text-balance text-[22px] font-medium leading-[1.3] tracking-[-0.02em] md:text-[28px]"
              >
                {view !== 'english' && <p lang={e.lang}>{e.said}</p>}
                {view !== 'spoken' && <p className={view === 'both' ? 'mt-3 text-[17px] font-normal leading-7 tracking-normal text-muted' : ''}>{e.english}</p>}
              </motion.div>
            </AnimatePresence>
          </div>
          <p className="mb-2 text-[14px] leading-5 text-muted">Show the transcript in</p>
          <Segmented<TranscriptView>
            label="Show the transcript in"
            layoutId="landing-transcript-language"
            value={view}
            onChange={setView}
            options={[
              { value: 'spoken', label: e.name },
              { value: 'english', label: 'English' },
              { value: 'both', label: 'Both' },
            ]}
            className="w-full"
          />
          <div className="mt-8 border-t border-line pt-5">
            <p className="text-[14px] leading-5 text-muted">The task it wrote</p>
            <p className="mt-1.5 text-[17px] font-medium leading-6">{e.task}</p>
            <p className="mt-1 text-[14px] leading-5 text-muted">
              {e.who}, due <span className="text-accent-text">{e.due}</span>
            </p>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
