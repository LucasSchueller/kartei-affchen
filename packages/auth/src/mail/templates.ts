import { de } from './de.js';

export interface MailContent {
  subject: string;
  text: string;
}

const fill = (template: string, link: string): string => template.replace('{link}', () => link);

export const invitationMail = (link: string): MailContent => ({
  subject: de.invitation.subject,
  text: fill(de.invitation.text, link),
});

export const resetMail = (link: string): MailContent => ({
  subject: de.reset.subject,
  text: fill(de.reset.text, link),
});

export type NoticeKind =
  'passkeyAdded' | 'passkeyRemoved' | 'googleLinked' | 'googleUnlinked' | 'connectorAdded';

/** Notice mails about changed ways into the account (ADR 0020 section 4, ADR 0029); they carry no link. */
export const noticeMail = (kind: NoticeKind): MailContent => ({
  subject: de[kind].subject,
  text: de[kind].text,
});
