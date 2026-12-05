import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const srcDir = import.meta.dirname;

function componentFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return componentFiles(path);
    return entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx') ? [path] : [];
  });
}

describe('i18n', () => {
  it('has no hard-coded visible text in components', () => {
    const offenders: string[] = [];
    for (const file of componentFiles(srcDir)) {
      const source = readFileSync(file, 'utf8');
      // JSX text between tags that contains letters (expressions like {t('x')} are excluded).
      for (const match of source.matchAll(/(?<![=-])>([^<>{}=]*\p{L}[^<>{}=]*)</gu)) {
        const text = match[1]?.trim();
        if (text) offenders.push(`${file}: ${text}`);
      }
      // Visible attributes with literal strings.
      for (const match of source.matchAll(/\b(?:title|alt|placeholder|aria-label)="[^"]+"/g)) {
        offenders.push(`${file}: ${match[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
