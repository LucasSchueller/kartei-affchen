import { describe, expect, it } from 'vitest';
import de from '../i18n/de.json';
import { IMPORT_ERROR_CODES } from './protocol';

describe('import error codes', () => {
  it('every code the worker can send has a German message (plan M4 F12: errors are translated)', () => {
    const messages = (de as { import: { error: Record<string, string> } }).import.error;
    for (const code of IMPORT_ERROR_CODES) expect(messages[code], code).toBeTruthy();
    expect(Object.keys(messages).sort()).toEqual([...IMPORT_ERROR_CODES].sort());
  });
});
