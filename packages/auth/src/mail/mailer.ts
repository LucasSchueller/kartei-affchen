import nodemailer, { type Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface Mailer {
  /** False when no mail provider is configured; callers then offer copyable links instead. */
  readonly enabled: boolean;
  send(message: MailMessage): Promise<void>;
}

/**
 * SMTP sender built from `SMTP_URL`. An empty URL yields a disabled mailer whose `send`
 * does nothing (ADR 0012 section 5). The transport is created on first use.
 */
export function createSmtpMailer(smtpUrl: string | undefined, from: string): Mailer {
  const url = smtpUrl?.trim() ?? '';
  if (url === '') {
    return { enabled: false, send: () => Promise.resolve() };
  }
  let transport: Transporter | null = null;
  return {
    enabled: true,
    async send(message) {
      transport ??= nodemailer.createTransport(url);
      await transport.sendMail({ from, ...message });
    },
  };
}
