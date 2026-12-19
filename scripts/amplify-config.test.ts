import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// amplify.jsonc allows comments; strip whole-line ones before parsing.
const raw = readFileSync(join(import.meta.dirname, '..', 'amplify.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
const config = JSON.parse(raw) as { env: Record<string, { backend?: { auth?: { trustedOrigins?: string[] } } }> };

test('LO-02: deployed environments never inherit the localhost trusted origin', () => {
  for (const name of ['preview', 'production']) {
    const auth = config.env[name]?.backend?.auth;
    assert.ok(auth, `${name} has its own auth block`);
    assert.ok(!(auth.trustedOrigins ?? []).some((o) => o.includes('localhost')), name);
  }
});
