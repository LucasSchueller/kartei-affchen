import { readFileSync } from 'node:fs';
import { MONKEY_HEAD } from '@kartei/ui';
import { describe, expect, it } from 'vitest';

describe('app icon', () => {
  it('shows the current monkey of the app (else run scripts/make-icons.mjs)', () => {
    expect(MONKEY_HEAD.art).toMatch(/^<g .*<\/g>$/);
    expect(readFileSync('public/favicon.svg', 'utf8')).toContain(MONKEY_HEAD.art);
  });
});
