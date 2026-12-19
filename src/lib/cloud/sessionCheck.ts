// What the SDK's getSession() means for the device session (04 review MD-06, LO-05). Pure.

export type SessionVerdict = 'alive' | 'offline' | 'ended' | 'mismatch';

type SdkSession = {
  data: { session: { user: { id: string } } | null } | null;
  error: { status?: number } | null;
};

/**
 * alive: the SDK holds this account's session. mismatch: it holds someone else's (a leftover token):
 * never sync as either. ended: no session, or a 401/403 for a revoked or expired one. offline: any
 * other error (unreachable, 5xx, rate limit): keep working locally and let sync retry.
 */
export function sessionVerdict(accountUserId: string, r: SdkSession): SessionVerdict {
  const user = r.data?.session?.user;
  if (user) return user.id === accountUserId ? 'alive' : 'mismatch';
  if (!r.error || r.error.status === 401 || r.error.status === 403) return 'ended';
  return 'offline';
}
