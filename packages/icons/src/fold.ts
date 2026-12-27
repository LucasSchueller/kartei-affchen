/** Spelling variants become equal: case, umlauts (ä/ae), ß/ss, accents, punctuation. */
export function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}\p{S}\p{Extended_Pictographic}%&]+/gu, ' ')
    .trim();
}

/** Folded umlauts back to the plain vowel, so that "faelle" meets "fall". */
export function plain(folded: string): string {
  return folded.replace(/([aou])e/g, '$1');
}

const ENDINGS = ['innen', 'ungen', 'ung', 'en', 'er', 'es', 'em', 'e', 'n', 's', 'in'];

/** Very light German stemming: enough to join singular, plural (also with umlaut) and case forms. */
export function stem(folded: string): string {
  const word = plain(folded);
  for (const ending of ENDINGS) {
    if (word.length - ending.length >= 4 && word.endsWith(ending)) {
      return word.slice(0, -ending.length);
    }
  }
  return word;
}
