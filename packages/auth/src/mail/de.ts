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
  passkeyAdded: {
    subject: 'Passkey hinzugefügt',
    text: 'Zu deinem Konto wurde ein Passkey hinzugefügt.\n\nWar das nicht deine Absicht, melde dich an, entferne den Passkey und ändere dein Passwort.\n',
  },
  passkeyRemoved: {
    subject: 'Passkey entfernt',
    text: 'Von deinem Konto wurde ein Passkey entfernt.\n\nWar das nicht deine Absicht, ändere dein Passwort und prüfe deine Anmeldewege.\n',
  },
  googleLinked: {
    subject: 'Google verknüpft',
    text: 'Dein Konto wurde mit Google verknüpft. Du kannst dich jetzt auch mit Google anmelden.\n\nWar das nicht deine Absicht, melde dich an, trenne Google und ändere dein Passwort.\n',
  },
  googleUnlinked: {
    subject: 'Google getrennt',
    text: 'Die Verknüpfung deines Kontos mit Google wurde getrennt.\n\nWar das nicht deine Absicht, ändere dein Passwort und prüfe deine Anmeldewege.\n',
  },
  connectorAdded: {
    subject: 'Claude verbunden',
    text: 'Dein Konto wurde mit Claude verbunden. Je nach Zustimmung kann Claude deine Karten und deinen Lernstand lesen und neue Karten vorschlagen.\n\nWar das nicht deine Absicht, melde dich an, trenne die Verbindung unter Einstellungen, „Claude“ und ändere dein Passwort.\n',
  },
} as const;
