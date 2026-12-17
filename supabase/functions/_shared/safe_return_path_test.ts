import { safeReturnPath } from '../../../lib/safe-return-path.ts';

function same(actual: unknown, expected: unknown, label: string) {
  if (actual !== expected) throw new Error(`${label}: got ${actual}, expected ${expected}`);
}

Deno.test('keeps paths on this site', () => {
  for (const p of ['/invite/abc123', '/dashboard?tab=1', '/a/b#c', '/login?next=https://evil.example']) {
    same(safeReturnPath(p), p, p);
  }
});

Deno.test('refuses anything that leaves the site', () => {
  const bad = [
    null, undefined, '', 'invite/abc', 'https://evil.example', '//evil.example', '/\\evil.example',
    '\\\\evil.example', '/\t/evil.example', '/\n/evil.example', '/.//evil.example', '/x/..//evil.example',
    'javascript:alert(1)', ' //evil.example',
  ];
  for (const p of bad) same(safeReturnPath(p), null, JSON.stringify(p));
});
