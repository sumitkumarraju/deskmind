// Team join codes (04-02, WS-02). The backend makes 10 uppercase hex characters
// (migrations/*_create_teams.sql); people may type them with spaces, dashes or lowercase.

/** Keeps only [0-9A-Za-z] and uppercases. */
export function normalizeJoinCode(raw: string): string {
  return raw.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
}

/** Exactly 10 hex characters after normalizing. */
export function isValidJoinCode(raw: string): boolean {
  return /^[0-9A-F]{10}$/.test(normalizeJoinCode(raw));
}

/** 'AB12CD34EF' -> 'AB12-CD34-EF' for display. */
export function formatJoinCode(code: string): string {
  const c = normalizeJoinCode(code);
  return c.match(/.{1,4}/g)?.join('-') ?? '';
}
