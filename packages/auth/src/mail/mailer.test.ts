import { describe, expect, it } from 'vitest';
import { createSmtpMailer } from './mailer.js';
import { invitationMail, resetMail } from './templates.js';

describe('mail', () => {
  it('sends nothing and reports itself as disabled while SMTP_URL is empty', async () => {
    for (const url of ['', '  ', undefined]) {
      const mailer = createSmtpMailer(url, 'noreply@example.org');
      expect(mailer.enabled).toBe(false);
      await expect(
        mailer.send({ to: 'a@example.org', subject: 's', text: 't' }),
      ).resolves.toBeUndefined();
    }
  });

  it('puts the link into the German texts verbatim', () => {
    const link = 'http://localhost:3000/einladung#t=a$&b';
    expect(invitationMail(link).text).toContain(link);
    expect(resetMail(link).text).toContain(link);
  });
});
