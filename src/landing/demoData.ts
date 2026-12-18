// Shared static data for the landing demos. Dates are relative to today so the copy never looks stale.
import { todayIso } from '../engine/dates.ts';

export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(y, m - 1, d + n);
  const p = (v: number) => String(v).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
}

/** Days until the next Friday (1..7). */
export function nextFriday(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dow = new Date(y, m - 1, d).getDay();
  return addDays(iso, ((5 - dow + 7) % 7) || 7);
}

export const TODAY = todayIso();

/** The design review used by the how-it-works story (same lines as the old hero demo). */
export const STORY_LINES = [
  { who: 'Priya', text: 'We agreed to ship the new onboarding in January.' },
  { who: 'Priya', text: 'I will send the pricing deck to Acorn by Friday.' },
  { who: 'Tomas', text: 'I can fix the CSV import crash tomorrow, it is blocking two customers.' },
  { who: 'Marco', text: 'Someone should probably look at the pricing page copy.' },
] as const;
