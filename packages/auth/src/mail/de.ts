/** German mail texts (UI language of the app). `{link}` is replaced by the one-time link. */
export const de = {
  invitation: {
    subject: 'Einladung zu Kartei-Äffchen',
    text: 'Du wurdest zu Kartei-Äffchen eingeladen.\n\nÖffne diesen Link, um dein Konto anzulegen (7 Tage gültig, nur einmal verwendbar):\n{link}\n',
  },
  reset: {
    subject: 'Passwort zurücksetzen',
    text: 'Für dein Konto wurde ein neues Passwort angefordert.\n\nÖffne diesen Link (30 Minuten gültig, nur einmal verwendbar):\n{link}\n\nWar das nicht deine Absicht, kannst du diese Nachricht ignorieren.\n',
  },
} as const;
