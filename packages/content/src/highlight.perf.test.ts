import { describe, expect, it } from 'vitest';
import { stripHighlights } from './index.js';

describe('highlight scanning', () => {
  it('stays linear on hostile input', () => {
    const start = Date.now();
    stripHighlights(':rot['.repeat(50_000));
    stripHighlights('['.repeat(200_000));
    expect(Date.now() - start).toBeLessThan(2000);
  });
});
