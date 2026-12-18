// Shared row loading for train.ts and eval.ts so both featurize rows identically.
import { readFileSync } from 'node:fs';
import type { Row } from '../gen-data.ts';
import { prepareInput, type FeatureInput } from '../../src/engine/features.ts';

export type { Row };

export const TRAIN_MEETING_DATE = '2026-12-16';

export function readJsonl(path: string): Row[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row);
}

export function buildRoster(rows: readonly Row[]): string[] {
  const s = new Set<string>();
  for (const r of rows) {
    if (r.speaker && r.speaker.trim()) s.add(r.speaker.trim());
    if (r.owner && r.owner.trim()) s.add(r.owner.trim());
  }
  return [...s].sort();
}

export function rowInput(row: Row, roster: readonly string[]): FeatureInput {
  return prepareInput(row.text, {
    speaker: row.speaker ?? null,
    prev: row.prev ?? null,
    roster,
    meetingDate: TRAIN_MEETING_DATE,
  });
}
