import { describe, expect, it } from 'vitest';
import { initI18n } from '../i18n';
import { failureText } from './errors';

describe('failureText', () => {
  it('has its own text for the csrf rejection instead of the unknown fallback', async () => {
    const i18n = await initI18n();
    const text = failureText(i18n.t, { ok: false, kind: 'http', status: 403, error: 'csrf' });
    expect(text).toContain('offizielle Adresse');
    expect(text).not.toBe(i18n.t('account.errors.unknown'));
  });
});
