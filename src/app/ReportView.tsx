// Printable meeting report: shown as a sheet of paper over the workspace, then printed or saved as a
// PDF by the browser itself, so nothing is uploaded and every script (Hindi included) prints right.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from '@phosphor-icons/react';
import { Button } from '../components/ui/Button.tsx';
import { IconButton } from '../components/ui/IconButton.tsx';
import { reportDate, reportFileName, type Report } from '../lib/report.ts';
import './report.css';

type Props = { report: Report; teamName: string; createdAt: string; onClose(): void };

const PRIORITY = { high: 'High', medium: 'Medium', low: 'Low' } as const;

export default function ReportView({ report: r, teamName, createdAt, onClose }: Props) {
  const print = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  const [today] = useState(() => reportDate(new Date()));
  useEffect(() => {
    close.current = onClose;
  });

  // The page behind is inert while the report is open; its shortcuts are held back too.
  useEffect(() => {
    const root = document.getElementById('root');
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root?.setAttribute('inert', '');
    print.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') close.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      root?.removeAttribute('inert');
      if (back?.isConnected) back.focus();
    };
  }, []);

  // Browsers name the PDF after the page title.
  useEffect(() => {
    const before = document.title;
    document.title = reportFileName(r, createdAt);
    return () => {
      document.title = before;
    };
  }, [r, createdAt]);

  const heading = r.spoken ? 'Full transcript' : 'Meeting notes';
  return createPortal(
    <div className="report" role="dialog" aria-modal="true" aria-labelledby="report-title">
      <div className="report-bar">
        <IconButton label="Close report" onClick={onClose} className="max-md:size-11">
          <X size={18} aria-hidden />
        </IconButton>
        <Button ref={print} variant="accent" icon={<Printer size={16} aria-hidden />} onClick={() => window.print()}>
          Save as PDF or print
        </Button>
      </div>

      <article className="report-paper">
        <header>
          <p className="report-letterhead">
            <span>{teamName}</span>
            <span>Meeting report</span>
          </p>
          <h1 id="report-title" dir="auto">{r.title}</h1>
          <dl className="report-facts">
            <div>
              <dt>Date</dt>
              <dd>{r.date}</dd>
            </div>
            {r.participants.length > 0 && (
              <div>
                <dt>Participants</dt>
                <dd>{r.participants.join(', ')}</dd>
              </div>
            )}
          </dl>
        </header>

        {r.summary.length > 0 && (
          <section>
            <h2>Summary</h2>
            <ul className="report-list">
              {r.summary.map((l, i) => (
                <li key={i} dir="auto">
                  {l.speaker && <strong>{l.speaker}: </strong>}
                  {l.text}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h2>Decisions</h2>
          {r.decisions.length === 0 ? (
            <p className="report-none">No decisions were recorded.</p>
          ) : (
            <ol className="report-list">
              {r.decisions.map((d, i) => (
                <li key={i} dir="auto">{d}</li>
              ))}
            </ol>
          )}
        </section>

        <section>
          <h2>Action items</h2>
          {r.tasks.length === 0 ? (
            <p className="report-none">No action items were recorded.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th scope="col">Task</th>
                  <th scope="col">Owner</th>
                  <th scope="col">Due</th>
                  <th scope="col">Priority</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {r.tasks.map((t, i) => (
                  <tr key={i}>
                    <td dir="auto">{t.title}</td>
                    <td data-label="Owner">{t.owner ?? 'Not assigned'}</td>
                    <td data-label="Due">{t.due ?? 'No date'}</td>
                    <td data-label="Priority">{PRIORITY[t.priority]}</td>
                    <td data-label="Status">{t.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {r.questions.length > 0 && (
          <section>
            <h2>Open questions</h2>
            <ul className="report-list">
              {r.questions.map((q, i) => (
                <li key={i} dir="auto">{q}</li>
              ))}
            </ul>
          </section>
        )}

        <p className="report-made">
          Prepared with Deskmind on {today}. The summary, decisions and action items were found automatically, so check them against the {r.spoken ? 'transcript' : 'notes'}.
        </p>

        {r.transcript.length > 0 && (
          <section className="report-transcript">
            <h2>{heading}</h2>
            {r.transcript.map((part, i) => (
              <div key={i}>
                {part.heading && <h3>{part.heading}</h3>}
                {part.lines.map((l, j) =>
                  l.speaker || l.time ? (
                    <div key={j} className="report-line">
                      <p>
                        {l.speaker && <strong>{l.speaker}</strong>}
                        {l.time && <span>{l.time}</span>}
                      </p>
                      <p dir="auto">{l.text}</p>
                    </div>
                  ) : (
                    <p key={j} dir="auto">{l.text}</p>
                  ),
                )}
              </div>
            ))}
          </section>
        )}
      </article>
    </div>,
    document.body,
  );
}
