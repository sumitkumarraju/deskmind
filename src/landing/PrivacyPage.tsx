import { PageHeader } from './PageHeader.tsx';
import { SiteFooter } from './SiteFooter.tsx';

const ACCOUNTS = import.meta.env.AMPLIFY_BACKEND_URL !== '';

const ROWS: { name: string; text: string }[] = [
  { name: 'Meeting sound', text: 'It stays in the memory of your browser tab until it has been turned into text. It is never uploaded and never saved.' },
  { name: 'Transcripts and notes', text: 'They are kept in this browser, on this device, even when you are signed in. Clearing the browser data for this site removes them.' },
  { name: 'Finding tasks and decisions', text: 'This runs in your browser. No meeting content goes to an AI company, because Deskmind does not use one.' },
  ...(ACCOUNTS
    ? [
        { name: 'Your account', text: 'Your name, your email address and a protected form of your password are stored on AWS, so you can sign in. We email you only to confirm the address or reset the password.' },
        {
          name: 'Team tasks and decisions',
          text: 'When you are signed in and in a team, the team name, member names, tasks, decisions and the titles of the notes they came from are stored on AWS. Only members of that team can read them.',
        },
      ]
    : []),
  { name: 'Speech models', text: 'The first recording downloads the speech models from this site. Your browser keeps them, so later recordings do not download them again.' },
  { name: 'Tracking', text: 'There are no ads, no analytics and no tracking cookies. The browser storage holds only your workspace, your settings and your sign-in.' },
];

export function PrivacyPage() {
  return (
    <div id="top" className="overflow-x-clip">
      <title>Privacy | Deskmind</title>
      <PageHeader />
      <main>
        <section className="sidebar-light">
          <div className="mx-auto max-w-7xl px-5 pb-16 pt-28 md:px-8 lg:pb-20 lg:pt-36">
            <h1 className="max-w-[15ch] text-balance text-[44px] font-semibold leading-[1.02] tracking-[-0.04em] md:text-[72px]">Your meeting stays with you.</h1>
            <p className="mt-6 max-w-[52ch] text-pretty text-[17px] leading-7 text-muted md:text-[19px] md:leading-8">What Deskmind keeps, where it keeps it, and what it never sees.</p>
          </div>
        </section>
        <section aria-label="What is kept and where" className="mx-auto max-w-7xl px-5 py-16 md:px-8 md:py-24">
          <dl className="flex flex-col divide-y divide-line">
            {ROWS.map((r) => (
              <div key={r.name} className="grid gap-1 py-6 first:pt-0 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-20">
                <dt className="text-[19px] font-medium leading-7 tracking-[-0.015em]">{r.name}</dt>
                <dd className="max-w-[60ch] text-[16px] leading-7 text-muted">{r.text}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-10 max-w-[60ch] text-[15px] leading-6 text-muted">
            The code is open, so anyone can check this. To ask a question or to have an account removed, open an issue on{' '}
            <a className="text-ink underline underline-offset-4" href="https://github.com/sumitkumarraju/deskmind/issues">
              GitHub
            </a>
            . Do not write private details there. Always tell people before you record them.
          </p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
